import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createServer, request as httpRequest, type IncomingMessage, type Server } from 'node:http'
import { homedir, hostname as computerName, tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Duplex } from 'node:stream'
import { gzipSync } from 'node:zlib'
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { ConnectionFetchRoute } from '@deepseek-ai/dsh-client-connection'
import type { WebEntryUrl } from '@deepseek-ai/dsh-host-webserver'
import { afterEach, expect, it, vi } from 'vitest'
import { apply, Config } from '../dist/index.js'
import { machinesCookie } from '../dist/machines.js'

let directory: string | undefined
let backend: Server | undefined
let stop: (() => Promise<void>) | undefined
/** Serve the document gzipped even though the proxy asks for identity. */
let compressedHtml = false

afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  compressedHtml = false
  await stop?.()
  stop = undefined
  await new Promise<void>(resolve => { backend?.close(() => resolve()) ?? resolve() })
  backend = undefined
  if (directory !== undefined) await rm(directory, { recursive: true, force: true })
  directory = undefined
  delete process.env.DSH_HOME
})

it('defaults to unconfigured SSH without removed tunnel options', () => {
  const config = z.resolve({}, Config, {})[0]
  expect(config.ssh).toBeUndefined()
  expect(config).not.toHaveProperty('tailscaleBinary')
  expect(config).not.toHaveProperty('access')
  expect(config).not.toHaveProperty('funnelPort')
  expect(config).not.toHaveProperty('publicTunnel')
  expect(config).not.toHaveProperty('cloudflaredBinary')
})

it('defaults to unlimited phone access while preserving finite lifetime configuration', () => {
  expect(z.resolve({}, Config, {})[0].browserTtlMs).toBe(0)
  expect(z.resolve({}, Config, {})[0].invitationTtlMs).toBe(5 * 60_000)
  expect(z.resolve({ browserTtlMs: 0 }, Config, {})[0].browserTtlMs).toBe(0)
  expect(z.resolve({ browserTtlMs: 12 * 60 * 60_000 }, Config, {})[0].browserTtlMs).toBe(12 * 60 * 60_000)
  expect(() => z.resolve({ browserTtlMs: 999 }, Config, {})).toThrow()
  expect(() => z.resolve({ browserTtlMs: -1 }, Config, {})).toThrow()
})

it('defaults the phone Agent board list to 5 rows and validates custom row limits', () => {
  expect(z.resolve({}, Config, {})[0].agentBoardRows).toBe(5)
  expect(z.resolve({ agentBoardRows: 3 }, Config, {})[0].agentBoardRows).toBe(3)
  expect(z.resolve({ agentBoardRows: 8 }, Config, {})[0].agentBoardRows).toBe(8)
  expect(() => z.resolve({ agentBoardRows: 0 }, Config, {})).toThrow()
  expect(() => z.resolve({ agentBoardRows: -2 }, Config, {})).toThrow()
  expect(() => z.resolve({ agentBoardRows: 2.5 }, Config, {})).toThrow()
})

