/** Web pages opened on this computer's network and operated from the paired phone. */

import { spawn, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Readable, Writable } from 'node:stream'

/** Phone viewport in CSS pixels plus its pixel density. */
interface Size { width: number; height: number; scale: number }

/** Everything the phone may do to the page; nothing else reaches the browser. */
type Action =
  | { type: 'touchStart' | 'touchMove'; x: number; y: number }
  | { type: 'wheel'; x: number; y: number; deltaX: number; deltaY: number }
  | { type: 'zoom'; x: number; y: number; factor: number }
  | { type: 'touchEnd' | 'touchCancel' | 'back' | 'reload' }
  | { type: 'text'; text: string }
  | { type: 'key'; key: keyof typeof KEYS }
  | { type: 'dialog'; accept: boolean }
  | ({ type: 'resize' } & Size)

const KEYS = {
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' },
  Backspace: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
}

/** A phone in the background drops its stream; the page waits this long for it to come back. */
const IDLE_MS = 5 * 60_000
const START_MS = 20_000
const EXIT_MS = 3_000
/** Keeps relays from closing a still page's stream. */
const HEARTBEAT_MS = 15_000

/** Native select menus are drawn outside the page, so the picture never shows them; Chrome's in-page picker is. */
const SELECTS = `(() => {
  const add = () => {
    const style = document.createElement('style')
    style.textContent = 'select:not([multiple],[size]),::picker(select){appearance:base-select}select{align-items:center}'
    document.documentElement.append(style)
  }
  if (document.documentElement) add()
  else new MutationObserver((_, seen) => { if (document.documentElement) { seen.disconnect(); add() } }).observe(document, { childList: true })
})()`

