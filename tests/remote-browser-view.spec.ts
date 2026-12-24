// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://203.0.113.10/session/s1"}
import { createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react-dom/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { RemoteBrowser, registerRemoteBrowser } from '../dist/client/RemoteBrowser.js'

vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Modal: ({ open, title, footer, children }: { open: boolean; title: string; footer: ReactNode; children: ReactNode }) =>
    open ? createElement('div', { role: 'dialog', 'aria-label': title }, children, footer) : null,
  Button: ({ variant: _, ...props }: { variant: string }) => createElement('button', props),
  Input: (props: object) => createElement('input', props),
  IconChevronLeftOutlineRegular: () => null, IconCloseOutlineRegular: () => null, IconRefreshOutlineRegular: () => null,
  IconPanelLeftOutlineRegular: () => null,
}))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

class Stream extends EventTarget {
  static last: Stream
  closed = false
  onerror: (() => void) | null = null
  constructor(readonly url: string) { super(); Stream.last = this }
  close(): void { this.closed = true }
  say(type: string, data: unknown): void { act(() => { this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) })) }) }
}

let root: Root
let reply: (body: any) => Response | Promise<Response>
let sent: any[]
const button = (label: string): HTMLButtonElement => [...document.querySelectorAll('button')]
  .find(item => item.textContent === label || item.getAttribute('aria-label') === label)!
const press = (label: string): Promise<void> => act(async () => { button(label).click() })
const view = (): Element | null => document.querySelector('[data-remote-browser]')
const actions = (): any[] => sent.flatMap(body => body.actions ?? [])

function link(href: string, init: MouseEventInit = {}): MouseEvent {
  const anchor = document.createElement('a')
  anchor.href = href
  anchor.target = '_blank'
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, ...init })
  // jsdom would report its missing navigation for clicks left to the browser.
  anchor.addEventListener('click', (click) => { host(); click.preventDefault() })
  document.body.append(anchor)
  act(() => { anchor.dispatchEvent(event) })
  return event
}
const host = vi.fn()

async function openPage(): Promise<Stream> {
  link('http://10.0.0.8/admin')
  await press('browser.computer')
  Stream.last.say('state', { url: 'http://10.0.0.8/admin', title: 'Admin', back: false, dialog: null })
  Stream.last.say('frame', { id: 7, data: 'AAAA' })
  await act(async () => { document.querySelector<HTMLImageElement>('[data-remote-browser] img')!.onload!(new Event('load')) })
  return Stream.last
}

beforeEach(() => {
  sent = []
  host.mockReset()
  reply = body => body.url === undefined ? new Response(null, { status: 204 }) : Response.json({ id: 'page-1' })
  vi.stubGlobal('EventSource', Stream)
  vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    const body = JSON.parse(init.body as string)
    sent.push(body)
    return reply(body)
  })
  vi.spyOn(window, 'open').mockReturnValue(null)
  HTMLElement.prototype.setPointerCapture = () => {}
  const mount = document.createElement('div')
  document.body.append(mount)
  root = createRoot(mount)
  act(() => { root.render(createElement(RemoteBrowser as never, { t: (key: string) => key })) })
})

afterEach(() => {
  act(() => { root.unmount() })
  document.body.replaceChildren()
  document.head.replaceChildren()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('asks where an outside link opens and leaves the phone its own browser', async () => {
  link('http://10.0.0.8/admin')
  expect(host).not.toHaveBeenCalled()
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('http://10.0.0.8/admin')
  await press('browser.phone')
  expect(window.open).toHaveBeenCalledWith('http://10.0.0.8/admin', '_blank', 'noopener,noreferrer')
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  expect(sent).toEqual([])
})

it('leaves links inside DSH, other schemes and modified clicks alone', () => {
  link('https://203.0.113.10/api/file')
  link('mailto:a@example.com')
  link('http://10.0.0.8/', { metaKey: true })
  expect(host).toHaveBeenCalledTimes(3)
  expect(document.querySelector('[role="dialog"]')).toBeNull()
})

it('shows the page, returns drawn frames and sends touches and text', async () => {
  await openPage()
  expect(sent[0]).toMatchObject({ url: 'http://10.0.0.8/admin' })
  expect(Stream.last.url).toBe('/api/remote-control/browser?id=page-1')
  expect(sent.flatMap(body => body.acks ?? [])).toEqual([7])

  const stage = document.querySelector('[data-remote-browser-stage]')!
  const point = (type: string, x: number, pointerId = 1): Promise<void> => act(async () => {
    stage.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: 5 }), { pointerId }))
  })
  await point('pointerdown', 10)
  await point('pointermove', 20)
  await point('pointerup', 20)
  expect(actions()).toEqual([{ type: 'touchStart', x: 10, y: 5 }, { type: 'touchMove', x: 20, y: 5 }, { type: 'touchEnd' }])

  // Two fingers preview the zoom on the picture and hand it to the page once, when the first lifts.
  sent = []
  await point('pointerdown', 100)
  await point('pointerdown', 200, 2)
  await point('pointermove', 300, 2)
  expect(document.querySelector<HTMLElement>('[data-remote-browser] img')!.style.transform).toBe('scale(2)')
  await point('pointerup', 300, 2)
  await point('pointermove', 120)
  await point('pointerup', 120)
  expect(actions()).toEqual([
    { type: 'touchStart', x: 100, y: 5 }, { type: 'touchCancel' }, { type: 'zoom', x: 150, y: 5, factor: 2 },
  ])
  sent = []

  const input = document.querySelector<HTMLInputElement>('[data-remote-browser] input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '中文')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await press('browser.insert')
  await press('browser.enter')
  expect(actions()).toEqual([{ type: 'text', text: '中文' }, { type: 'key', key: 'Enter' }])
  expect(input.value).toBe('')
})