it.skipIf(process.platform === 'win32').each([
  { browserTtlMs: 180_000 }, { browserTtlMs: 0 },
])(
  'keeps paired HTTP and WebSocket access and revokes replacement/stop: %j', async ({ browserTtlMs }) => {
  directory = await mkdtemp(join(tmpdir(), 'dsh-remote-control-'))
  process.env.DSH_HOME = directory
  const state = join(directory, 'ssh-target')
  const binary = join(directory, 'ssh')
  await writeFile(binary, `#!/usr/bin/env node
const fs = require('node:fs')
const state = ${JSON.stringify(state)}
const args = process.argv.slice(2)
if (!args.includes('-R') || fs.existsSync(state)) process.exit(9)
const forward = args[args.indexOf('-R') + 1].split(':')
fs.writeFileSync(state, 'http://' + forward[2] + ':' + forward[3])
process.stderr.write('debug1: remote forward success for: listen ' + forward[0] + ':' + forward[1] + ', connect 127.0.0.1\\n')
process.on('SIGTERM', () => { fs.unlinkSync(state); process.exit(0) })
setInterval(() => {}, 1000)
`)
  await chmod(binary, 0o700)
  let filesRoute: ConnectionFetchRoute | undefined
  let browserRoute: ConnectionFetchRoute | undefined
  backend = createServer((req, res) => {
    if (req.url === '/?token=launch') {
      res.writeHead(303, { location: '/', 'set-cookie': 'dsh-session=signed; Path=/; HttpOnly' }).end()
      return
    }
    if (req.headers.cookie !== 'dsh-session=signed') { res.writeHead(401).end(); return }
    if (req.url?.startsWith('/api/remote-control/files')) {
      const handler = filesRoute
      if (!handler) { res.writeHead(404).end(); return }
      void Promise.resolve(handler.fetch(new Request('http://localhost' + req.url)))
        .then(async response => {
          res.writeHead(response.status, Object.fromEntries(response.headers)).end(await response.text())
        }, () => { res.writeHead(500).end() })
      return
    }
    if (req.url === '/') {
      const html = '<head></head><main>DSH Web</main>'
      if (compressedHtml || (req.headers['accept-encoding'] ?? '').includes('gzip')) {
        res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip' }).end(gzipSync(html))
        return
      }
      res.writeHead(200, { 'content-type': 'text/html' }).end(html)
      return
    }
    if (req.url === '/api/echo') {
      const chunks: Buffer[] = []
      req.on('data', (chunk: Buffer) => { chunks.push(chunk) })
      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
          origin: req.headers.origin, cookie: req.headers.cookie,
          body: Buffer.concat(chunks).toString('utf8'),
        }))
      })
      return
    }
    if (req.url === '/api/stream') {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write('data: connected\n\n')
      return
    }
    res.writeHead(404).end()
  })
  backend.on('upgrade', (req: IncomingMessage, socket: Duplex) => {
    socket.on('error', () => {})
    if (req.url !== '/api/remote.mux' || req.headers.cookie !== 'dsh-session=signed'
      || req.headers.origin !== 'http://127.0.0.1:' + String(dshPort)) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\n\r\n')
      return
    }
    socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n')
    socket.pipe(socket)
  })
  await new Promise<void>(resolve => { backend?.listen(0, '127.0.0.1', resolve) })
  const dshPort = (backend.address() as AddressInfo).port
  let route: ConnectionFetchRoute | undefined
  let loginReady = false
  const ctx = {
    emit(server: unknown, event: string, base: string, entries: WebEntryUrl[]) {
      expect(server).toBe(ctx.webServer)
      expect(event).toBe('webserver/entry-url')
      expect(base).toBe(`http://127.0.0.1:${dshPort}/`)
      for (const url of ['https://other.example/?token=wrong', base + 'connect?token=wrong',
        base + '?token=', base + '?token=a&token=b']) {
        entries.push({ label: 'other', url, open: true })
      }
      if (loginReady) entries.push({ label: 'dsh web', url: base + '?token=launch', open: true })
    },
    connection: {
      fetch: { register(value: ConnectionFetchRoute) {
        if (value.path === '/api/remote-control/files') filesRoute = value
        else if (value.path === '/api/remote-control/browser') browserRoute = value
        else route = value
        return async () => {}
      } },
    },
    webServer: { port: dshPort },
    workspaceRegistry: { get: (id: string) => id.startsWith('workspace-') ? { workspaceId: id } : undefined, list: () => [] },
    effect(register: () => (() => void | Promise<void>)) {
      const dispose = register()
      if (route !== undefined) stop = async () => { await dispose() }
    },
  }
  const config: Config = {
    invitationTtlMs: 60_000,
    browserTtlMs, startupTimeoutMs: 5_000, stopTimeoutMs: 5_000, phoneSilenceMs: 60_000,
    agentBoardRows: browserTtlMs === 0 ? 5 : 3,
    ssh: { binary, destination: 'ubuntu@relay.example', publicUrl: 'https://203.0.113.10', port: 22, remotePort: 18080 },
  }
  apply(ctx as never as Context, config)
  if (route === undefined) throw new Error('Control route not installed')
  const control = route as ConnectionFetchRoute
  const post = (body: object) => control.fetch(new Request('http://localhost/api/remote-control', {
    method: 'POST', body: JSON.stringify(body),
  }))
  expect((await post({ action: 'start', workspaceId: 'missing' })).status).toBe(409)
  const unavailable = await post({ action: 'start' })
  expect(unavailable.status).toBe(409)
  expect(await unavailable.text()).toBe('DSH Web browser authentication is unavailable')
  loginReady = true
  const started = await post({ action: 'start' })
  expect(started.status).toBe(200)
  const { url: first } = await started.json() as { url: string }
  const hostname = '203.0.113.10'
  const origin = 'https://' + hostname
  expect(first).toMatch(new RegExp('^' + origin.replaceAll('.', '\\.') + '/\\?pair='))
  // The global footer can pair without choosing a Session or Workspace.
  const globalInvitation = await post({ action: 'start' })
  expect(globalInvitation.status).toBe(200)
  expect(await globalInvitation.json()).toMatchObject({ url: first })
  expect((await post({ action: 'start', workspaceId: 42 })).status).toBe(400)
  const invite = async (workspaceId: string) => (await post({ action: 'start', workspaceId })).json() as Promise<Record<string, unknown>>
  expect(await invite('workspace-2'))
    .toMatchObject({ url: first, workspaceId: 'workspace-2', expiresAt: expect.any(Number) })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.now() + 61_000)
  const { url } = await invite('workspace-2') as { url: string }
  vi.useRealTimers()
  expect(url).not.toBe(first)
  const proxy = await readFile(state, 'utf8')
  const local = new URL(proxy)
  const headers = { host: hostname }
  const request = (path: string, more: Record<string, string> = {}, method = 'GET', body = ''): Promise<Response> =>
    new Promise((resolve, reject) => {
      const outgoing = httpRequest({
        hostname: local.hostname, port: Number(local.port), path, method,
        headers: { ...headers, ...more },
      }, (incoming) => {
        const chunks: Buffer[] = []
        incoming.on('data', (chunk: Buffer) => { chunks.push(chunk) })
        incoming.on('end', () => {
          const responseHeaders = new Headers()
          for (const [name, value] of Object.entries(incoming.headers)) {
            if (typeof value === 'string') responseHeaders.set(name, value)
            else if (Array.isArray(value)) for (const item of value) responseHeaders.append(name, item)
          }
          resolve(new Response(Buffer.concat(chunks).toString('utf8'), {
            status: incoming.statusCode ?? 502, headers: responseHeaders,
          }))
        })
        incoming.on('error', reject)
      })
      outgoing.on('error', reject)
      outgoing.end(body)
    })
  const scanError = async (path: string, reason: string, more: Record<string, string> = {}, status = 401) => {
    const response = await request(path, more)
    expect(response.status).toBe(status)
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
    expect(response.headers.get('set-cookie')).toBeNull()
    const page = await response.text()
    expect(page).toContain('无法打开远程页面')
    expect(page).toContain(reason)
    expect(page).toContain('新二维码')
    expect(page).toContain('name="viewport"')
    expect(page).not.toContain('<script>')
  }
  const upgrade = (more: Record<string, string>): Promise<{ status?: number; socket?: Duplex }> =>
    new Promise((resolve, reject) => {
      const outgoing = httpRequest({
        hostname: local.hostname, port: Number(local.port), path: '/api/remote.mux',
        headers: { ...headers, connection: 'Upgrade', upgrade: 'websocket', ...more },
      })
      outgoing.on('upgrade', (_reply, socket) => { resolve({ socket }) })
      outgoing.on('response', (reply) => { reply.resume(); resolve({ status: reply.statusCode ?? 502 }) })
      outgoing.on('error', reject)
      outgoing.end()
    })
  expect((await request('/api/echo')).status).toBe(401)
  expect(filesRoute?.methods).toEqual(['GET'])
  expect(browserRoute?.methods).toEqual(['GET', 'POST'])
  expect((await request('/api/remote-control/browser')).status).toBe(401)
  expect((await request('/api/remote-control/files')).status).toBe(401)
  expect((await upgrade({})).status).toBe(401)
  expect((await request('//other.invalid/?pair=x')).status).toBe(403)
  expect((await request('/?pair=wrong')).status).toBe(401)
  await scanError('/?pair=wrong', '二维码链接无效或已更新')
  await scanError('/?pair=x&pair=y', '二维码链接格式不正确')
  await scanError('/?pair=', '二维码链接格式不正确')
  await scanError('/?pair=%3Cscript%3Ealert(1)%3C%2Fscript%3E', '二维码链接无效或已更新')
  await scanError('/', '浏览器未提供访问凭据')
  await scanError('/' + new URL(url).search, '请求来源不符合远程入口要求', {
    accept: 'text/html', origin: 'https://other.invalid',
  }, 403)
  const paired = await request(new URL(url).pathname + new URL(url).search, { 'sec-fetch-site': 'cross-site' })
  expect(paired.status).toBe(303)
  expect(paired.headers.get('location')).toBe('/')
  const cookie = paired.headers.get('set-cookie')?.split(';', 1)[0]
  expect(cookie).toMatch(/^dsh-remote-control=/u)
  expect(paired.headers.get('set-cookie')).toContain(
    'Max-Age=' + String(browserTtlMs === 0 ? 400 * 24 * 60 * 60 : browserTtlMs / 1000))
  expect(paired.headers.get('set-cookie')).toContain('; Path=/; HttpOnly; Secure; SameSite=Lax')

  // Before the desktop polls a new QR, the paired browser can reopen the code it just scanned.
  expect((await request('/api/echo', { cookie: cookie ?? '' })).status).toBe(200)
  const filesPath = '/api/remote-control/files?' + new URLSearchParams({ path: directory })
  const files = await request(filesPath, { cookie: cookie ?? '' })
  expect(files.status).toBe(200)
  expect((await files.json() as { entries: { name: string }[] }).entries.some(file => file.name === 'ssh')).toBe(true)
  expect((await request(filesPath, { cookie: cookie ?? '', 'sec-fetch-site': 'cross-site' })).status).toBe(403)
  const repeat = await request('/' + new URL(url).search, { cookie: cookie ?? '', 'sec-fetch-site': 'cross-site' })
  expect(repeat.status).toBe(303)
  expect(repeat.headers.get('location')).toBe('/')
  expect(repeat.headers.get('set-cookie')).toBeNull()
  await scanError('/' + new URL(url).search, '二维码已使用')
  expect((await request('/' + new URL(url).search, { cookie: 'dsh-remote-control=wrong' })).status).toBe(401)
  for (const malformed of ['/api/echo' + new URL(url).search, '/?pair=x&pair=y', '/?pair=x&extra=y']) {
    expect((await request(malformed, { cookie: cookie ?? '' })).status).toBe(401)
  }
  expect((await request('/' + new URL(url).search, { cookie: cookie ?? '' }, 'POST')).status).toBe(401)
  expect((await request(new URL(url).pathname + new URL(url).search)).status).toBe(401)
  expect((await request(new URL(first).pathname + new URL(first).search)).status).toBe(401)
  let next = await invite('workspace-2') as { url: string; expiresAt: number; pairedUntil: number }
  expect(next).toMatchObject({ url: expect.any(String), expiresAt: expect.any(Number), pairedUntil: expect.any(Number) })
  expect(next.url).not.toBe(url)
  await scanError('/' + new URL(url).search, '二维码链接无效或已更新')
  if (browserTtlMs === 0) expect(next.pairedUntil).toBe(-1)
  else expect(next.pairedUntil).toBeGreaterThan(Date.now())
  expect(await invite('workspace-1')).toMatchObject({ ...next, workspaceId: 'workspace-1' })
  expect(await (await control.fetch(new Request('http://localhost/api/remote-control'))).json())
    .toEqual({ active: true, paired: true, pairedUntil: expect.any(Number) })
  const page = await request('/', {
    cookie: cookie ?? '', accept: 'text/html', 'accept-encoding': 'gzip',
  })
  expect(page.status).toBe(200)
  // A page load renews an unlimited credential and lists this computer for the phone's switcher.
  expect(page.headers.get('set-cookie')).toBe([
    ...browserTtlMs === 0 ? [paired.headers.get('set-cookie')] : [],
    machinesCookie([[443, computerName().replace(/\.local$/u, '').slice(0, 32) || 'DSH']]),
  ].join(', '))
  const markup = await page.text()
  // A compressed body must never come back rewritten as if it were text.
  expect(markup).toContain('<main>DSH Web</main>')
  // The phone gets the proxy's narrow-screen layer on top of the shell it forwards.
  expect(markup).toContain('data-dsh-remote-control')
  expect(markup).toContain(`<style data-dsh-remote-control-config>:root{--dsh-remote-agent-rows:${browserTtlMs === 0 ? 5 : 3}}</style>`)
  // The drawer layer carries the dismissal scrim's visibility rules.
  expect(markup).toContain('[data-remote-control-scrim]')
  // The composer row is one strip: both host groups dissolve into it, so every chip between the
  // attach button and the send circle slides while those stay pinned at the two ends.
  expect(markup).toContain('> [class*="_tools"]:not([hidden])) > [class*="_trailing"]{display:contents}')
  expect(markup).toContain('> [class*="_add"]{position:sticky;left:0;z-index:2')
  expect(markup).toContain('> [class*="_primary"]{position:sticky;right:8px;z-index:2}')
  expect(markup).toContain('> [class*="_activity"]{position:sticky;right:46px;z-index:2}')
  // ...with an opaque floor under the tail and a popup that hangs off the card instead of the row.
  expect(markup).toContain('::after{content:"";position:sticky;right:0;z-index:1;align-self:stretch;flex:none;width:74px')
  expect(markup).toContain('[class*="hp-anchor"]{position:static}')
  expect(markup).toContain('[class*="hp-panel"]{bottom:50px !important}')
  // A document without a viewport meta gets the keyboard-aware one.
  expect(markup).toContain('interactive-widget=resizes-content')
  // The keyboard patch's stylesheet is present for the client attribute it keys on.
  expect(markup).toContain('[data-dsh-remote-keyboard]')
  // The phone composer stays anchored outside the chat scroller's scrolling geometry.
  expect(markup).toContain('[data-composer-seat]{position:absolute !important;inset:auto 0 0}')
  compressedHtml = true
  const compressed = await request('/', {
    cookie: cookie ?? '', accept: 'text/html',
  })
  expect(compressed.headers.get('content-encoding')).toBe('gzip')
  expect(await compressed.text()).not.toContain('data-dsh-remote-control')
  expect((await request('/', {
    cookie: cookie ?? '', 'sec-fetch-site': 'cross-site',
  })).status).toBe(200)
  const echo = await request('/api/echo', { cookie: cookie ?? '', origin })
  expect(await echo.json()).toEqual({ origin: 'http://127.0.0.1:' + dshPort, cookie: 'dsh-session=signed', body: '' })
  const posted = await request('/api/echo', { cookie: cookie ?? '', origin }, 'POST', '{"message":"hello"}')
  expect(await posted.json()).toMatchObject({ body: '{"message":"hello"}', cookie: 'dsh-session=signed' })
  expect((await request('/api/remote-control', { cookie: cookie ?? '' })).status).toBe(403)
  expect((await request('/api/echo', { cookie: cookie ?? '', 'sec-fetch-site': 'cross-site' })).status).toBe(403)
  expect((await request('/api/echo', { cookie: cookie ?? '', origin: 'https://evil.invalid' })).status).toBe(403)
  expect((await request('/api/echo', { cookie: 'dsh-remote-control=wrong' })).headers.get('set-cookie')).toBeNull()
  const socket = (await upgrade({ cookie: cookie ?? '', origin })).socket
  if (socket === undefined) throw new Error('WebSocket upgrade was refused')
  socket.on('error', () => {})
  const socketClosed = new Promise<void>((resolve) => { socket.once('close', () => { resolve() }) })
  const echoed = new Promise<string>((resolve) => { socket.once('data', (chunk: Buffer) => { resolve(chunk.toString('utf8')) }) })
  socket.write('ping')
  expect(await echoed).toBe('ping')
  expect((await upgrade({ cookie: cookie ?? '', origin: 'https://evil.invalid' })).status).toBe(403)
  const stream = await new Promise<IncomingMessage>((resolve, reject) => {
    const outgoing = httpRequest({ hostname: local.hostname, port: Number(local.port), path: '/api/stream',
      headers: { ...headers, cookie: cookie ?? '' } }, resolve)
    outgoing.on('error', reject)
    outgoing.end()
  })
  stream.on('error', () => {})
  stream.resume()
  const streamClosed = new Promise<void>(resolve => { stream.once('close', () => { resolve() }) })
  // Manual refresh replaces an unused invitation, preserving the phone's credentials and streams.
  const manual = await post({ action: 'refresh' })
  expect(manual.status).toBe(200)
  const refreshed = await manual.json() as typeof next
  expect(refreshed.url).not.toBe(next.url)
  expect(refreshed.pairedUntil).toBe(next.pairedUntil)
  await scanError('/' + new URL(next.url).search, '二维码链接无效或已更新')
  expect((await request('/api/echo', { cookie: cookie ?? '' })).status).toBe(200)
  expect(socket.destroyed).toBe(false)
  expect(stream.destroyed).toBe(false)
  expect((await post({ action: 'refresh', workspaceId: 42 })).status).toBe(400)
  expect((await post({ action: 'refresh', workspaceId: 'missing' })).status).toBe(409)
  expect(await invite('workspace-1')).toMatchObject({ ...refreshed, workspaceId: 'workspace-1' })
  next = refreshed
  // Refreshing an expired invitation must not rotate the current phone's cookie or close its streams.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(next.expiresAt + 1)
  await scanError('/' + new URL(next.url).search, '二维码已过期')
  const renewed = await invite('workspace-1') as { url: string }
  expect((await request('/' + new URL(next.url).search)).status).toBe(401)
  vi.useRealTimers()
  expect(renewed.url).not.toBe(next.url)
  expect((await request('/api/echo', { cookie: cookie ?? '' })).status).toBe(200)
  expect(socket.destroyed).toBe(false)
  expect(stream.destroyed).toBe(false)
  // An expired QR in the same browser still enters the page without rotating access or closing streams.
  const expired = await request('/' + new URL(next.url).search, { cookie: cookie ?? '' })
  expect(expired.status).toBe(303)
  expect(expired.headers.get('set-cookie')).toBeNull()
  expect(socket.destroyed).toBe(false)
  expect(stream.destroyed).toBe(false)
  expect(await readFile(state, 'utf8')).toBe(proxy)
  expect((await request('/?pair=wrong')).status).toBe(401)
  expect((await request('/api/echo', { cookie: cookie ?? '' })).status).toBe(200)
  // Only a successful scan replaces access, including already established HTTP and WebSocket streams.
  const replacement = await request('/' + new URL(renewed.url).search)
  expect(replacement.status).toBe(303)
  const replacementCookie = replacement.headers.get('set-cookie')?.split(';', 1)[0]
  expect(replacementCookie).toMatch(/^dsh-remote-control=/u)
  expect(replacementCookie).not.toBe(cookie)
  await Promise.all([socketClosed, streamClosed])
  expect((await request('/api/echo', { cookie: cookie ?? '' })).status).toBe(401)
  await scanError('/', '访问凭据无效或配对已被替换', { cookie: cookie ?? '' })
  expect((await request('/' + new URL(url).search, { cookie: cookie ?? '' })).status).toBe(401)
  expect((await upgrade({ cookie: cookie ?? '', origin })).status).toBe(401)
  expect((await request('/api/echo', { cookie: replacementCookie ?? '' })).status).toBe(200)
  expect((await request('/' + new URL(renewed.url).search)).status).toBe(401)
  const again = await invite('workspace-1') as { url: string; pairedUntil: number }
  expect(again.url).not.toBe(renewed.url)
  if (browserTtlMs === 0) expect(again.pairedUntil).toBe(-1)
  else expect(again.pairedUntil).toBeGreaterThan(Date.now())
  // Unlimited access survives elapsed time; a configured finite lifetime still expires.
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.now() + 401 * 24 * 60 * 60_000)
  const later = await request('/api/echo', { cookie: replacementCookie ?? '' })
  expect(later.status).toBe(browserTtlMs === 0 ? 200 : 401)
  expect(later.headers.get('set-cookie')).toBe(browserTtlMs === 0 ? replacement.headers.get('set-cookie') : null)
  if (browserTtlMs !== 0) await scanError('/', '手机访问权限已过期', { cookie: replacementCookie ?? '' })
  expect(await (await control.fetch(new Request('http://localhost/api/remote-control'))).json())
    .toEqual({ active: true, paired: browserTtlMs === 0, pairedUntil: browserTtlMs === 0 ? -1 : 0 })
  const laterUpgrade = await upgrade({ cookie: replacementCookie ?? '', origin })
  if (browserTtlMs === 0) {
    expect(laterUpgrade.socket).toBeDefined()
    laterUpgrade.socket?.destroy()
  } else expect(laterUpgrade.status).toBe(401)
  vi.useRealTimers()
  const replacementSocket = (await upgrade({ cookie: replacementCookie ?? '', origin })).socket
  if (replacementSocket === undefined) throw new Error('Replacement WebSocket was refused')
  replacementSocket.on('error', () => {})
  const replacementClosed = new Promise<void>(resolve => { replacementSocket.once('close', () => { resolve() }) })
  expect((await post({ action: 'stop' })).status).toBe(200)
  await replacementClosed
  await expect(request('/api/echo', { cookie: replacementCookie ?? '' })).rejects.toThrow()
  await writeFile(state, 'http://127.0.0.1:9999')
  expect((await post({ action: 'start', workspaceId: 'workspace-1' })).status).toBe(409)
})