function installedBrowser(): string | undefined {
  const { ProgramFiles = 'C:\\Program Files', 'ProgramFiles(x86)': x86 = 'C:\\Program Files (x86)' } = process.env
  const known = process.platform === 'darwin' ? [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ] : process.platform === 'win32' ? [
    join(ProgramFiles, 'Google\\Chrome\\Application\\chrome.exe'),
    join(x86, 'Microsoft\\Edge\\Application\\msedge.exe'),
  ] : ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge']
  return known.find(existsSync)
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function within(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && value >= min && value <= max
}

function isSize(value: Record<string, unknown>): value is Record<string, unknown> & Size {
  return within(value.width, 1, 4096) && within(value.height, 1, 4096) && within(value.scale, 0.5, 4)
}

function isPoint(value: Record<string, unknown>): boolean {
  return within(value.x, -4096, 8192) && within(value.y, -4096, 8192)
}

function isAction(value: unknown): value is Action {
  if (!record(value)) return false
  switch (value.type) {
    case 'touchStart': case 'touchMove': return isPoint(value)
    case 'wheel': return isPoint(value) && within(value.deltaX, -4096, 4096) && within(value.deltaY, -4096, 4096)
    case 'zoom': return isPoint(value) && within(value.factor, 0.1, 10)
    case 'touchEnd': case 'touchCancel': case 'back': case 'reload': return true
    case 'text': return typeof value.text === 'string' && value.text.length <= 10_000
    case 'key': return typeof value.key === 'string' && Object.hasOwn(KEYS, value.key)
    case 'dialog': return typeof value.accept === 'boolean'
    case 'resize': return isSize(value)
    default: return false
  }
}

type Json = Record<string, any>

/** DevTools over inherited pipes: no local port to attach to, and the browser exits when this process dies. */
function connect(child: ChildProcess, onEvent: (method: string, params: Json, session?: string) => void) {
  const input = child.stdio[3] as Writable
  const output = child.stdio[4] as Readable
  const waiting = new Map<number, { resolve: (result: Json) => void; reject: (error: Error) => void }>()
  let last = 0
  let pending: Buffer[] = []
  input.on('error', () => {})
  output.on('error', () => {})
  output.on('data', (chunk: Buffer) => {
    for (let end = chunk.indexOf(0); end !== -1; end = chunk.indexOf(0)) {
      const message = JSON.parse(Buffer.concat([...pending, chunk.subarray(0, end)]).toString('utf8')) as Json
      pending = []
      chunk = chunk.subarray(end + 1)
      const caller = waiting.get(message.id)
      waiting.delete(message.id)
      if (message.method !== undefined) onEvent(message.method, message.params, message.sessionId)
      else if (message.error !== undefined) caller?.reject(new Error(message.error.message))
      else caller?.resolve(message.result)
    }
    if (chunk.length > 0) pending.push(chunk)
  })
  child.once('close', () => {
    for (const { reject } of waiting.values()) reject(new Error('Browser exited'))
    waiting.clear()
  })
  return (method: string, params: Json = {}, sessionId?: string): Promise<Json> => new Promise((resolve, reject) => {
    waiting.set(++last, { resolve, reject })
    input.write(JSON.stringify({ id: last, method, params, sessionId }) + '\0')
  })
}

/** One opened link: its own browser process, the page on screen and the pages it opened. */
async function openPage(binary: string, profile: string, url: string, initial: Size, idleMs: number, mobile: boolean) {
  const id = randomUUID()
  const encoder = new TextEncoder()
  let size = initial
  /** Open pages, oldest first; the last one is on screen. */
  const pages: { target: string; session: string; dialog?: { message: string; confirm: boolean } }[] = []
  let userAgent = ''
  let viewer: ReadableStreamDefaultController<Uint8Array> | undefined
  let frame = 0
  const acks = new Map<number, () => void>()
  let idle: ReturnType<typeof setTimeout> | undefined
  let ready = (): void => {}
  const shown = new Promise<void>((resolve) => { ready = resolve })
  /** The page made for the link; whatever the browser brought along before it is closed. */
  let first: string | undefined

  mkdirSync(profile, { recursive: true, mode: 0o700 })
  const child = spawn(binary, [
    '--headless=new', '--remote-debugging-pipe', '--user-data-dir=' + profile, '--no-first-run',
    '--no-default-browser-check', '--mute-audio', '--hide-scrollbars',
    // Sign-ins without an expiry last as long as the browser session; carry that over, not its pages.
    '--restore-last-session',
    // Emulated density sharpens the page but not its cast, which follows the browser's own.
    '--force-device-scale-factor=' + String(size.scale), 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
  const exited = new Promise<void>((resolve) => {
    child.once('error', () => { resolve() })
    child.once('close', () => { resolve() })
  })

  const emit = (event: string, data: unknown): void => {
    viewer?.enqueue(encoder.encode('event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n'))
  }
  const current = () => pages.at(-1)
  /** Commands are written in order and never awaited: a page showing a dialog answers none of them. */
  const tell = (method: string, params?: Json, session = current()?.session): void => {
    if (session !== undefined) send(method, params, session).catch(() => {})
  }
  /** Where the page is, and the entry Back leads to; the blank page the browser starts on is not one. */
  const history = async (session: string) => {
    const { currentIndex, entries } = await send('Page.getNavigationHistory', {}, session)
    const [before, now] = [entries[currentIndex - 1], entries[currentIndex]]
    return {
      url: String(now.url === 'about:blank' ? url : now.url), title: String(now.title),
      previous: before === undefined || before.url === 'about:blank' ? undefined : before.id as number,
    }
  }
  const report = async (): Promise<void> => {
    const page = current()
    if (page === undefined) return
    const { previous, ...place } = await history(page.session)
    if (page === current()) emit('state', { ...place, back: pages.length > 1 || previous !== undefined, dialog: page.dialog ?? null })
  }
  const refresh = (): void => { report().catch(() => {}) }
  /** Put the newest page on screen at the phone's size. Only restarting the cast is sure to yield a frame. */
  const show = (): void => {
    const page = current()
    if (page === undefined) return
    acks.clear()
    tell('Emulation.setDeviceMetricsOverride', {
      width: Math.round(size.width), height: Math.round(size.height), deviceScaleFactor: size.scale, mobile,
    })
    tell('Page.bringToFront')
    tell('Page.stopScreencast')
    if (viewer !== undefined) tell('Page.startScreencast', { format: 'jpeg', quality: 60 })
    refresh()
  }
  const attach = async (target: string): Promise<void> => {
    const { sessionId: session } = await send('Target.attachToTarget', { targetId: target, flatten: true })
    tell('Page.stopScreencast')
    pages.push({ target, session })
    tell('Page.enable')
    tell('Emulation.setUserAgentOverride', { userAgent })
    tell('Emulation.setTouchEmulationEnabled', { enabled: true })
    tell('Emulation.setFocusEmulationEnabled', { enabled: true })
    tell('Page.addScriptToEvaluateOnNewDocument', { source: SELECTS })
    tell('Runtime.evaluate', { expression: SELECTS })
    show()
    ready()
  }

  const send = connect(child, (method, params, session) => {
    const page = pages.find(page => page.session === session)
    if (method === 'Target.targetCreated' && params.targetInfo.type === 'page') {
      const { targetId, openerId } = params.targetInfo
      if (closing !== undefined) return
      if (targetId === first || openerId !== undefined) attach(targetId).catch(() => {})
      else send('Target.closeTarget', { targetId }).catch(() => {})
    } else if (['Target.targetInfoChanged', 'Page.navigatedWithinDocument', 'Page.domContentEventFired', 'Page.loadEventFired'].includes(method)) {
      refresh()
    } else if (method === 'Target.targetDestroyed') {
      const index = pages.findIndex(page => page.target === params.targetId)
      if (index === -1) return
      pages.splice(index, 1)
      if (pages.length === 0) void close()
      else if (index === pages.length) show()
    } else if (method === 'Target.targetCrashed' && pages.some(page => page.target === params.targetId)) {
      void close()
    } else if (method === 'Page.javascriptDialogOpening' && page !== undefined) {
      // shortcut: prompt() is answered with its default text; add a field to the dialog if a site needs one.
      page.dialog = { message: params.message, confirm: params.type !== 'alert' }
      prompt = params.defaultPrompt
      refresh()
    } else if (method === 'Page.javascriptDialogClosed' && page !== undefined) {
      delete page.dialog
      refresh()
    } else if (method === 'Page.screencastFrame' && page !== undefined && page === current()) {
      const ack = params.sessionId
      acks.set(++frame, () => { tell('Page.screencastFrameAck', { sessionId: ack }, page.session) })
      emit('frame', { id: frame, data: params.data })
    }
  })
  let prompt: string | undefined

  let closing: Promise<void> | undefined
  /** Ask first, so the sign-ins of this visit reach the profile. */
  const close = (): Promise<void> => closing ??= (async () => {
    clearTimeout(idle)
    emit('closed', null)
    viewer?.close()
    viewer = undefined
    // Leave a blank page behind, or the next start would load this one again.
    send('Target.createTarget', { url: 'about:blank' }).catch(() => {})
    for (const { target } of pages) send('Target.closeTarget', { targetId: target }).catch(() => {})
    send('Browser.close').catch(() => {})
    const kill = setTimeout(() => { child.kill('SIGKILL') }, EXIT_MS)
    await exited
    clearTimeout(kill)
  })()
  const wait = (): void => {
    clearTimeout(idle)
    idle = setTimeout(() => { void close() }, idleMs)
  }
  void exited.then(close)

  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      (async () => {
        userAgent = String((await send('Browser.getVersion')).userAgent).replace('Headless', '')
        first = (await send('Target.createTarget', { url: 'about:blank' })).targetId
        await send('Target.setDiscoverTargets', { discover: true })
        await shown
      })(),
      exited.then(() => { throw new Error('Browser exited') }),
      new Promise((_, reject) => { timer = setTimeout(() => { reject(new Error('Browser did not start')) }, START_MS) }),
    ])
  } catch (error) {
    await close()
    throw error
  } finally { clearTimeout(timer) }
  tell('Page.navigate', { url })
  wait()

  const act = (action: Action): void => {
    switch (action.type) {
      case 'touchStart': case 'touchMove':
        tell('Input.dispatchTouchEvent', { type: action.type, touchPoints: [{ x: action.x, y: action.y }] })
        break
      case 'wheel':
        tell('Input.dispatchMouseEvent', { type: 'mouseWheel', x: action.x, y: action.y, deltaX: action.deltaX, deltaY: action.deltaY })
        break
      // The browser scrolls and taps from raw touches but does not zoom from them.
      case 'zoom':
        tell('Input.synthesizePinchGesture', { x: action.x, y: action.y, scaleFactor: action.factor, relativeSpeed: 4000, gestureSourceType: 'touch' })
        break
      case 'touchEnd': case 'touchCancel': tell('Input.dispatchTouchEvent', { type: action.type, touchPoints: [] }); break
      case 'text': tell('Input.insertText', { text: action.text }); break
      case 'key':
        tell('Input.dispatchKeyEvent', { type: 'keyDown', ...KEYS[action.key] })
        tell('Input.dispatchKeyEvent', { type: 'keyUp', ...KEYS[action.key], text: undefined })
        break
      case 'dialog': tell('Page.handleJavaScriptDialog', { accept: action.accept, promptText: prompt }); break
      case 'reload': tell('Page.reload'); break
      case 'resize':
        size = { width: action.width, height: action.height, scale: action.scale }
        show()
        // The phone keyboard shortens the page; keep the field being typed in above it.
        tell('Runtime.evaluate', { expression: 'document.activeElement?.scrollIntoViewIfNeeded?.()' })
        break
      case 'back': {
        const page = current()
        if (page === undefined) return
        history(page.session).then(({ previous }) => {
          if (previous !== undefined) tell('Page.navigateToHistoryEntry', { entryId: previous }, page.session)
          else if (pages.length > 1) return send('Target.closeTarget', { targetId: page.target })
        }).catch(() => {})
      }
    }
  }

  return {
    id, exited, close, act,
    /** The phone has drawn this frame; only then does the browser send more than it has under way. */
    ack: (drawn: number): void => {
      acks.get(drawn)?.()
      acks.delete(drawn)
    },
    /** The Host drops a vanished phone by aborting the request; it never cancels the stream. */
    watch: (gone: AbortSignal): ReadableStream<Uint8Array> => {
      let mine: ReadableStreamDefaultController<Uint8Array>
      let heartbeat: ReturnType<typeof setInterval>
      const leave = (): void => {
        clearInterval(heartbeat)
        if (viewer !== mine) return
        viewer = undefined
        tell('Page.stopScreencast')
        wait()
      }
      return new ReadableStream({
        start: (controller) => {
          mine = controller
          viewer?.close()
          viewer = controller
          clearTimeout(idle)
          heartbeat = setInterval(() => {
            if (viewer === mine) mine.enqueue(encoder.encode(':\n\n'))
            else clearInterval(heartbeat)
          }, HEARTBEAT_MS)
          show()
          const drop = (): void => {
            if (viewer === mine) mine.close()
            leave()
          }
          if (gone.aborted) drop()
          else gone.addEventListener('abort', drop, { once: true })
        },
        cancel: leave,
      })
    },
  }
}

