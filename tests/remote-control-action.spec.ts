// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react-dom/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { RemoteControlAction } from '../dist/client/RemoteControlAction.js'

// Test the plugin's dialog behavior independently of the host's modal portal and React instance.
vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Modal: ({ open, onClose, title, description, footer, children }: {
    open: boolean; onClose: () => void; title: string; description: string; footer: ReactNode; children: ReactNode
  }) => open ? createElement('div', { role: 'dialog' }, title, description,
    createElement('button', { 'aria-label': 'close', onClick: onClose }), children, footer) : null,
  Button: ({ children, onClick, disabled, 'aria-label': label }: {
    children: ReactNode; onClick: () => void; disabled: boolean; 'aria-label': string
  }) => createElement('button', { onClick, disabled, 'aria-label': label }, children),
  Input: 'input',
  IconChevronLeftOutlineRegular: () => null,
  IconChevronRightOutlineRegular: () => createElement('svg', { 'data-next': true }),
  IconRefreshOutlineRegular: () => null,
  IconCheckOutlineRegular: () => null,
  IconCopyOutlineRegular: () => null,
  IconLinkOutlineRegular: () => null,
  StateDot: () => null,
}))

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
let root: Root
let mount: HTMLElement
const start = vi.fn()
const stop = vi.fn()
const status = vi.fn()
const invitation = (id: string, pairedUntil = Date.now() + 60_000) => ({
  url: `https://203.0.113.10/?pair=${id}`, expiresAt: Date.now() + 30_000, pairedUntil,
})

async function click(selector: string): Promise<void> {
  const button = document.querySelector<HTMLElement>(selector)
  if (button === null) throw new Error(`Missing button: ${selector}`)
  await act(async () => { button.click() })
}

beforeEach(() => {
  vi.useFakeTimers()
  start.mockReset().mockResolvedValue(invitation('first'))
  stop.mockReset().mockResolvedValue(undefined)
  status.mockReset().mockResolvedValue(false)
  mount = document.createElement('div')
  document.body.append(mount)
  root = createRoot(mount)
  act(() => {
    root.render(createElement(RemoteControlAction as never, {
      sessionId: 'session-1', t: (key: string, params?: { port: string }) => params ? key + ':' + params.port : key,
      useWorkspaces: (select: (value: unknown) => unknown) => select({ items: [
        { workspaceId: 'workspace-1', sessionIds: ['session-1'] },
      ] }), start, stop, status, wide: true,
    }))
  })
})

it('shows a phone entry and reads pairing status without starting the tunnel on hover', async () => {
  const entry = document.querySelector<HTMLButtonElement>('button[aria-label="title"]')!
  expect(entry.querySelector('svg[data-remote-control-phone]')).not.toBeNull()
  await act(async () => { entry.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })) })
  expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('titlewaiting')
  expect(start).not.toHaveBeenCalled()
  status.mockResolvedValue(true)
  await act(async () => { await vi.advanceTimersByTimeAsync(2_000) })
  expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('titleconnected')
  await click('button[aria-label="title"]')
  expect(document.querySelector('[role="tooltip"]')).toBeNull()
})

it('right-aligns the expanded sidebar phone entry and reserves room beside settings indicators', () => {
  const footer = document.createElement('div')
  footer.className = 'ui_sidebar__footArea__test'
  footer.innerHTML = '<div class="settings__triggerRow__test"><button>设置</button><button>连接状态</button></div>'
  document.body.append(footer)
  footer.prepend(mount)
  const entry = mount.querySelector<HTMLButtonElement>('.rc-pair-entry')!
  const row = footer.querySelector<HTMLElement>('[class*="_triggerRow"]')!
  try {
    expect(getComputedStyle(footer).position).toBe('relative')
    expect(getComputedStyle(entry).position).toBe('absolute')
    expect(getComputedStyle(entry).right).toBe('0px')
    expect(getComputedStyle(row).boxSizing).toBe('border-box')
    expect(getComputedStyle(row).paddingRight).toBe('82px')
    const computer = mount.querySelector<HTMLButtonElement>('button[aria-label="computer.title"]')!
    expect(getComputedStyle(computer).right).toBe('38px')
    expect(getComputedStyle(row.firstElementChild!).marginRight).not.toBe('44px')
    act(() => {
      root.render(createElement(RemoteControlAction as never, {
        t: (key: string) => key, start, stop, status, wide: false,
      }))
    })
    expect(getComputedStyle(entry).position).not.toBe('absolute')
    expect(getComputedStyle(row).paddingRight).not.toBe('82px')
  } finally { document.body.append(mount); footer.remove() }
})