async function fakeSsh(home: string, sshScript: string, wrap: boolean): Promise<string> {
  const sshBinary = join(home, 'ssh')
  const source = `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const home = path.dirname(process.argv[1])
const args = process.argv.slice(2)
fs.writeFileSync(path.join(home, 'ssh-args'), JSON.stringify(args))
${sshScript}
`
  if (wrap) {
    // A shell wrapper without exec leaves the real CLI as a grandchild process.
    const cli = join(home, 'cli.cjs')
    await writeFile(cli, source)
    await writeFile(sshBinary, `#!/bin/sh\n/usr/bin/env node ${JSON.stringify(cli)} "$@"\n`)
  } else await writeFile(sshBinary, source)
  await chmod(sshBinary, 0o700)
  return sshBinary
}

/** Applies the plugin against an optional fake SSH CLI and returns its control route. */
async function controlRoute(
  sshScript?: string, overrides: Partial<Config> = {}, startupTimeoutMs = 5_000, wrap = false,
): Promise<ConnectionFetchRoute> {
  directory = await mkdtemp(join(tmpdir(), 'dsh-remote-control-'))
  process.env.DSH_HOME = directory
  let ssh: Config['ssh']
  if (sshScript !== undefined) {
    const sshBinary = await fakeSsh(directory, sshScript, wrap)
    ssh = { destination: 'ubuntu@relay.example', publicUrl: 'https://203.0.113.10',
      port: 22, remotePort: 18080, ...overrides.ssh, binary: sshBinary }
  }
  backend = createServer((_req, res) => {
    res.writeHead(303, { location: '/', 'set-cookie': 'dsh-session=signed; Path=/; HttpOnly' }).end()
  })
  await new Promise<void>(resolve => { backend?.listen(0, '127.0.0.1', resolve) })
  const dshPort = (backend.address() as AddressInfo).port
  let route: ConnectionFetchRoute | undefined
  const ctx = {
    connection: {
      authenticatedUrl: (url: string) => url + '?token=launch',
      fetch: { register(value: ConnectionFetchRoute) { route = value; return async () => {} } },
    },
    webServer: { port: dshPort },
    workspaceRegistry: { get: (id: string) => id.startsWith('workspace-') ? { workspaceId: id } : undefined },
    effect(register: () => (() => void | Promise<void>)) {
      const dispose = register()
      if (route !== undefined) stop = async () => { await dispose() }
    },
  }
  apply(ctx as never as Context, {
    invitationTtlMs: 60_000, browserTtlMs: 60_000, startupTimeoutMs, stopTimeoutMs: 5_000, phoneSilenceMs: 60_000, agentBoardRows: 5,
    ...overrides,
    ...ssh === undefined ? {} : { ssh },
  })
  if (route === undefined) throw new Error('Control route not installed')
  return route
}

const begin = (route: ConnectionFetchRoute): Promise<Response> => route.fetch(
  new Request('http://localhost/api/remote-control', {
    method: 'POST', body: JSON.stringify({ action: 'start', workspaceId: 'workspace-1' }),
  }),
)

const sshForward = `
const target = path.join(home, 'ssh-target')
if (fs.existsSync(path.join(home, 'offline'))) process.exit(7)
const forward = args[args.indexOf('-R') + 1].split(':')
fs.writeFileSync(target, 'http://' + forward[2] + ':' + forward[3])
fs.writeFileSync(path.join(home, 'ssh-pid'), String(process.pid))
fs.appendFileSync(path.join(home, 'ssh-runs'), '1')
process.on('SIGTERM', () => { if (fs.existsSync(target)) fs.unlinkSync(target); process.exit(0) })
process.stderr.write('debug1: remote forward success for: listen ' + forward[0] + ':')
setTimeout(() => { process.stderr.write(forward[1] + ', connect 127.0.0.1\\n' + 'debug1: idle\\n'.repeat(500)) }, 30)
setInterval(() => {}, 1000)
`

const sshRoute = (script = sshForward, overrides: Partial<Config> = {}, timeout = 5_000, wrap = false) =>
  controlRoute(script, overrides, timeout, wrap)

it('requires SSH connection fields and defaults only the optional SSH settings', () => {
  const ssh = z.resolve({ ssh: { destination: 'ubuntu@relay.example', publicUrl: 'https://203.0.113.10' } }, Config, {})[0].ssh
  expect(ssh).toEqual({ destination: 'ubuntu@relay.example', publicUrl: 'https://203.0.113.10',
    binary: 'ssh', port: 22, remotePort: 18080 })
  for (const value of [{}, { destination: 'relay' }, { publicUrl: 'https://relay' },
    { destination: '-bad', publicUrl: 'https://relay' }, { destination: 'user@host -oProxyCommand=bad', publicUrl: 'https://relay' }]) {
    expect(() => z.resolve({ ssh: value }, Config, {})).toThrow()
  }
  for (const port of [0, 65536, 22.5]) {
    expect(() => z.resolve({ ssh: { destination: 'relay', publicUrl: 'https://relay', port } }, Config, {})).toThrow()
    expect(() => z.resolve({ ssh: { destination: 'relay', publicUrl: 'https://relay', remotePort: port } }, Config, {})).toThrow()
  }
})