/** The phone's page on this computer; opening another link replaces it. */
export function remoteBrowser(profile: string, configured?: string, idleMs = IDLE_MS): {
  fetch: (request: Request) => Promise<Response>
  close: () => Promise<void>
} {
  let page: Awaited<ReturnType<typeof openPage>> | undefined
  let operation: Promise<unknown> = Promise.resolve()
  const serialize = <T>(run: () => Promise<T>): Promise<T> => {
    const result = operation.then(run)
    operation = result.catch(() => {})
    return result
  }
  const fetch = async (request: Request): Promise<Response> => {
    if (request.method === 'GET') {
      const id = new URL(request.url).searchParams.get('id')
      // An event, not a status: EventSource cannot tell the phone a refused stream from a lost network.
      return new Response(page !== undefined && page.id === id ? page.watch(request.signal) : 'event: closed\ndata: null\n\n', {
        headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store, no-transform', 'x-accel-buffering': 'no' },
      })
    }
    let body: unknown
    try { body = await request.json() } catch { return new Response('Invalid JSON', { status: 400 }) }
    if (!record(body)) return new Response('Invalid request', { status: 400 })
    if (typeof body.url === 'string') {
      const { url, mobile = true } = body
      if (!URL.canParse(url) || !['http:', 'https:'].includes(new URL(url).protocol)
        || !isSize(body) || typeof mobile !== 'boolean') {
        return new Response('Invalid request', { status: 400 })
      }
      const size: Size = { width: body.width, height: body.height, scale: body.scale }
      const binary = configured ?? installedBrowser()
      if (binary === undefined) return new Response('no-browser', { status: 409 })
      try {
        return Response.json({ id: await serialize(async () => {
          // The profile admits one browser at a time.
          await page?.close()
          const opened = await openPage(binary, profile, url, size, idleMs, mobile)
          page = opened
          void opened.exited.then(() => { if (page === opened) page = undefined })
          return opened.id
        }) })
      } catch { return new Response('start-failed', { status: 409 }) }
    }
    const { acks = [], actions = [] } = body
    if (!Array.isArray(acks) || !Array.isArray(actions) || actions.length > 500 || !actions.every(isAction)) {
      return new Response('Invalid request', { status: 400 })
    }
    if (page === undefined || page.id !== body.id) return new Response('closed', { status: 404 })
    if (body.close === true) { void page.close(); return new Response(null, { status: 204 }) }
    for (const drawn of acks) page.ack(drawn as number)
    for (const action of actions) page.act(action)
    return new Response(null, { status: 204 })
  }
  return {
    fetch,
    close: () => serialize(async () => { await page?.close() }),
  }
}