it('opens pairing without a selected session or workspace', async () => {
  await act(async () => {
    root.render(createElement(RemoteControlAction as never, {
      t: (key: string) => key, start, stop, status, wide: false,
    }))
  })
  await click('button[aria-label="title"]')
  expect(start).toHaveBeenCalledWith()
  expect(document.querySelector('[role="dialog"] img')).not.toBeNull()
})

it('supports keyboard preview, reports unavailable status, and stops polling on blur', async () => {
  status.mockRejectedValue(new Error('offline'))
  const entry = document.querySelector<HTMLButtonElement>('button[aria-label="title"]')!
  await act(async () => { entry.focus() })
  const hint = document.querySelector('[role="tooltip"]')!
  expect(hint.textContent).toBe('titlestatusUnavailable')
  expect(entry.getAttribute('aria-describedby')).toBe(hint.id)
  await act(async () => { entry.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
  expect(document.querySelector('[role="tooltip"]')).toBeNull()
  await act(async () => { entry.blur(); await vi.advanceTimersByTimeAsync(4_000) })
  expect(status).toHaveBeenCalledOnce()
  expect(start).not.toHaveBeenCalled()
})

it('hides the pairing control on the paired phone', async () => {
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  try {
    await act(async () => {
      root.render(createElement(RemoteControlAction as never, {
        t: (key: string) => key, start, stop, status, wide: true,
      }))
    })
    expect(document.querySelector('button[aria-label="title"]')).toBeNull()
    expect(document.querySelector('button[aria-label="computer.title"]')).toBeNull()
    expect(status).not.toHaveBeenCalled()
    expect(start).not.toHaveBeenCalled()
  } finally { proxy.remove() }
})

afterEach(() => {
  act(() => { root.unmount() })
  mount.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('shows a usable QR code on each open while a phone remains paired', async () => {
  await click('button[aria-label="title"]')
  expect(document.querySelector('[role="dialog"] img')?.getAttribute('src')).toMatch(/^data:image\/svg\+xml,/u)
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('pairedUntil')
  await click('button[aria-label="close"]')
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  await click('button[aria-label="title"]')
  expect(start).toHaveBeenCalledTimes(2)
  expect(document.querySelector<HTMLInputElement>('input')?.value).toContain('?pair=first')
  expect(document.querySelector('[role="dialog"] img')).not.toBeNull()
  expect(stop).not.toHaveBeenCalled()
})

it('shows unlimited access as paired without formatting an expiry date', async () => {
  start.mockResolvedValue(invitation('unlimited', -1))
  await click('button[aria-label="title"]')
  const dialog = document.querySelector('[role="dialog"]')
  expect(dialog?.textContent).toContain('pairedForever')
  expect(dialog?.textContent).toContain('pairedAnother')
  expect(dialog?.textContent).not.toContain('1970-')
  expect(dialog?.querySelector('img')).not.toBeNull()
  await click('button[aria-label="close"]')
  await click('button[aria-label="title"]')
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('pairedForever')
  await click('[role="dialog"] > button:last-child')
  expect(stop).toHaveBeenCalledOnce()
  expect(document.querySelector('[role="dialog"]')).toBeNull()
})

it('manually refreshes the QR while preserving phone access and blocking duplicate requests', async () => {
  start.mockResolvedValue(invitation('first', -1))
  await click('button[aria-label="title"]')
  const original = document.querySelector('img')?.getAttribute('src')
  let finish: ((value: ReturnType<typeof invitation>) => void) | undefined
  start.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  await click('button[aria-label="refresh"]')
  expect(start).toHaveBeenLastCalledWith(undefined, true)
  expect(document.querySelector<HTMLButtonElement>('button[aria-label="refresh"]')?.disabled).toBe(true)
  expect(document.querySelector<HTMLButtonElement>('[role="dialog"] > button:last-child')?.disabled).toBe(true)
  await act(async () => { await vi.advanceTimersByTimeAsync(4_000) })
  expect(start).toHaveBeenCalledTimes(2)
  start.mockResolvedValue(invitation('manual', -1))
  await act(async () => { finish?.(invitation('manual', -1)) })
  expect(document.querySelector<HTMLInputElement>('input')?.value).toContain('?pair=manual')
  expect(document.querySelector('img')?.getAttribute('src')).not.toBe(original)
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('pairedForever')
  await act(async () => { await vi.advanceTimersByTimeAsync(2_000) })
  expect(start).toHaveBeenLastCalledWith()
  await click('button[aria-label="close"]')
  await click('button[aria-label="title"]')
  expect(start).toHaveBeenLastCalledWith()
  expect(stop).not.toHaveBeenCalled()
})

it('keeps the existing QR on manual refresh failure and allows another refresh', async () => {
  await click('button[aria-label="title"]')
  const original = document.querySelector('img')?.getAttribute('src')
  start.mockRejectedValueOnce(new Error('refresh failed'))
  await click('button[aria-label="refresh"]')
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('refresh failed')
  expect(document.querySelector('img')?.getAttribute('src')).toBe(original)
  expect(document.querySelector<HTMLButtonElement>('button[aria-label="refresh"]')?.disabled).toBe(false)
  start.mockResolvedValue(invitation('retried'))
  await click('button[aria-label="refresh"]')
  expect(start).toHaveBeenLastCalledWith(undefined, true)
  expect(document.querySelector('[role="alert"]')).toBeNull()
  expect(document.querySelector<HTMLInputElement>('input')?.value).toContain('?pair=retried')
  expect(stop).not.toHaveBeenCalled()
})

it('refreshes spent or expired invitations without hiding the QR code after pairing', async () => {
  start.mockResolvedValueOnce(invitation('first', 0)).mockResolvedValue(invitation('next'))
  await click('button[aria-label="title"]')
  expect(document.querySelector('[role="dialog"]')?.textContent).not.toContain('pairedUntil')
  await act(async () => { await vi.advanceTimersByTimeAsync(2_000) })
  expect(document.querySelector<HTMLInputElement>('input')?.value).toContain('?pair=next')
  expect(document.querySelector('[role="dialog"] img')).not.toBeNull()
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('pairedUntil')
  start.mockResolvedValue(invitation('renewed'))
  await act(async () => { await vi.advanceTimersByTimeAsync(32_000) })
  expect(document.querySelector<HTMLInputElement>('input')?.value).toContain('?pair=renewed')
  expect(stop).not.toHaveBeenCalled()
  let finishStop: (() => void) | undefined
  stop.mockReturnValue(new Promise<void>(resolve => { finishStop = resolve }))
  await click('[role="dialog"] > button:last-child')
  const calls = start.mock.calls.length
  await act(async () => { await vi.advanceTimersByTimeAsync(4_000) })
  expect(start).toHaveBeenCalledTimes(calls)
  await act(async () => { finishStop?.() })
  expect(document.querySelector('[role="dialog"]')).toBeNull()
  await act(async () => { await vi.advanceTimersByTimeAsync(4_000) })
  expect(start).toHaveBeenCalledTimes(calls)
})

it('summarizes SSH forwarding failures, keeps diagnostics collapsed and restores pairing on retry', async () => {
  const log = 'SSH tunnel exited (255) — debug1: ' + 'a'.repeat(1500)
    + ' Error: remote port forwarding failed for listen port 18080'
  start.mockRejectedValueOnce(new Error(log))
  await click('button[aria-label="title"]')
  const dialog = document.querySelector('[role="dialog"]')!
  expect(dialog.textContent).not.toContain('description')
  expect(dialog.querySelector('[role="alert"]')?.textContent).toBe('forwardFailed:18080')
  const details = dialog.querySelector('details')!
  expect(details.open).toBe(false)
  await click('summary')
  expect(details.open).toBe(true)
  expect(details.querySelector('pre')?.textContent).toBe(log)
  await click('[role="dialog"] > button:last-child')
  expect(start).toHaveBeenCalledTimes(2)
  expect(dialog.querySelector('details')).toBeNull()
  expect(dialog.querySelector('img')).not.toBeNull()
})

it('keeps unrecognized long errors out of the summary without discarding them', async () => {
  const log = 'x'.repeat(2000)
  start.mockRejectedValueOnce(new Error(log))
  await click('button[aria-label="title"]')
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('startFailedHint')
  expect(document.querySelector('details:not([open]) pre')?.textContent).toBe(log)
})

it('offers retry without an empty disclosure if the server sends no reason', async () => {
  start.mockRejectedValueOnce(new Error(''))
  await click('button[aria-label="title"]')
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('noErrorReason')
  expect(document.querySelector('details')).toBeNull()
})

it('stops showing the startup spinner and offers retry when the tunnel times out', async () => {
  start.mockImplementation(() => new Promise((_resolve, reject) => {
    setTimeout(() => { reject(new Error('SSH tunnel startup timeout')) }, 60_000)
  }))
  await click('button[aria-label="title"]')
  expect(document.querySelector('[role="status"]')?.textContent).toContain('loading')
  await act(async () => { await vi.advanceTimersByTimeAsync(59_999) })
  expect(start).toHaveBeenCalledOnce()
  await act(async () => { await vi.advanceTimersByTimeAsync(1) })
  expect(document.querySelector('[role="status"]')).toBeNull()
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('SSH tunnel startup timeout')
  expect(document.querySelector('[role="dialog"] > button:last-child')?.textContent).toBe('retry')
})

const remote = { origin: 'https://203.0.113.10:8443', name: '书房工作站' }
const local = { origin: 'https://203.0.113.10', name: '本地电脑' }
const desktopUrl = remote.origin + '/?desktop=' + 'a'.repeat(43)
const list = { ...local, computers: [remote] }

it('opens a paired desktop in DSH, accepts readiness only from that frame, and returns locally', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json(list))
    .mockResolvedValueOnce(Response.json({ url: desktopUrl }))
  vi.stubGlobal('fetch', fetcher)
  const draft = document.createElement('textarea')
  draft.value = '本机未发送的草稿'
  mount.before(draft)
  try {
    await click('[aria-label="computer.title"]')
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain(remote.name)
    expect(document.querySelector('.rc-computer-pick [data-next]')).not.toBeNull()
    expect(start).not.toHaveBeenCalled()
    await click('[aria-label="computer.open 书房工作站"]')
    const frame = document.querySelector('iframe')!
    expect(frame.src).toBe(desktopUrl)
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer')
    expect(frame.getAttribute('sandbox')).not.toContain('allow-top-navigation')
    const ready = (origin: string, source: Window) => act(() => {
      window.dispatchEvent(new MessageEvent('message', { data: 'dsh-computer-ready', source, origin }))
    })
    ready(local.origin, frame.contentWindow!)
    ready(remote.origin, window)
    expect(document.body.textContent).toContain('computer.opening')
    expect(frame.hidden).toBe(true)
    ready(remote.origin, frame.contentWindow!)
    expect(frame.hidden).toBe(false)
    expect(document.body.textContent).not.toContain('computer.opening')
    await click('[aria-label="computer.back"]')
    expect(document.querySelector('iframe')).toBeNull()
    expect(draft.isConnected && draft.value).toBe('本机未发送的草稿')
  } finally { draft.remove() }
})

it('keeps a way back and retries inside DSH if a desktop is offline', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(list))
    .mockResolvedValueOnce(new Response('unreachable', { status: 409 }))
    .mockResolvedValueOnce(Response.json({ url: desktopUrl })))
  await click('[aria-label="computer.title"]')
  await click('[aria-label="computer.open 书房工作站"]')
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('computer.offline')
  expect(document.querySelector('[aria-label="computer.back"]')).not.toBeNull()
  await click('[aria-label="retry"]')
  expect(document.querySelector('iframe')?.src).toBe(desktopUrl)
  await click('[aria-label="computer.back"]')
})