it.each([undefined, null])('refuses to start when SSH is not configured: %s', async ssh => {
  const route = await controlRoute(undefined, { ssh: z.resolve({ ssh }, Config, {})[0].ssh })
  const response = await begin(route)
  expect(response.status).toBe(409)
  expect(await response.text()).toContain('SSH tunnel is not configured')
  expect(await (await route.fetch(new Request('http://localhost/api/remote-control'))).json()).toEqual({ active: false })
})

it.skipIf(process.platform === 'win32')('starts a loopback SSH forward only after acknowledgement and reuses it when refreshing QR', async () => {
  const ssh = { binary: 'ssh', destination: 'ubuntu@relay.example', publicUrl: 'https://203.0.113.10',
    port: 2222, remotePort: 19090, identityFile: '~/.ssh/remote key' }
  const route = await sshRoute(sshForward, { ssh })
  const response = await begin(route)
  expect(response.status, await response.clone().text()).toBe(200)
  const invitation = await response.json() as { url: string }
  expect(invitation.url).toMatch(/^https:\/\/203\.0\.113\.10\/\?pair=/u)
  const args = JSON.parse(await readFile(join(directory!, 'ssh-args'), 'utf8')) as string[]
  const proxy = new URL(await readFile(join(directory!, 'ssh-target'), 'utf8'))
  expect(args).toEqual(expect.arrayContaining(['-N', '-T', '-v', '-p', '2222', '-R',
    '127.0.0.1:19090:127.0.0.1:' + proxy.port, '-i', join(homedir(), '.ssh/remote key')]))
  for (const option of ['BatchMode=yes', 'StrictHostKeyChecking=yes', 'ExitOnForwardFailure=yes',
    'ControlMaster=no', 'ControlPath=none', 'ForkAfterAuthentication=no', 'ServerAliveInterval=15', 'ServerAliveCountMax=3']) {
    expect(args).toContain(option)
  }
  expect(args.at(-1)).toBe('ubuntu@relay.example')
  const refreshed = await route.fetch(new Request('http://localhost/api/remote-control', {
    method: 'POST', body: JSON.stringify({ action: 'refresh' }),
  }))
  expect(refreshed.status).toBe(200)
  expect((await refreshed.json() as { url: string }).url).not.toBe(invitation.url)
  expect(await readFile(join(directory!, 'ssh-runs'), 'utf8')).toBe('1')
  expect((await route.fetch(new Request('http://localhost/api/remote-control', {
    method: 'POST', body: JSON.stringify({ action: 'stop' }),
  }))).status).toBe(200)
  await expect(fetch(proxy)).rejects.toThrow()
  await expect(readFile(join(directory!, 'ssh-target'), 'utf8')).rejects.toThrow()
})

it.skipIf(process.platform === 'win32').each([
  'Permission denied (publickey).', 'Host key verification failed.',
  'Error: remote port forwarding failed for listen port 18080',
])('reports SSH startup failure and closes the local proxy: %s', async message => {
  const route = await sshRoute(`
const forward = args[args.indexOf('-R') + 1].split(':')
fs.writeFileSync(path.join(home, 'ssh-target'), 'http://' + forward[2] + ':' + forward[3])
process.stderr.write(${JSON.stringify(message)})
process.exit(1)
`)
  const response = await begin(route)
  expect(response.status).toBe(409)
  expect(await response.text()).toContain(message)
  const proxy = await readFile(join(directory!, 'ssh-target'), 'utf8')
  await expect(fetch(proxy)).rejects.toThrow()
  expect(await (await route.fetch(new Request('http://localhost/api/remote-control'))).json()).toEqual({ active: false })
})

it.skipIf(process.platform === 'win32')('times out SSH without an acknowledged forward and terminates it', async () => {
  const route = await sshRoute(`
process.on('SIGTERM', () => { fs.writeFileSync(path.join(home, 'ssh-stopped'), '1'); process.exit(0) })
process.stderr.write('Waiting for remote listener')
setInterval(() => {}, 1000)
`, {}, 1_000)
  const response = await begin(route)
  expect(response.status).toBe(409)
  expect(await response.text()).toContain('Waiting for remote listener')
  expect(await readFile(join(directory!, 'ssh-stopped'), 'utf8')).toBe('1')
})

it.skipIf(process.platform === 'win32').each([
  'http://relay.example', 'https://user:password@relay.example', 'https://relay.example/path',
  'https://relay.example/?pair=token', 'https://relay.example/#fragment',
])('rejects an unsafe SSH public URL before starting a child: %s', async publicUrl => {
  const route = await sshRoute(sshForward, { ssh: {
    binary: 'ssh', destination: 'ubuntu@relay.example', publicUrl, port: 22, remotePort: 18080,
  } })
  const response = await begin(route)
  expect(response.status).toBe(409)
  expect(await response.text()).toContain('SSH publicUrl')
  await expect(readFile(join(directory!, 'ssh-args'), 'utf8')).rejects.toThrow()
})

it.skipIf(process.platform === 'win32').each([false, true])(
  'releases the SSH forward when the host is killed without disposal (wrapper: %s)', async wrap => {
    directory = await mkdtemp(join(tmpdir(), 'dsh-remote-control-'))
    const binary = await fakeSsh(directory, sshForward, wrap)
    const target = join(directory, 'ssh-target')
    // Only the disposable host dies; the test process observes the real SSH child outliving it.
    const host = spawn(process.execPath, ['--input-type=module', '-e', `
      import { apply } from '${new URL('../dist/index.js', import.meta.url).href}'
      let control
      globalThis.fetch = async () => new Response(null, { status: 303, headers: { 'set-cookie': 'session=test' } })
      apply({
        connection: { authenticatedUrl: url => url, fetch: { register(route) { control = route } } },
        webServer: { port: 1234 }, effect: register => register(),
      }, {
        ssh: { binary: process.argv[1], destination: 'relay', publicUrl: 'https://relay', remotePort: 18080, port: 22 },
        startupTimeoutMs: 5000, stopTimeoutMs: 1000, invitationTtlMs: 60000,
      })
      const response = await control.fetch(new Request('http://localhost/api/remote-control', {
        method: 'POST', body: JSON.stringify({ action: 'start' }),
      }))
      if (!response.ok) throw new Error(await response.text())
      process.kill(process.pid, 'SIGKILL')
    `, binary], { env: { ...process.env, DSH_HOME: directory }, stdio: 'inherit' })
    try {
      expect(await once(host, 'exit')).toEqual([null, 'SIGKILL'])
      expect(await readFile(join(directory, 'ssh-runs'), 'utf8')).toBe('1')
      await vi.waitFor(async () => { await expect(stat(target)).rejects.toMatchObject({ code: 'ENOENT' }) }, 2_000)
    } finally {
      if (await stat(target).catch(() => undefined)) {
        process.kill(Number(await readFile(join(directory, 'ssh-pid'), 'utf8')), 'SIGTERM')
      }
    }
  }, 10_000,
)

it.skipIf(process.platform === 'win32')('stops an SSH tunnel whose CLI is a wrapper script', async () => {
  const route = await sshRoute(sshForward, {}, 5_000, true)
  expect((await begin(route)).status).toBe(200)
  const state = join(directory as string, 'ssh-target')
  expect(await readFile(state, 'utf8')).toContain('http://127.0.0.1:')
  const stopping = Date.now()
  const stopped = await route.fetch(new Request('http://localhost/api/remote-control', {
    method: 'POST', body: JSON.stringify({ action: 'stop' }),
  }))
  expect(stopped.status).toBe(200)
  expect(Date.now() - stopping).toBeLessThan(10_000)
  await expect(readFile(state, 'utf8')).rejects.toThrow()
}, 30_000)

it.skipIf(process.platform === 'win32')(
  'restores a paired SSH tunnel even after a long outage but never undoes a user stop', async () => {
  const script = `
const target = path.join(home, 'tunnel-target')
if (fs.existsSync(path.join(home, 'offline'))) {
  fs.writeFileSync(path.join(home, 'offline-attempt'), '1')
  process.exit(7)
}
const forward = args[args.indexOf('-R') + 1].split(':')
fs.writeFileSync(target, 'http://' + forward[2] + ':' + forward[3])
fs.writeFileSync(path.join(home, 'tunnel-pid'), String(process.pid))
process.on('SIGTERM', () => { fs.unlinkSync(target); process.exit(0) })
process.stderr.write('debug1: remote forward success for: listen ' + forward[0] + ':' + forward[1] + ',\\n')
setInterval(() => {}, 1000)
`
  const route = await sshRoute(script, { browserTtlMs: 0 })
  const response = await begin(route)
  expect(response.status, await response.clone().text()).toBe(200)
  const { url } = await response.json() as { url: string }
  const phone = async (path: string, cookie = ''): Promise<{ status: number; cookie: string }> => {
    const proxy = new URL(await readFile(join(directory!, 'tunnel-target'), 'utf8'))
    return new Promise((resolve, reject) => {
      httpRequest({ hostname: proxy.hostname, port: Number(proxy.port), path,
        headers: { host: '203.0.113.10', cookie } }, reply => {
        reply.resume()
        resolve({ status: reply.statusCode ?? 502, cookie: String(reply.headers['set-cookie'] ?? '').split(';', 1)[0]! })
      }).on('error', reject).end()
    })
  }
  const cookie = (await phone('/' + new URL(url).search)).cookie
  expect(cookie).toMatch(/^dsh-remote-control=/u)
  const firstPid = Number(await readFile(join(directory!, 'tunnel-pid'), 'utf8'))
  process.kill(firstPid, 'SIGTERM')
  await vi.waitFor(async () => {
    expect(Number(await readFile(join(directory!, 'tunnel-pid'), 'utf8'))).not.toBe(firstPid)
    expect(await (await route.fetch(new Request('http://localhost/api/remote-control'))).json())
      .toMatchObject({ active: true, paired: true })
  }, 8_000)
  expect((await phone('/api/echo', cookie)).status).toBe(303)
  await writeFile(join(directory!, 'offline'), '1')
  process.kill(Number(await readFile(join(directory!, 'tunnel-pid'), 'utf8')), 'SIGTERM')
  await vi.waitFor(async () => {
    expect(await readFile(join(directory!, 'offline-attempt'), 'utf8')).toBe('1')
  }, 5_000)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.now() + 61_000)
  // Keep real process/timer events, but cross the old one-minute recovery deadline.
  await new Promise(resolve => setTimeout(resolve, 2_300))
  await rm(join(directory!, 'offline'))
  await vi.waitFor(async () => {
    expect(await (await route.fetch(new Request('http://localhost/api/remote-control'))).json())
      .toMatchObject({ active: true, paired: true })
  }, 8_000)
  expect((await phone('/api/echo', cookie)).status).toBe(303)
  await rm(join(directory!, 'offline-attempt'))
  await writeFile(join(directory!, 'offline'), '1')
  process.kill(Number(await readFile(join(directory!, 'tunnel-pid'), 'utf8')), 'SIGTERM')
  await vi.waitFor(async () => {
    expect(await readFile(join(directory!, 'offline-attempt'), 'utf8')).toBe('1')
    expect(await (await route.fetch(new Request('http://localhost/api/remote-control'))).json()).toEqual({ active: false })
  }, 5_000)
  expect((await route.fetch(new Request('http://localhost/api/remote-control', {
    method: 'POST', body: JSON.stringify({ action: 'stop' }),
  }))).status).toBe(200)
  await rm(join(directory!, 'offline'))
  await new Promise(resolve => setTimeout(resolve, 2_300))
  await expect(readFile(join(directory!, 'tunnel-target'), 'utf8')).rejects.toThrow()
  await expect(readFile(join(directory!, 'dsh-remote-control', 'pairing.json'), 'utf8')).rejects.toThrow()
  expect(await (await route.fetch(new Request('http://localhost/api/remote-control'))).json()).toEqual({ active: false })
}, 30_000)

