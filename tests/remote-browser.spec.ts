import { execFileSync, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { remoteBrowser } from '../dist/remote-browser.js'

const ROUTE = 'http://localhost/api/remote-control/browser'
const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium']
  .find(existsSync)
const SIZE = { width: 390, height: 700, scale: 2 }

let directory: string
let site: Server
let origin: string
let browser: ReturnType<typeof remoteBrowser>
/** What the page under test reported back, newest last. */
let seen: string[]

const html = (body: string): string => '<!doctype html><meta name="viewport" content="width=device-width">'
  + '<style>body{margin:0}body>*{display:block;box-sizing:border-box;width:390px;height:100px;margin:0;font-size:20px}</style>'
  + '<script>const say = text => fetch("/say", { method: "POST", body: text })</script>' + body

const PAGES: Record<string, string> = {
  '/': html('<button onclick="say(\'tap\')">tap</button>'
    + '<form style="height:200px;margin:0" onsubmit="event.preventDefault();say(\'submit \' + q.value)"><input id="q" onfocus="say(\'focus\')" style="width:390px;height:100px"></form>'
    + '<a href="/popup" target="_blank">popup</a>'
    + '<button onclick="say(\'confirm \' + confirm(\'Sure?\'))">confirm</button>'
    + '<div style="height:3000px"></div><script>onscroll = () => say("scroll " + (scrollY > 100))</script>'),
  '/popup': html('<title>Popup</title><button onclick="say(\'popup\')">popup</button>'),
  // No viewport tag: laid out for a desktop and shrunk to fit, as old internal tools are.
  '/desktop': '<!doctype html><body style="margin:0"><div style="width:1200px;height:2000px"></div>'
    + '<script>visualViewport.onresize = () => fetch("/say", { method: "POST", body: "zoom " + visualViewport.scale.toFixed(1) })</script>',
  '/select': html('<select onchange="say(\'select \' + value)"><option>one<option>two</select>'),
}

beforeEach(async () => {
  seen = []
  directory = await mkdtemp(join(tmpdir(), 'dsh-browser-'))
  site = createServer((req, res) => {
    if (req.url === '/say') {
      let body = ''
      req.on('data', (chunk) => { body += String(chunk) }).on('end', () => { seen.push(body); res.end() })
      return
    }
    if (req.url === '/login') {
      seen.push('cookie ' + (req.headers.cookie ?? 'none'))
      res.setHeader('set-cookie', ['login=yes; Max-Age=3600', 'session=yes'])
    }
    // The pages refuse embedding, as internal sites commonly do.
    res.writeHead(200, { 'content-type': 'text/html', 'x-frame-options': 'DENY' }).end(PAGES[req.url ?? '/'] ?? html('ok'))
  })
  await new Promise<void>((resolve) => { site.listen(0, '127.0.0.1', resolve) })
  origin = 'http://127.0.0.1:' + String((site.address() as AddressInfo).port)
  browser = remoteBrowser(join(directory, 'profile'), CHROME)
})

afterEach(async () => {
  await browser.close()
  site.closeAllConnections()
  site.close()
  await rm(directory, { recursive: true, force: true, maxRetries: 5 })
})

const post = (body: object): Promise<Response> => browser.fetch(new Request(ROUTE, { method: 'POST', body: JSON.stringify(body) }))

/** Play the phone: draw every frame, keep the latest state. */
async function open(path: string, extra: Record<string, unknown> = {}) {
  const response = await post({ url: origin + path, ...SIZE, ...extra })
  expect(response.status).toBe(200)
  const { id } = await response.json() as { id: string }
  const phone = { id, frames: 0, state: undefined as Record<string, unknown> | undefined, closed: false,
    picture: { width: 0, height: 0 }, act: (...actions: object[]) => post({ id, actions }), leave: async () => {} }
  const stream = await browser.fetch(new Request(ROUTE + '?id=' + id))
  const reader = stream.body!.pipeThrough(new TextDecoderStream()).getReader()
  phone.leave = () => reader.cancel()
  void (async () => {
    let text = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      text += value
      for (let end = text.indexOf('\n\n'); end !== -1; end = text.indexOf('\n\n')) {
        const [event, data] = text.slice(0, end).split('\n')
        text = text.slice(end + 2)
        if (event === 'event: closed') phone.closed = true
        if (event === 'event: state') phone.state = JSON.parse(data!.slice(6))
        if (event !== 'event: frame') continue
        const frame = JSON.parse(data!.slice(6)) as { id: number; data: string }
        phone.frames++
        phone.picture = jpegSize(Buffer.from(frame.data, 'base64'))
        void post({ id, acks: [frame.id] })
      }
    }
  })()
  await vi.waitFor(() => { expect(phone.frames).toBeGreaterThan(0); expect(phone.state?.url).toBe(origin + path) }, 10_000)
  return phone
}