it('offers a retry and a way back if the remote DSH never becomes ready', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(list))
    .mockResolvedValueOnce(Response.json({ url: desktopUrl })))
  await click('[aria-label="computer.title"]')
  await click('[aria-label="computer.open 书房工作站"]')
  await act(async () => { await vi.advanceTimersByTimeAsync(20_000) })
  expect(document.querySelector('iframe')).toBeNull()
  expect(document.querySelector('[aria-label="retry"]')).not.toBeNull()
  await click('[aria-label="computer.back"]')
  expect(document.querySelector('[role="dialog"]')).toBeNull()
})

it('asks before revoking a computer and leaves the phone control alone', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json(list))
    .mockResolvedValueOnce(Response.json({ ...local, computers: [], notified: true }))
  vi.stubGlobal('fetch', fetcher)
  await click('[aria-label="computer.title"]')
  const remove = document.querySelector<HTMLButtonElement>('[aria-label="computer.remove 书房工作站"]')!
  expect(getComputedStyle(remove).whiteSpace).toBe('nowrap')
  expect(getComputedStyle(remove).flexShrink).toBe('0')
  await click('[aria-label="computer.remove 书房工作站"]')
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('computer.confirm')
  expect(fetcher).toHaveBeenCalledOnce()
  await click('[aria-label="computer.remove"]')
  expect(JSON.parse(fetcher.mock.calls[1]![1].body)).toEqual({ action: 'unpairComputer', origin: remote.origin })
  expect(document.body.textContent).not.toContain(remote.name)
  expect(stop).not.toHaveBeenCalled()
})