it.skipIf(process.platform === 'win32')('reopens a paired tunnel after reload until stopped', async () => {
  directory = await mkdtemp(join(tmpdir(), 'dsh-remote-control-'))
  process.env.DSH_HOME = directory
  const target = join(directory, 'ssh-target')
  const pairing = join(directory, 'dsh-remote-control', 'pairing.json')
  const binary = join(directory, 'ssh')
  await writeFile(binary, `#!/usr/bin/env node
const fs = require('node:fs')
const target = ${JSON.stringify(target)}
const args = process.argv.slice(2)
if (!args.includes('-R') || fs.existsSync(target)) process.exit(9)
const forward = args[args.indexOf('-R') + 1].split(':')
fs.writeFileSync(target, 'http://' + forward[2] + ':' + forward[3])
process.stderr.write('debug1: remote forward success for: listen ' + forward[0] + ':' + forward[1] + ', connect 127.0.0.1\\n')
process.on('SIGTERM', () => { fs.unlinkSync(target); process.exit(0) })
setInterval(() => {}, 1000)
`)
  await chmod(binary, 0o700)
  backend = createServer((req, res) => {
    if (req.url === '/?token=launch') {
      res.writeHead(303, { location: '/', 'set-cookie': 'dsh-session=signed; Path=/; HttpOnly' }).end()
      return
    }
    res.writeHead(req.headers.cookie === 'dsh-session=signed' ? 204 : 401).end()
  })
  await new Promise<void>(resolve => { backend?.listen(0, '127.0.0.1', resolve) })
  const dshPort = (backend.address() as AddressInfo).port
  /** One plugin instance, as a reload or a DSH restart creates it. */
  const load = (): { control: ConnectionFetchRoute; unload: () => Promise<void> } => {
    let route: ConnectionFetchRoute | undefined
    let dispose: (() => void | Promise<void>) | undefined
    apply({
      connection: {
        authenticatedUrl: (url: string) => url + '?token=launch',
        fetch: { register(value: ConnectionFetchRoute) { route = value; return async () => {} } },
      },
      webServer: { port: dshPort },
      workspaceRegistry: { get: (id: string) => ({ workspaceId: id }) },
      effect(register: () => (() => void | Promise<void>)) {
        const registered = register()
        if (route !== undefined) dispose = registered
      },
    } as never as Context, {
      invitationTtlMs: 60_000,
      browserTtlMs: 0, startupTimeoutMs: 5_000, stopTimeoutMs: 5_000, phoneSilenceMs: 60_000, agentBoardRows: 5,
      ssh: { binary, destination: 'ubuntu@relay.example', publicUrl: 'https://203.0.113.10', port: 22, remotePort: 18080 },
    })
    if (route === undefined) throw new Error('Control route not installed')
    stop = async () => { await dispose?.() }
    return { control: route, unload: stop }
  }
  const post = (control: ConnectionFetchRoute, body: object) => control.fetch(
    new Request('http://localhost/api/remote-control', { method: 'POST', body: JSON.stringify(body) }))
  /** A phone request arriving through whichever proxy the tunnel currently targets. */
  const phone = async (path: string, cookie = ''): Promise<{ status: number; setCookie: string }> => {
    const proxy = new URL(await readFile(target, 'utf8'))
    return new Promise((resolve, reject) => {
      httpRequest({
        hostname: proxy.hostname, port: Number(proxy.port), path, headers: { host: '203.0.113.10', cookie },
      }, (reply) => {
        reply.resume()
        resolve({ status: reply.statusCode ?? 502, setCookie: String(reply.headers['set-cookie'] ?? '') })
      }).on('error', reject).end()
    })
  }
  const tunnelled = async (): Promise<boolean> => {
    for (let waited = 0; waited < 8_000; waited += 100) {
      if (await readFile(target, 'utf8').then(value => value.startsWith('http://127.0.0.1:'), () => false)) return true
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    return false
  }

  const first = load()
  const { url } = await (await post(first.control, { action: 'start', workspaceId: 'workspace-1' })).json() as { url: string }
  const cookie = (await phone('/' + new URL(url).search)).setCookie.split(';', 1)[0] ?? ''
  expect(cookie).toMatch(/^dsh-remote-control=/u)
  expect((await phone('/api/echo', cookie)).status).toBe(204)
  const firstProxy = await readFile(target, 'utf8')
  // Only a hash survives on disk, readable by the owner alone.
  expect(await readFile(pairing, 'utf8')).not.toContain(cookie.slice('dsh-remote-control='.length))
  expect((await stat(pairing)).mode & 0o777).toBe(0o600)

  await first.unload()
  await expect(readFile(target, 'utf8')).rejects.toThrow()
  // The previous instance's tunnel can still hold the port when the next one loads.
  await writeFile(target, 'http://127.0.0.1:' + String(dshPort))
  const second = load()
  await new Promise(resolve => setTimeout(resolve, 500))
  await rm(target)
  expect(await tunnelled()).toBe(true)
  expect(await readFile(target, 'utf8')).not.toBe(firstProxy)
  // The proxy listens before the tunnel is confirmed ready.
  await vi.waitFor(async () => {
    expect(await (await second.control.fetch(new Request('http://localhost/api/remote-control'))).json())
      .toEqual({ active: true, paired: true, pairedUntil: -1 })
  }, 5_000)
  expect((await phone('/api/echo', cookie)).status).toBe(204)
  expect((await phone('/api/echo', cookie)).setCookie).toContain(cookie + '; Max-Age=')
  expect((await phone('/' + new URL(url).search, cookie)).status).toBe(303)
  expect((await phone('/api/echo')).status).toBe(401)
  expect((await phone('/api/echo', 'dsh-remote-control=wrong')).status).toBe(401)

  // Stopping is the user's revocation: nothing comes back on the next load.
  expect((await post(second.control, { action: 'stop' })).status).toBe(200)
  await expect(readFile(pairing, 'utf8')).rejects.toThrow()
  await second.unload()
  // Nor does access whose lifetime ran out while DSH was not running.
  await writeFile(pairing, JSON.stringify({ hash: 'expired', expiresAt: Date.now() - 1 }))
  const third = load()
  await new Promise(resolve => setTimeout(resolve, 500))
  await expect(readFile(target, 'utf8')).rejects.toThrow()
  expect(await (await third.control.fetch(new Request('http://localhost/api/remote-control'))).json())
    .toEqual({ active: false })
}, 30_000)

/** Split a WebSocket byte stream into frames, leaving payloads masked. */
function frames(bytes: Buffer): { opcode: number; payload: Buffer }[] {
  const result: { opcode: number; payload: Buffer }[] = []
  for (let offset = 0; offset + 2 <= bytes.length;) {
    const short = (bytes[offset + 1] ?? 0) & 0x7f
    const extended = short === 126 ? 2 : short === 127 ? 8 : 0
    const header = 2 + extended + (((bytes[offset + 1] ?? 0) & 0x80) === 0 ? 0 : 4)
    if (offset + header > bytes.length) break
    const length = extended === 0 ? short : extended === 2 ? bytes.readUInt16BE(offset + 2) : Number(bytes.readBigUInt64BE(offset + 2))
    result.push({ opcode: (bytes[offset] ?? 0) & 0x0f, payload: bytes.subarray(offset + header, offset + header + length) })
    offset += header + length
  }
  return result
}

it.skipIf(process.platform === 'win32')('answers DSH heartbeats for a slow phone and drops a silent one', async () => {
  directory = await mkdtemp(join(tmpdir(), 'dsh-remote-control-'))
  process.env.DSH_HOME = directory
  const target = join(directory, 'ssh-target')
  const binary = join(directory, 'ssh')
  await writeFile(binary, `#!/usr/bin/env node
const fs = require('node:fs')
const target = ${JSON.stringify(target)}
const args = process.argv.slice(2)
if (!args.includes('-R')) process.exit(9)
const forward = args[args.indexOf('-R') + 1].split(':')
fs.writeFileSync(target, 'http://' + forward[2] + ':' + forward[3])
process.stderr.write('debug1: remote forward success for: listen ' + forward[0] + ':' + forward[1] + ', connect 127.0.0.1\\n')
process.on('SIGTERM', () => { fs.unlinkSync(target); process.exit(0) })
setInterval(() => {}, 1000)
`)
  await chmod(binary, 0o700)
  backend = createServer((req, res) => {
    if (req.url === '/?token=launch') {
      res.writeHead(303, { location: '/', 'set-cookie': 'dsh-session=signed; Path=/; HttpOnly' }).end()
      return
    }
    res.writeHead(req.headers.cookie === 'dsh-session=signed' ? 204 : 401).end()
  })
  // DSH's gateway: a Ping every two seconds, and a socket that missed two of them is terminated.
  const received: Buffer[] = []
  let terminated = false
  backend.on('upgrade', (_req: IncomingMessage, socket: Duplex) => {
    socket.on('error', () => {})
    socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n')
    let missed = 0
    let seen = 0
    const heartbeat = setInterval(() => {
      const pongs = frames(Buffer.concat(received)).filter(frame => frame.opcode === 0xa).length
      if (pongs > seen) missed = 0
      seen = pongs
      if (missed >= 2) { terminated = true; socket.destroy(); return }
      missed++
      socket.write(Buffer.from([0x89, 0x00]))
    }, 2_000)
    socket.on('data', (chunk: Buffer) => { received.push(chunk) })
    socket.once('close', () => { clearInterval(heartbeat) })
  })
  await new Promise<void>(resolve => { backend?.listen(0, '127.0.0.1', resolve) })
  const dshPort = (backend.address() as AddressInfo).port
  const load = (phoneSilenceMs: number): ConnectionFetchRoute => {
    let route: ConnectionFetchRoute | undefined
    let dispose: (() => void | Promise<void>) | undefined
    apply({
      connection: {
        authenticatedUrl: (url: string) => url + '?token=launch',
        fetch: { register(value: ConnectionFetchRoute) { route = value; return async () => {} } },
      },
      webServer: { port: dshPort },
      workspaceRegistry: { get: (id: string) => ({ workspaceId: id }) },
      effect(register: () => (() => void | Promise<void>)) {
        const registered = register()
        if (route !== undefined) dispose = registered
      },
    } as never as Context, {
      invitationTtlMs: 60_000,
      browserTtlMs: 0, startupTimeoutMs: 5_000, stopTimeoutMs: 5_000, phoneSilenceMs, agentBoardRows: 5,
      ssh: { binary, destination: 'ubuntu@relay.example', publicUrl: 'https://203.0.113.10', port: 22, remotePort: 18080 },
    })
    if (route === undefined) throw new Error('Control route not installed')
    stop = async () => { await dispose?.() }
    return route
  }
  /** Pair, then open the phone's live stream through the proxy. */
  const connect = async (control: ConnectionFetchRoute): Promise<Duplex> => {
    const { url } = await (await control.fetch(new Request('http://localhost/api/remote-control', {
      method: 'POST', body: JSON.stringify({ action: 'refresh' }),
    }))).json() as { url: string }
    const proxy = new URL(await readFile(target, 'utf8'))
    const headers = { host: '203.0.113.10' }
    const cookie = await new Promise<string>((resolve, reject) => {
      httpRequest({ hostname: proxy.hostname, port: Number(proxy.port), path: '/' + new URL(url).search, headers }, (reply) => {
        reply.resume()
        resolve(String(reply.headers['set-cookie'] ?? '').split(';', 1)[0] ?? '')
      }).on('error', reject).end()
    })
    return new Promise((resolve, reject) => {
      const outgoing = httpRequest({
        hostname: proxy.hostname, port: Number(proxy.port), path: '/api/remote.mux',
        headers: { ...headers, cookie, connection: 'Upgrade', upgrade: 'websocket' },
      })
      outgoing.on('upgrade', (_reply, socket) => { socket.on('error', () => {}); socket.resume(); resolve(socket) })
      outgoing.on('response', (reply) => { reply.resume(); reject(new Error('Upgrade refused: ' + String(reply.statusCode))) })
      outgoing.on('error', reject)
      outgoing.end()
    })
  }

  // The Pings reach this phone, but its Pongs are still queued behind a session snapshot on a slow relay.
  const slow = await connect(load(60_000))
  let slowClosed = false
  slow.once('close', () => { slowClosed = true })
  // Frames that cross the link in pieces must reach DSH whole, with nothing spliced into them:
  // one of each length encoding, cut inside its mask key or its extended length.
  const frame = (length: number): Buffer => Buffer.concat([
    length < 126 ? Buffer.from([0x81, 0x80 | length])
      : length < 65_536 ? Buffer.from([0x81, 0xfe, length >> 8, length & 0xff])
        : Buffer.from([0x81, 0xff, 0, 0, 0, 0, 0, length >> 16, (length >> 8) & 0xff, length & 0xff]),
    Buffer.from([1, 2, 3, 4]), Buffer.alloc(length, length % 251),
  ])
  for (const [length, cut] of [[5, 4], [300, 3], [70_000, 12]] as const) {
    slow.write(frame(length).subarray(0, cut))
    await new Promise(resolve => setTimeout(resolve, 1_300))
    slow.write(frame(length).subarray(cut))
  }
  await new Promise(resolve => setTimeout(resolve, 3_000))
  expect(terminated).toBe(false)
  expect(slowClosed).toBe(false)
  const upstream = frames(Buffer.concat(received))
  expect(upstream.filter(frame => frame.opcode === 0x1).map(frame => frame.payload.length)).toEqual([5, 300, 70_000])
  expect(upstream.every(frame => (frame.opcode === 0xa && frame.payload.length === 0)
    || (frame.opcode === 0x1 && frame.payload.every(byte => byte === frame.payload.length % 251)))).toBe(true)
  expect(upstream.filter(frame => frame.opcode === 0xa).length).toBeGreaterThanOrEqual(2)
  await stop?.()

  // A phone that left without closing its stream must not hold it open forever.
  received.length = 0
  const silent = await connect(load(1_500))
  const silentClosed = new Promise<void>((resolve) => { silent.once('close', () => { resolve() }) })
  await expect(Promise.race([
    silentClosed.then(() => 'closed'),
    new Promise(resolve => setTimeout(() => { resolve('open') }, 3_500)),
  ])).resolves.toBe('closed')
  expect(terminated).toBe(false)
}, 30_000)

it('names this computer in the switcher by default and bounds a configured name', () => {
  expect(z.resolve({}, Config, {})[0].machineName).toBeUndefined()
  expect(z.resolve({ machineName: 'Mac mini' }, Config, {})[0].machineName).toBe('Mac mini')
  expect(() => z.resolve({ machineName: '' }, Config, {})).toThrow()
  expect(z.resolve({ machineName: 'x'.repeat(32) }, Config, {})[0].machineName).toHaveLength(32)
  expect(() => z.resolve({ machineName: 'x'.repeat(33) }, Config, {})).toThrow()
})

it.skipIf(process.platform === 'win32')(
  'keeps computers on one public host apart by port and lists them for the phone', async () => {
  const route = await sshRoute(sshForward, {
    browserTtlMs: 0, machineName: 'Mac <mini>',
    ssh: { destination: 'ubuntu@relay.example', publicUrl: 'https://203.0.113.10:8443', binary: 'ssh', port: 22, remotePort: 18081 },
  })
  const response = await begin(route)
  expect(response.status, await response.clone().text()).toBe(200)
  const { url } = await response.json() as { url: string }
  expect(url).toMatch(/^https:\/\/203\.0\.113\.10:8443\/\?pair=/u)
  const proxy = new URL(await readFile(join(directory!, 'ssh-target'), 'utf8'))
  const phone = (path: string, more: Record<string, string> = {}): Promise<{ status: number; cookies: string[]; body: string }> =>
    new Promise((resolve, reject) => {
      httpRequest({ hostname: proxy.hostname, port: Number(proxy.port), path,
        headers: { host: '203.0.113.10:8443', ...more } }, (reply) => {
        const chunks: Buffer[] = []
        reply.on('data', (chunk: Buffer) => { chunks.push(chunk) })
        reply.on('end', () => {
          resolve({ status: reply.statusCode ?? 502, cookies: reply.headers['set-cookie'] ?? [],
            body: Buffer.concat(chunks).toString('utf8') })
        })
      }).on('error', reject).end()
    })
  // The fence compares the whole authority: the bare host belongs to the computer on 443.
  expect((await phone('/', {})).status).toBe(401)
  expect(await new Promise<number>((resolve, reject) => {
    httpRequest({ hostname: proxy.hostname, port: Number(proxy.port), path: '/api/echo', headers: { host: '203.0.113.10' } },
      (reply) => { reply.resume(); resolve(reply.statusCode ?? 502) }).on('error', reject).end()
  })).toBe(403)

  const paired = await phone('/' + new URL(url).search)
  expect(paired.status).toBe(303)
  const credential = paired.cookies[0]!.split(';', 1)[0]!
  // Cookies ignore ports, so this computer may not take over the name the computer on 443 uses.
  expect(credential).toMatch(/^dsh-remote-control-8443=/u)
  const token = credential.slice('dsh-remote-control-8443='.length)
  // The 443 computer's credential rides along in the same Cookie header and must not shadow this one.
  const both = 'dsh-remote-control=other-computer; ' + credential
  expect((await phone('/api/echo', { cookie: both })).status).toBe(303)
  expect((await phone('/api/echo', { cookie: 'dsh-remote-control=other-computer' })).status).toBe(401)
  // Another computer's page is same-site here (ports do not count): it may only open this one's home page.
  for (const site of ['same-site', 'cross-site']) {
    expect((await phone('/api/echo', { cookie: credential, 'sec-fetch-site': site })).status).toBe(403)
    expect((await phone('/api/echo', { cookie: credential, 'sec-fetch-site': site, 'sec-fetch-dest': 'image' })).status).toBe(403)
    expect((await phone('/', { cookie: credential, 'sec-fetch-site': site, accept: 'text/html' })).status).toBe(303)
  }
  expect((await phone('/api/echo', { cookie: credential, 'sec-fetch-site': 'same-origin' })).status).toBe(303)
  expect((await phone('/api/echo', { cookie: 'dsh-remote-control-84430=' + token })).status).toBe(401)
  // A phone paired before the rename still gets in, and is moved to this computer's own name.
  const legacy = await phone('/api/echo', { cookie: 'dsh-remote-control=' + token })
  expect(legacy.status).toBe(303)
  expect(legacy.cookies[0]).toMatch(new RegExp('^dsh-remote-control-8443=' + token + ';'))

  // A page load records this computer after the ones the phone already knows, under its current name.
  const listed = 'dsh-remote-machines=' + encodeURIComponent(JSON.stringify([[443, 'MacBook'], [8443, 'old name']]))
  const page = await phone('/', { cookie: credential + '; ' + listed, accept: 'text/html' })
  expect(page.status).toBe(303)
  expect(page.cookies).toEqual([expect.stringMatching(/^dsh-remote-control-8443=/u),
    machinesCookie([[443, 'MacBook'], [8443, 'Mac <mini>']])])
  expect(page.cookies[1]).not.toContain('HttpOnly')
  // Only page loads list the computer; API calls leave the list alone.
  expect((await phone('/api/echo', { cookie: credential + '; ' + listed })).cookies).toHaveLength(1)
  const garbled = await phone('/', { cookie: credential + '; dsh-remote-machines=%5B%5B0%2C%22x%22%5D', accept: 'text/html' })
  expect(garbled.cookies[1]).toBe(machinesCookie([[8443, 'Mac <mini>']]))

  // A refused page links the other computers the phone knows, escaped, and never this one.
  const hostile = 'dsh-remote-machines=' + encodeURIComponent(JSON.stringify([[443, '<b>MacBook</b>'], [8443, 'Mac <mini>'], [9443, 'Studio']]))
  const refused = await phone('/', { cookie: hostile, accept: 'text/html' })
  expect(refused.status).toBe(401)
  expect(refused.cookies).toEqual([])
  expect(refused.body).toContain('<a href="https://203.0.113.10/">&lt;b&gt;MacBook&lt;/b&gt;</a>')
  expect(refused.body).toContain('<a href="https://203.0.113.10:9443/">Studio</a>')
  expect(refused.body).not.toContain('8443/"')
  expect(refused.body).not.toContain('<b>')
  expect((await phone('/', {})).body).not.toContain('切换到其他电脑')
}, 20_000)

/** Drive separate plugin instances through the same loopback transport as the SSH tests. */
async function computers() {
  directory = await mkdtemp(join(tmpdir(), 'dsh-computers-'))
  const homes = new Map<string, string>()
  const cleanup = new Set<() => void | Promise<void>>()
  stop = async () => { for (const dispose of cleanup) await dispose() }
  backend = createServer((req, res) => {
    if (req.url === '/?token=launch') {
      res.writeHead(303, { location: '/', 'set-cookie': 'dsh-session=signed; HttpOnly' }).end()
    } else if (req.headers.cookie !== 'dsh-session=signed') res.writeHead(401).end()
    else if (req.url === '/') res.writeHead(200, { 'content-type': 'text/html' }).end('<head></head><main>DSH</main>')
    else res.end('connected')
  })
  backend.on('upgrade', (req, socket) => {
    if (req.headers.cookie !== 'dsh-session=signed') { socket.destroy(); return }
    socket.on('error', () => {})
    socket.write('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n')
    socket.pipe(socket)
  })
  await new Promise<void>(resolve => { backend!.listen(0, '127.0.0.1', resolve) })
  const port = (backend.address() as AddressInfo).port
  const realFetch = globalThis.fetch
  // Only the HTTPS relay is substituted. Both ends still use their actual HTTP servers.
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString())
    if (url.protocol === 'http:') return realFetch(input, init)
    const home = homes.get(url.origin)
    if (!home) throw new Error('Unexpected relay')
    const target = await readFile(join(home, 'ssh-target'), 'utf8')
    const headers = Object.fromEntries(new Headers(init?.headers))
    return new Promise((resolve, reject) => {
      httpRequest(target + url.pathname + url.search, {
        method: init?.method ?? 'GET', headers: { host: url.host, ...headers },
      }, reply => {
        const chunks: Buffer[] = []
        reply.on('data', chunk => chunks.push(chunk))
        reply.on('end', () => resolve(new Response(Buffer.concat(chunks), {
          status: reply.statusCode!, headers: reply.headers as HeadersInit,
        })))
      }).on('error', reject).end(init?.body)
    })
  })
  return async (name: string, publicPort: number, invitationTtlMs = 60_000) => {
    const origin = new URL('https://203.0.113.10:' + publicPort).origin
    const home = homes.get(origin) ?? await mkdtemp(join(directory!, name))
    homes.set(origin, home)
    const binary = await fakeSsh(home, sshForward, false)
    let route!: ConnectionFetchRoute
    const disposers: (() => void | Promise<void>)[] = []
    const ctx = {
      connection: {
        authenticatedUrl: (url: string) => url + '?token=launch',
        fetch: { register(value: ConnectionFetchRoute) {
          if (value.path === '/api/remote-control') route = value
          return () => {}
        } },
      },
      webServer: { port },
      effect(register: () => () => void | Promise<void>) { disposers.push(register()) },
    }
    process.env.DSH_HOME = home
    apply(ctx as never as Context, {
      machineName: name, browserTtlMs: 0, invitationTtlMs,
      startupTimeoutMs: 5_000, stopTimeoutMs: 5_000, phoneSilenceMs: 60_000, agentBoardRows: 5,
      ssh: { binary, destination: 'relay', publicUrl: origin, port: 22, remotePort: publicPort },
    })
    const unload = async () => {
      for (const dispose of disposers.splice(0).reverse()) await dispose()
      cleanup.delete(unload)
    }
    cleanup.add(unload)
    const post = (action: string, args = {}) => route.fetch(new Request('http://localhost/api/remote-control', {
      method: 'POST', body: JSON.stringify({ action, ...args }),
    }))
    const command = async (action: string, args = {}) => {
      const response = await post(action, args)
      expect(response.status, await response.clone().text()).toBe(200)
      return response.json() as Promise<{ url: string; computers: { origin: string; name: string }[] }>
    }
    const stream = async (cookie: string) => {
      const target = await readFile(join(home, 'ssh-target'), 'utf8')
      return new Promise<Duplex>((resolve, reject) => {
        const request = httpRequest(target + '/api/stream', { headers: {
          cookie, origin, host: new URL(origin).host, upgrade: 'websocket', connection: 'Upgrade',
        } })
        request.on('upgrade', (_, socket) => { socket.on('error', () => {}); socket.resume(); resolve(socket) })
        request.on('response', res => { res.resume(); reject(new Error('Upgrade rejected: ' + res.statusCode)) })
        request.on('error', reject).end()
      })
    }
    return { origin, home, unload, post, command, stream }
  }
}