function jpegSize(image: Buffer): { width: number; height: number } {
  for (let at = 2; at < image.length; at += 2 + image.readUInt16BE(at + 2)) {
    const marker = image[at + 1]!
    if (marker >= 0xc0 && marker <= 0xc2) return { height: image.readUInt16BE(at + 5), width: image.readUInt16BE(at + 7) }
  }
  throw new Error('Not a JPEG')
}

const tap = (y: number, x = 100): object[] => [{ type: 'touchStart', x, y }, { type: 'touchEnd' }]
const says = (text: string): Promise<void> => vi.waitFor(() => { expect(seen).toContain(text) }, 5_000)
const running = (): boolean => {
  try { return execFileSync('pgrep', ['-f', '--', directory], { encoding: 'utf8' }).trim() !== '' } catch { return false }
}

const real = it.skipIf(CHROME === undefined || process.platform === 'win32')

real('operates a page only this computer can reach', { timeout: 60_000 }, async () => {
  const phone = await open('/')
  await vi.waitFor(() => { expect(phone.picture).toEqual({ width: 780, height: 1400 }) }, 5_000)
  await vi.waitFor(async () => { await phone.act(...tap(50)); expect(seen).toContain('tap') }, 5_000)

  await phone.act(...tap(150))
  await says('focus')
  await phone.act({ type: 'text', text: '中文x' }, { type: 'key', key: 'Backspace' }, { type: 'key', key: 'Enter' })
  await says('submit 中文')

  // The page is stuck until its dialog is answered; the phone's requests must not be.
  await phone.act(...tap(450))
  await vi.waitFor(() => { expect(phone.state?.dialog).toEqual({ message: 'Sure?', confirm: true }) }, 5_000)
  await phone.act({ type: 'dialog', accept: true })
  await says('confirm true')
  await vi.waitFor(() => { expect(phone.state?.dialog).toBeNull() })

  // A link to a new tab takes the picture along, and Back returns from it.
  expect(phone.state?.back).toBe(false)
  await phone.act(...tap(350))
  await vi.waitFor(() => { expect(phone.state).toMatchObject({ url: origin + '/popup', title: 'Popup', back: true }) }, 5_000)
  await vi.waitFor(async () => { await phone.act(...tap(50)); expect(seen).toContain('popup') }, 5_000)
  await phone.act({ type: 'back' })
  await vi.waitFor(() => { expect(phone.state).toMatchObject({ url: origin + '/', back: false }) }, 5_000)

  await phone.act({ type: 'touchStart', x: 100, y: 600 })
  for (let y = 580; y >= 100; y -= 20) await phone.act({ type: 'touchMove', x: 100, y })
  await phone.act({ type: 'touchEnd' })
  await says('scroll true')

  await phone.act({ type: 'resize', ...SIZE, height: 300 })
  await vi.waitFor(() => { expect(phone.picture).toEqual({ width: 780, height: 600 }) }, 5_000)
})

real('shows select menus inside the page', { timeout: 60_000 }, async () => {
  const phone = await open('/select')
  await vi.waitFor(async () => {
    await phone.act(...tap(50))
    await new Promise(resolve => setTimeout(resolve, 300))
    await phone.act({ type: 'touchStart', x: 60, y: 140 }, { type: 'touchEnd' })
    await new Promise(resolve => setTimeout(resolve, 200))
    expect(seen).toContain('select two')
  }, 8_000)
})

real('zooms into pages laid out for a desktop', { timeout: 60_000 }, async () => {
  const phone = await open('/desktop')
  await phone.act({ type: 'zoom', x: 195, y: 300, factor: 2.5 })
  await says('zoom 0.8')
})

real('keeps the page while the phone is away and sign-ins between links', { timeout: 60_000 }, async () => {
  const first = await open('/login')
  expect(seen).toContain('cookie none')
  await first.leave()
  const back = await browser.fetch(new Request(ROUTE + '?id=' + first.id))
  const reader = back.body!.pipeThrough(new TextDecoderStream()).getReader()
  let text = ''
  while (!text.includes('event: frame')) text += (await reader.read()).value ?? ''
  await reader.cancel()

  const second = await open('/login')
  expect(second.id).not.toBe(first.id)
  // Internal sites often keep sign-ins only for the browser session; the first page itself is not loaded again.
  expect(seen).toEqual(['cookie none', 'cookie login=yes; session=yes'])
  // The replaced page tells its viewer, and its id is spent.
  expect(await (await browser.fetch(new Request(ROUTE + '?id=' + first.id))).text()).toContain('event: closed')
  expect((await post({ id: first.id, actions: [] })).status).toBe(404)

  expect(running()).toBe(true)
  expect((await post({ id: second.id, close: true })).status).toBe(204)
  await vi.waitFor(() => { expect(second.closed).toBe(true); expect(running()).toBe(false) }, 5_000)
})