it('pastes only a computer invitation and shows the newly paired computer', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ ...local, computers: [] }))
    .mockResolvedValueOnce(Response.json(list))
  vi.stubGlobal('fetch', fetcher)
  await click('[aria-label="computer.title"]')
  const field = document.querySelector<HTMLInputElement>('input[aria-label="computer.link"]')!
  const url = remote.origin + '/#computer=' + 'a'.repeat(43)
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, url)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await click('[aria-label="computer.pair"]')
  expect(JSON.parse(fetcher.mock.calls[1]![1].body)).toEqual({ action: 'pairComputer', url })
  expect(document.querySelector('[aria-label="computer.open 书房工作站"]')).not.toBeNull()
  expect(document.body.textContent).not.toContain(url)
})

it('restores a pending invitation when reopening the dialog and can cancel it', async () => {
  const url = local.origin + '/#computer=' + 'a'.repeat(43)
  const waiting = { ...local, computers: [], url, expiresAt: Date.now() + 30_000 }
  const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ ...local, computers: [] }))
    .mockResolvedValueOnce(Response.json(waiting)).mockResolvedValueOnce(Response.json(waiting))
    .mockResolvedValueOnce(Response.json({ ...local, computers: [] }))
  vi.stubGlobal('fetch', fetcher)
  await click('[aria-label="computer.title"]')
  await click('[role="dialog"] > button:last-child')
  expect(document.querySelector<HTMLInputElement>('input[readonly]')?.value).toBe(url)
  await click('[aria-label="close"]')
  await click('[aria-label="computer.title"]')
  expect(document.querySelector<HTMLInputElement>('input[readonly]')?.value).toBe(url)
  await click('[role="dialog"] > button:last-child')
  expect(document.querySelector('input[readonly]')).toBeNull()
  expect(fetcher.mock.calls.map(([, init]) => JSON.parse(init.body).action))
    .toEqual(['computers', 'inviteComputer', 'computers', 'cancelComputer'])
  expect(start).not.toHaveBeenCalled()
})