it.skipIf(process.platform === 'win32')('pairs two computers in both directions from one dedicated invitation', async () => {
  const create = await computers()
  const a = await create('书房', 443)
  const b = await create('客厅', 8443)
  expect((await a.command('computers')).computers).toEqual([])
  await expect(readFile(join(a.home, 'ssh-target'))).rejects.toThrow()
  const { url } = await b.command('inviteComputer')
  expect(url).toMatch(/^https:\/\/203\.0\.113\.10:8443\/#computer=[\w-]{43}$/u)
  await a.command('pairComputer', { url })
  expect((await a.command('computers')).computers).toEqual([{ name: '客厅', origin: b.origin }])
  expect((await b.command('computers')).computers).toEqual([{ name: '书房', origin: a.origin }])
  expect((await a.post('pairComputer', { url })).status).toBe(409)
  expect((await stat(join(b.home, 'dsh-remote-control', 'computers.json'))).mode & 0o777).toBe(0o600)
  expect(await readFile(join(a.home, 'dsh-remote-control', 'computers.json'), 'utf8')).not.toContain(new URL(url).hash.slice(10))
})

it.skipIf(process.platform === 'win32')('opens both desktop sessions without using or replacing a phone cookie', async () => {
  const create = await computers()
  const a = await create('一号', 443)
  const b = await create('二号', 8443)
  const phone = await fetch((await b.command('start')).url)
  const mobile = phone.headers.get('set-cookie')!.split(';')[0]!
  await a.command('pairComputer', { url: (await b.command('inviteComputer')).url })
  for (const [local, remote] of [[a, b], [b, a]] as const) {
    const { url } = await local.command('openComputer', { origin: remote.origin })
    expect(new URL(url).origin).toBe(remote.origin)
    const accepted = await fetch(url)
    expect(accepted.status).toBe(200)
    expect(accepted.headers.get('referrer-policy')).toBe('no-referrer')
    expect(accepted.headers.get('content-security-policy')).toContain('frame-ancestors')
    const bootstrap = await accepted.text()
    const nonce = /script-src 'nonce-([\w-]+)'/u.exec(accepted.headers.get('content-security-policy')!)?.[1]
    expect(nonce).toBeTruthy()
    expect(bootstrap).toContain('<script nonce="' + nonce + '">')
    expect(bootstrap).toContain('addEventListener("load",()=>location.replace("/"))')
    expect(bootstrap).not.toContain(new URL(url).searchParams.get('desktop'))
    const authorization = accepted.headers.get('set-cookie')!
    expect(authorization).toContain('HttpOnly; Secure; SameSite=None; Partitioned')
    expect((await fetch(url)).status).toBe(401)
    const cookie = authorization.split(';')[0]!
    const page = await fetch(remote.origin, { headers: { cookie, accept: 'text/html', 'sec-fetch-site': 'same-origin' } })
    expect(page.status).toBe(200)
    expect(page.headers.get('content-security-policy')).toContain('frame-ancestors')
    expect(page.headers.has('set-cookie')).toBe(false)
    const html = await page.text()
    expect(html).toContain('data-dsh-remote-computer')
    expect(html).not.toContain('data-dsh-remote-control')
    expect((await fetch(remote.origin + '/api/echo', { headers: { cookie } })).status).toBe(200)
    for (const headers of [{ cookie, 'sec-fetch-site': 'same-site' }, { cookie, origin: local.origin }]) {
      expect((await fetch(remote.origin + '/api/echo', { headers })).status).toBe(403)
    }
    expect((await fetch(remote.origin + '/api/remote-control', { headers: { cookie } })).status).toBe(403)
    expect((await fetch(remote.origin + '/_dsh/computer', { method: 'POST', headers: { cookie } })).status).toBe(403)
    expect((await fetch(local.origin + '/api/echo', { headers: { cookie } })).status).toBe(401)
  }
  expect((await fetch(b.origin + '/api/echo', { headers: { cookie: mobile } })).status).toBe(200)
  expect((await a.post('openComputer', { origin: 'https://203.0.113.10:9443' })).status).toBe(409)
})

async function redeem(url: string) {
  const response = await fetch(url)
  expect(response.status).toBe(new URL(url).searchParams.has('desktop') ? 200 : 303)
  return response.headers.get('set-cookie')!.split(';')[0]!
}

it.skipIf(process.platform === 'win32')('revokes only the selected controller and stops only the last tunnel', async () => {
  const create = await computers()
  const a = await create('一号', 443)
  const b = await create('二号', 8443)
  const c = await create('三号', 9443)
  const mobile = await redeem((await b.command('start')).url)
  const phone = await b.stream(mobile)
  const first = await b.command('inviteComputer')
  await a.command('pairComputer', { url: first.url })
  await c.command('pairComputer', { url: (await b.command('inviteComputer')).url })
  const fromA = await redeem((await a.command('openComputer', { origin: b.origin })).url)
  const fromC = await redeem((await c.command('openComputer', { origin: b.origin })).url)
  const aStream = await b.stream(fromA)
  const cStream = await b.stream(fromC)
  const status = async (cookie: string) => (await fetch(b.origin + '/api/echo', { headers: { cookie } })).status
  expect(phone.destroyed).toBe(false)
  const replacement = await redeem((await b.command('refresh')).url)
  await vi.waitFor(() => expect(phone.destroyed).toBe(true))
  expect(await status(fromA)).toBe(200)
  expect(await status(fromC)).toBe(200)
  expect(await status(replacement)).toBe(200)
  await b.command('stop')
  expect(await status(replacement)).toBe(401)
  expect(await status(fromA)).toBe(200)
  expect(aStream.destroyed).toBe(false)
  expect(cStream.destroyed).toBe(false)
  const pending = (await a.command('openComputer', { origin: b.origin })).url
  await a.command('unpairComputer', { origin: b.origin })
  await vi.waitFor(() => expect(aStream.destroyed).toBe(true))
  expect((await fetch(pending)).status).toBe(401)
  expect(await status(fromA)).toBe(401)
  expect(await status(fromC)).toBe(200)
  expect(cStream.destroyed).toBe(false)
  const echoed = once(cStream, 'data')
  cStream.write('ping')
  expect((await echoed)[0].toString()).toBe('ping')
  expect((await b.command('computers')).computers).toEqual([{ name: '三号', origin: c.origin }])
  await expect(readFile(join(a.home, 'ssh-target'))).rejects.toThrow()
  await b.command('unpairComputer', { origin: c.origin })
  await vi.waitFor(() => expect(cStream.destroyed).toBe(true))
  for (const machine of [b, c]) {
    await vi.waitFor(async () => { await expect(readFile(join(machine.home, 'ssh-target'))).rejects.toThrow() })
    expect((await machine.command('computers')).computers).toEqual([])
  }
})

it.skipIf(process.platform === 'win32')('restores desktop-only tunnels and keeps a phone when its last computer is removed', async () => {
  const create = await computers()
  const a = await create('一号', 443)
  let b = await create('二号', 8443)
  await a.command('pairComputer', { url: (await b.command('inviteComputer')).url })
  const before = await redeem((await a.command('openComputer', { origin: b.origin })).url)
  await b.unload()
  b = await create('二号', 8443)
  await vi.waitFor(async () => expect(await readFile(join(b.home, 'ssh-target'), 'utf8')).toContain('127.0.0.1'))
  expect((await fetch(b.origin, { headers: { cookie: before } })).status).toBe(401)
  await redeem((await a.command('openComputer', { origin: b.origin })).url)
  const mobile = await redeem((await b.command('start')).url)
  await b.command('unpairComputer', { origin: a.origin })
  expect((await fetch(b.origin, { headers: { cookie: mobile } })).status).toBe(200)
  expect((await a.command('computers')).computers).toEqual([])
})

it.skipIf(process.platform === 'win32')('rejects phone links, self-pairing, other relays, expired and cancelled invitations', async () => {
  const create = await computers()
  const a = await create('一号', 443)
  const b = await create('二号', 8443)
  const { url } = await b.command('inviteComputer')
  for (const bad of [url.replace('203.0.113.10', 'elsewhere.invalid'), url.replace(':8443', ''),
    url.replace('https://', 'http://'), url.replace('https://', 'https://test@'),
    url + '&extra', url.replace('#computer=', '?pair='), url.replace('/#', '/path#')]) {
    expect((await a.post('pairComputer', { url: bad })).status).toBe(409)
  }
  await expect(readFile(join(a.home, 'ssh-target'))).rejects.toThrow()
  const newer = await b.command('inviteComputer')
  expect((await a.post('pairComputer', { url })).status).toBe(409)
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.now() + 61_000)
  expect((await a.post('pairComputer', { url: newer.url })).status).toBe(409)
  vi.useRealTimers()
  const cancelled = await b.command('inviteComputer')
  await b.command('cancelComputer')
  expect((await a.post('pairComputer', { url: cancelled.url })).status).toBe(409)
  expect((await b.command('computers')).computers).toEqual([])
  await expect(readFile(join(a.home, 'ssh-target'))).rejects.toThrow()
  await expect(readFile(join(b.home, 'ssh-target'))).rejects.toThrow()
})