it('does not repeat an action whose request failed', async () => {
  vi.useFakeTimers()
  try {
    await openPage()
    reply = () => { throw new TypeError('offline') }
    await press('browser.enter')
    expect(view()!.textContent).toContain('browser.unsent')
    reply = () => new Response(null, { status: 204 })
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000) })
    expect(actions()).toEqual([{ type: 'key', key: 'Enter' }])
    await press('browser.backspace')
    expect(view()!.textContent).not.toContain('browser.unsent')
  } finally { vi.useRealTimers() }
})

it('answers page dialogs, reconnects and closes the computer page', async () => {
  vi.useFakeTimers()
  try {
    const first = await openPage()
    first.say('state', { url: 'http://10.0.0.8/admin', title: 'Admin', back: false, dialog: { message: 'Sure?', confirm: true } })
    await press('browser.accept')
    expect(actions()).toEqual([{ type: 'dialog', accept: true }])
    act(() => { first.onerror!() })
    expect(view()!.textContent).toContain('browser.reconnecting')
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000) })
    expect(Stream.last).not.toBe(first)
    await press('close')
    expect(view()).toBeNull()
    expect(Stream.last.closed).toBe(true)
    expect(sent.at(-1)).toEqual({ id: 'page-1', close: true })
  } finally { vi.useRealTimers() }
})

it('explains a missing browser and reopens a closed page', async () => {
  reply = () => new Response('no-browser', { status: 409 })
  link('http://10.0.0.8/admin')
  await press('browser.computer')
  expect(view()!.textContent).toContain('browser.noBrowser')
  reply = () => Response.json({ id: 'page-2' })
  await press('browser.reopen')
  expect(Stream.last.url).toContain('page-2')
  Stream.last.say('closed', null)
  expect(view()!.textContent).toContain('browser.closed')
})

it('is mounted only on pages that came through the remote entry', () => {
  const inject = vi.fn()
  registerRemoteBrowser({ slots: { inject } } as never)
  expect(inject).not.toHaveBeenCalled()
  const marker = document.createElement('style')
  marker.setAttribute('data-dsh-remote-control', '')
  document.head.append(marker)
  registerRemoteBrowser({ slots: { inject } } as never)
  expect(inject).toHaveBeenCalledWith('shell.overlay', expect.any(Function))
  marker.remove()
  inject.mockClear()
  const computer = document.createElement('meta')
  computer.setAttribute('data-dsh-remote-computer', '')
  document.head.append(computer)
  registerRemoteBrowser({ slots: { inject } } as never)
  expect(inject).toHaveBeenCalledWith('shell.overlay', expect.any(Function))
})

it('uses desktop copy, opens with mobile: false and forwards wheel scrolling in computer control mode', async () => {
  const computer = document.createElement('meta')
  computer.setAttribute('data-dsh-remote-computer', '')
  document.head.append(computer)
  link('http://127.0.0.1:3000/app')
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('http://127.0.0.1:3000/app')
  expect(button('computer.browserRemote')).toBeDefined()
  expect(button('computer.browserLocal')).toBeDefined()
  expect(button('browser.phone')).toBeUndefined()
  await press('computer.browserLocal')
  expect(window.open).toHaveBeenCalledWith('http://127.0.0.1:3000/app', '_blank', 'noopener,noreferrer')
  expect(sent).toEqual([])

  link('http://127.0.0.1:3000/app')
  await press('computer.browserRemote')
  expect(sent[0]).toMatchObject({ url: 'http://127.0.0.1:3000/app', mobile: false })
  Stream.last.say('state', { url: 'http://127.0.0.1:3000/app', title: 'Local App', back: false, dialog: null })
  Stream.last.say('frame', { id: 1, data: 'AAAA' })
  await act(async () => { document.querySelector<HTMLImageElement>('[data-remote-browser] img')!.onload!(new Event('load')) })
  sent = []

  const stage = document.querySelector('[data-remote-browser-stage]')!
  await act(async () => {
    stage.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 40, clientY: 80, deltaX: 0, deltaY: 120 }))
  })
  expect(actions()).toEqual([{ type: 'wheel', x: 40, y: 80, deltaX: 0, deltaY: 120 }])
})