it('offers to regenerate an expired local invitation even with other computers paired', async () => {
  const waiting = { ...list, url: local.origin + '/#computer=' + 'a'.repeat(43), expiresAt: Date.now() + 1000 }
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(waiting))
    .mockResolvedValueOnce(Response.json(list)))
  await click('[aria-label="computer.title"]')
  await act(async () => { await vi.advanceTimersByTimeAsync(2_000) })
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('computer.inviteExpired')
  expect(document.querySelector('[role="dialog"] > button:last-child')?.textContent).toBe('computer.invite')
})

it('reports the local SSH port and allows a new invitation after a tunnel failure', async () => {
  const data = { ...local, computers: [] }
  const message = 'SSH tunnel exited (255) — remote port forwarding failed for listen port 18081'
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json(data))
    .mockResolvedValueOnce(new Response(message, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ ...data, url: local.origin + '/#computer=' + 'a'.repeat(43), expiresAt: Date.now() + 60_000 })))
  await click('[aria-label="computer.title"]')
  await click('[role="dialog"] > button:last-child')
  expect(document.querySelector('[role="alert"]')?.textContent).toBe('forwardFailed:18081')
  expect(document.querySelector('details')?.textContent).toContain(message)
  await click('[role="dialog"] > button:last-child')
  expect(document.querySelector('input[readonly]')).not.toBeNull()
  expect(document.querySelector('[role="alert"]')).toBeNull()
})