it.skipIf(process.platform === 'win32')('lets a genuine peer retry a failed callback without accepting a forged address', async () => {
  const create = await computers()
  const a = await create('一号', 443)
  const b = await create('二号', 8443)
  const { url } = await b.command('inviteComputer')
  const forged = await fetch(b.origin + '/_dsh/computer', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + new URL(url).hash.slice(10) },
    body: JSON.stringify({ action: 'pair', origin: a.origin, name: '伪造', nonce: 'a'.repeat(43) }),
  })
  expect(forged.ok).toBe(false)
  expect((await b.command('computers')).computers).toEqual([])
  await a.command('pairComputer', { url })
  expect((await b.command('computers')).computers).toEqual([{ name: '一号', origin: a.origin }])
  expect(await b.command('computers')).not.toHaveProperty('url')
})

it.skipIf(process.platform === 'win32')('restores a local invitation and revokes an offline computer immediately', async () => {
  const create = await computers()
  const a = await create('一号', 443)
  const b = await create('二号', 8443)
  const { url } = await b.command('inviteComputer')
  expect((await b.command('computers')).url).toBe(url)
  await a.command('pairComputer', { url })
  const phone = await redeem((await b.command('start')).url)
  const cookie = await redeem((await a.command('openComputer', { origin: b.origin })).url)
  await a.unload()
  expect(await b.command('unpairComputer', { origin: a.origin })).toMatchObject({ notified: false, computers: [] })
  expect((await fetch(b.origin, { headers: { cookie } })).status).toBe(401)
  expect((await fetch(b.origin, { headers: { cookie: phone } })).status).toBe(200)
})