real('exits once a phone that just vanished stays away', { timeout: 60_000 }, async () => {
  browser = remoteBrowser(join(directory, 'profile'), CHROME, 500)
  const { id } = await (await post({ url: origin, ...SIZE })).json() as { id: string }
  const gone = new AbortController()
  const response = await browser.fetch(new Request(ROUTE + '?id=' + id, { signal: gone.signal }))
  // The Host never cancels a dropped response: it aborts the request and drains what still comes.
  const reader = response.body!.getReader()
  const drained = (async () => { while (!(await reader.read()).done) { /* dropped */ } })()
  await new Promise(resolve => setTimeout(resolve, 1_000))
  expect(running()).toBe(true)
  gone.abort()
  await vi.waitFor(() => { expect(running()).toBe(false) }, 6_000)
  await drained
})

real('leaves no browser behind when the host dies', { timeout: 60_000 }, async () => {
  const module = new URL('../dist/remote-browser.js', import.meta.url).href
  const host = spawn(process.execPath, ['--input-type=module', '-e', `
    const { remoteBrowser } = await import(${JSON.stringify(module)})
    const response = await remoteBrowser(${JSON.stringify(join(directory, 'orphan'))}, ${JSON.stringify(CHROME)}).fetch(
      new Request('http://localhost/', { method: 'POST', body: JSON.stringify({ url: ${JSON.stringify(origin)}, width: 390, height: 700, scale: 2 }) }))
    console.log(response.status)
  `], { stdio: ['ignore', 'pipe', 'inherit'] })
  expect(String(await new Promise(resolve => host.stdout.once('data', resolve))).trim()).toBe('200')
  const profile = join(directory, 'orphan')
  const alive = (): boolean => {
    try { return execFileSync('pgrep', ['-f', '--', 'user-data-dir=' + profile], { encoding: 'utf8' }).trim() !== '' } catch { return false }
  }
  expect(alive()).toBe(true)
  host.kill('SIGKILL')
  await vi.waitFor(() => { expect(alive()).toBe(false) }, 8_000)
})

it('refuses anything but web pages and known actions', async () => {
  for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'chrome://settings', 'nonsense']) {
    expect((await post({ url, ...SIZE })).status).toBe(400)
  }
  expect((await post({ url: origin, width: 0, height: 1, scale: 1 })).status).toBe(400)
  expect((await post({ url: origin, ...SIZE, mobile: 'no' })).status).toBe(400)
  for (const action of [{ type: 'evaluate' }, { type: 'key', key: 'constructor' }, { type: 'text', text: 1 },
    { type: 'touchStart', x: 1 }, { type: 'touchStart', x: 'a', y: 0 }, { type: 'zoom', x: 1, y: 1, factor: 0 },
    { type: 'wheel', x: 1, y: 1, deltaX: 0 }, { type: 'wheel', x: 1, y: 1, deltaX: 0, deltaY: 9999 }]) {
    expect((await post({ id: 'x', actions: [action] })).status).toBe(400)
  }
  expect((await post({ id: 'x', actions: [] })).status).toBe(404)
})

real('supports desktop mode and mouse wheel scrolling', { timeout: 60_000 }, async () => {
  const desktop = await open('/', { width: 1000, height: 700, scale: 1, mobile: false })
  await vi.waitFor(() => { expect(desktop.frames).toBeGreaterThan(0) }, 10_000)
  expect(desktop.picture).toEqual({ width: 1000, height: 700 })
  await desktop.act({ type: 'wheel', x: 200, y: 200, deltaX: 0, deltaY: 300 })
  await vi.waitFor(() => { expect(seen).toContain('scroll true') }, 5_000)
  await desktop.leave()
})

it('reports a browser that cannot start', async () => {
  const broken = remoteBrowser(join(directory, 'broken'), join(directory, 'missing'))
  const response = await broken.fetch(new Request(ROUTE, { method: 'POST', body: JSON.stringify({ url: origin, ...SIZE }) }))
  expect(response.status).toBe(409)
  expect(await response.text()).toBe('start-failed')
})