it('does not expose local management or a nested switcher in a remote desktop', async () => {
  const marker = document.createElement('meta')
  marker.setAttribute('data-dsh-remote-computer', '')
  document.head.append(marker)
  try {
    act(() => { root.render(createElement(RemoteControlAction as never, { t: (key: string) => key, wide: true })) })
    expect(mount.querySelector('button')).toBeNull()
  } finally { marker.remove() }
})

it('grants clipboard-write to the remote iframe and ignores Escape once ready', async () => {
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(Response.json(list))
    .mockResolvedValueOnce(Response.json({ url: desktopUrl }))
    .mockResolvedValueOnce(Response.json(list))
    .mockResolvedValueOnce(Response.json({ url: desktopUrl })))
  await click('[aria-label="computer.title"]')
  await click('[aria-label="computer.open 书房工作站"]')
  const initial = document.querySelector('iframe')!
  expect(initial.getAttribute('allow')).toContain('clipboard-write')
  await click('[aria-label="close"]')
  expect(document.querySelector('iframe')).toBeNull()
  await click('[aria-label="computer.title"]')
  await click('[aria-label="computer.open 书房工作站"]')
  const frame = document.querySelector('iframe')!
  act(() => {
    window.dispatchEvent(new MessageEvent('message', {
      data: 'dsh-computer-ready', source: frame.contentWindow!, origin: remote.origin,
    }))
  })
  expect(frame.hidden).toBe(false)
  await click('[aria-label="close"]')
  expect(document.querySelector('iframe')).toBe(frame)
  await click('[aria-label="computer.back"]')
  expect(document.querySelector('iframe')).toBeNull()
})

it('shows specific messages for limit, expired and saveFailed pairing errors', async () => {
  const url = remote.origin + '/#computer=' + 'a'.repeat(43)
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(Response.json({ ...local, computers: [] }))
    .mockResolvedValueOnce(new Response('limit', { status: 409 }))
    .mockResolvedValueOnce(new Response('unauthorized', { status: 409 }))
    .mockResolvedValueOnce(new Response('saveFailed', { status: 409 })))
  await click('[aria-label="computer.title"]')
  const field = document.querySelector<HTMLInputElement>('input[aria-label="computer.link"]')!
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, url)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  for (const expected of ['computer.limit', 'computer.expired', 'computer.saveFailed']) {
    await click('[aria-label="computer.pair"]')
    expect(document.querySelector('[role="alert"]')?.textContent).toBe(expected)
  }
})

it('lets the user cancel adding a computer and keeps the list hidden while inviting', async () => {
  const url = local.origin + '/#computer=' + 'a'.repeat(43)
  const waiting = { ...list, url, expiresAt: Date.now() + 30_000 }
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(Response.json(list))
    .mockResolvedValueOnce(Response.json(waiting))
    .mockResolvedValueOnce(Response.json(list)))
  await click('[aria-label="computer.title"]')
  expect(document.querySelector('[aria-label="computer.open 书房工作站"]')).not.toBeNull()
  await click('[role="dialog"] > button:last-child')
  expect(document.querySelector('[aria-label="computer.open 书房工作站"]')).toBeNull()
  const cancel = [...document.querySelectorAll('button')].find(button => button.textContent === 'computer.cancel')
  expect(cancel).toBeDefined()
  await act(async () => { cancel!.click() })
  expect(document.querySelector('[aria-label="computer.open 书房工作站"]')).not.toBeNull()
  await click('[role="dialog"] > button:last-child')
  await click('[role="dialog"] > button:last-child')
  expect(document.querySelector<HTMLInputElement>('input[readonly]')?.value).toBe(url)
  expect(document.querySelector('[aria-label="computer.open 书房工作站"]')).toBeNull()
  await click('[role="dialog"] > button:last-child')
  expect(document.querySelector('[aria-label="computer.open 书房工作站"]')).not.toBeNull()
})