it.skipIf(process.platform === 'win32')('keeps the other pending invitation usable when cancelling phone or computer pairing', async () => {
  const create = await computers()
  const a = await create('一号', 443)
  const b = await create('二号', 8443)
  const phone = await a.command('start')
  await a.command('inviteComputer')
  await a.command('cancelComputer')
  await redeem(phone.url)
  const { url } = await a.command('inviteComputer')
  await a.command('stop')
  await b.command('pairComputer', { url })
  expect((await a.command('computers')).computers).toEqual([{ name: '二号', origin: b.origin }])
})

it.skipIf(process.platform === 'win32')('expires a desktop entry ticket after 30 seconds without revoking the pair', async () => {
  const create = await computers()
  const a = await create('一号', 443)
  const b = await create('二号', 8443)
  await a.command('pairComputer', { url: (await b.command('inviteComputer')).url })
  const { url } = await a.command('openComputer', { origin: b.origin })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.now() + 30_001)
  expect((await fetch(url)).status).toBe(401)
  await redeem((await a.command('openComputer', { origin: b.origin })).url)
})

it.skipIf(process.platform === 'win32')('closes the shared tunnel when the remaining phone invitation expires', async () => {
  const create = await computers()
  const a = await create('一号', 443, 1_000)
  await a.command('start')
  await a.command('inviteComputer')
  await a.command('cancelComputer')
  const target = join(a.home, 'ssh-target')
  expect(await readFile(target, 'utf8')).toContain('127.0.0.1')
  await vi.waitFor(async () => { await expect(readFile(target)).rejects.toThrow() }, { timeout: 3_000 })
})

it.skipIf(process.platform === 'win32')('reports limit when the target computer is full and still allows re-pairing an existing peer', async () => {
  const create = await computers()
  const a = await create('新电脑', 443)
  const existing = await create('旧电脑', 8444)
  let b = await create('满载机', 8443)
  await b.unload()
  const records = [
    { name: '旧电脑', origin: existing.origin, key: 'k'.repeat(43) },
    ...Array.from({ length: 11 }, (_, i) => ({
      name: '电脑' + String(i), origin: 'https://203.0.113.10:' + String(9000 + i), key: 'k'.repeat(43),
    })),
  ]
  const dataDir = join(b.home, 'dsh-remote-control')
  await mkdir(dataDir, { recursive: true })
  await writeFile(join(dataDir, 'computers.json'), JSON.stringify({ origin: b.origin, computers: records }))
  b = await create('满载机', 8443)
  const { url } = await b.command('inviteComputer')
  const rejected = await a.post('pairComputer', { url })
  expect(rejected.status).toBe(409)
  expect(await rejected.text()).toBe('limit')
  expect((await b.command('computers')).url).toBe(url)
  await existing.command('pairComputer', { url })
  expect((await existing.command('computers')).computers).toEqual([{ name: '满载机', origin: b.origin }])
})

it.skipIf(process.platform === 'win32')('reports unauthorized if the invitation is cancelled mid-confirm and saveFailed if storage is unwritable', async () => {
  const create = await computers()
  const a = await create('一号', 443)
  const b = await create('二号', 8443)
  await b.command('start')
  const { url } = await b.command('inviteComputer')
  const baseFetch = vi.mocked(globalThis.fetch).getMockImplementation()!
  let cancelled = false
  vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
    const href = input instanceof Request ? input.url : input.toString()
    if (!cancelled && href === a.origin + '/_dsh/computer') {
      cancelled = true
      await b.command('cancelComputer')
    }
    return baseFetch(input, init)
  })
  const midCancel = await a.post('pairComputer', { url })
  expect(midCancel.status).toBe(409)
  expect(await midCancel.text()).toBe('unauthorized')
  const next = await b.command('inviteComputer')
  const dir = join(a.home, 'dsh-remote-control')
  await mkdir(dir, { recursive: true })
  await chmod(dir, 0o500)
  try {
    const failed = await a.post('pairComputer', { url: next.url })
    expect(failed.status).toBe(409)
    expect(await failed.text()).toBe('saveFailed')
    expect((await b.command('computers')).computers).toEqual([])
  } finally {
    await chmod(dir, 0o700)
  }
})
