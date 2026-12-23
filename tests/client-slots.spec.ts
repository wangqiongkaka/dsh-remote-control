// @vitest-environment jsdom
import { Context, Service } from '@deepseek-ai/cordis'
import { createElement, useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { act } from 'react-dom/test-utils'
import { SlotCore } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { MenuOpenState } from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import { expect, it, vi } from 'vitest'
import { apply } from '../dist/client/index.js'
import { phoneDocument } from '../dist/phone-document.js'

// The linked packages' root JS entries now only activate the host plugins.
vi.mock('@deepseek-ai/dsh-client-ui-slots', () => import('@deepseek-ai/dsh-client-ui-slots/src/client/index.ts'))
vi.mock('@deepseek-ai/dsh-client-ui-primitives', () => ({
  Button: 'button',
  StateDot: ({ state }: { state: string }) => createElement('span', { 'data-state': state }),
  Modal: ({ open, onClose, title, closeLabel, children, footer }: {
    open: boolean; onClose(): void; title: string; closeLabel: string; children: ReactNode; footer: ReactNode
  }) => {
    useEffect(() => {
      if (!open) return
      const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
      document.addEventListener('keydown', escape)
      return () => document.removeEventListener('keydown', escape)
    }, [open, onClose])
    return open ? createPortal(createElement('div', { role: 'presentation' },
      createElement('div', { 'aria-hidden': true, onClick: onClose }),
      createElement('div', { role: 'dialog', 'aria-modal': true, 'aria-label': title },
        createElement('button', { 'aria-label': closeLabel, onClick: onClose }), children, footer)), document.body) : null
  },
}))

// jsdom ships neither of these; the apply-time phone effect and the slot entries ask for both.
Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
})

/** Frame slot ledger with this plugin's seats plus the frame-wide overlay list. */
function slots(): SlotCore {
  const core = new SlotCore()
  core.register({
    name: 'root',
    children: {
      'conversation.header.leading': { kind: 'single', scope: 'root' },
      'conversation.input.dock': { kind: 'list', scope: 'session' },
      'conversation.session.header.utilities': { kind: 'list', scope: 'session' },
      'sidebar.workspaces.session.menu.item': { kind: 'list', scope: 'root', inject: { hooks: {
        menuOpenState: (_standard: unknown, state: MenuOpenState) => () => state,
        shortcuts: { getSnapshot: () => [], subscribe: () => () => {} },
      } } },
      'sidebar.footer.action': { kind: 'list', scope: 'root' },
      'shell.overlay': { kind: 'list', scope: 'root' },
      'sidebar.workspaces.directoryFlow': { kind: 'single', scope: 'root' },
      'conversation.hero.workspace.directoryFlow': { kind: 'single', scope: 'root' },
      'settings.general.item': { kind: 'list', scope: 'root' },
      'settings.section': { kind: 'list', scope: 'root' },
      'main': { kind: 'keyed', scope: 'root' },
    },
  }, (() => null) as never)
  return core
}

function context(core: SlotCore, disposers: (() => void)[] = []): Context {
  let activePanelId: MainPanelId | null = null
  const listeners = new Set<() => void>()
  return {
    inject: () => {},
    on: () => () => {},
    effect: (register: () => () => void) => { disposers.push(register()) },
    locale: { register: () => () => {} },
    slots: {
      register: core.register.bind(core),
      inject: (_name: string, register: () => () => void) => {
        const dispose = register()
        disposers.push(dispose)
        return dispose
      },
      entries: core.entries.bind(core),
      subscribe: core.subscribe.bind(core),
    },
    layout: {
      toggleSidebar: () => {},
      panelInfo: {
        getSnapshot: () => ({ activePanelId }),
        subscribe: (listener: () => void) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
      },
      selectPanel: (id: MainPanelId | null) => {
        activePanelId = id
        for (const listener of listeners) listener()
      },
    },
  } as unknown as Context
}

it('activates the mobile sidebar control in the single leading slot', () => {
  const core = slots()
  const disposers: (() => void)[] = []
  try {
    expect(() => { apply(context(core, disposers)) }).not.toThrow()
    expect(core.entries('conversation.header.leading')).toHaveLength(1)
  } finally {
    for (const dispose of disposers) dispose()
  }
})

it.each(['success', 'failure', 'empty-failure', 'handler-error', 'admission-error', 'overlap', 'dispose'])('keeps a clear modal until settlement and acknowledges %s', async (outcome) => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  const core = slots()
  const disposers: (() => void)[] = []
  const ctx = context(core, disposers)
  let finish!: (value: unknown) => void
  let fail!: (error: Error) => void
  const native = vi.fn((_session: { sessionId: string }, _line: string, _attachments: unknown[]) =>
    new Promise<unknown>((resolve, reject) => { finish = resolve; fail = reject }))
  const runner = { execute: native }
  let executed!: (sessionId: string, name: string, result: { kind: string; text?: string }) => void
  const off = vi.fn()
  Object.assign(ctx, {
    on: (name: string, listener: typeof executed) => {
      expect(name).toBe('command/executed')
      executed = listener
      return off
    },
    inject: (names: string[], callback: (scope: Context) => void) => { if (names.includes('commandUi')) callback(ctx) },
    get: (name: string) => name === 'commandUi' ? runner : undefined,
  })
  const mount = document.createElement('div')
  document.body.append(mount)
  const root = createRoot(mount)
  try {
    apply(ctx)
    const entry = core.entries('shell.overlay').find(item => item.options.id === 'remote-control.clear')
    expect(entry).toBeDefined()
    expect(core.entries('conversation.input.dock').some(item => item.options.id === 'remote-control.clear')).toBe(false)
    const injected = (entry!.inject as () => object)()
    const render = (sessionId: string): void => {
      act(() => root.render(createElement(entry!.component as never, { ...injected, sessionId, t: (key: string) => key })))
    }
    render('s1')
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    let pending!: Promise<unknown>
    act(() => { pending = runner.execute({ sessionId: 's1' }, ' /clear ', []) })
    const dialog = () => document.querySelector('[role="dialog"][aria-label="clear.title"]')
    expect(dialog()).not.toBeNull()
    expect(dialog()?.querySelector('[role="status"]')?.textContent).toBe('clear.loading')
    expect(dialog()?.querySelector('[data-state="ongoing"]')).not.toBeNull()
    const close = () => dialog()!.querySelector<HTMLButtonElement>('button[aria-label="close"]')!
    act(() => close().click())
    expect(dialog()).not.toBeNull()
    act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(dialog()).not.toBeNull()
    const mask = dialog()!.parentElement!.querySelector<HTMLElement>('[aria-hidden="true"]')!
    act(() => mask.click())
    expect(dialog()).not.toBeNull()
    render('s2')
    expect(dialog()?.querySelector('[role="status"]')?.textContent).toBe('clear.loading')
    expect(native).toHaveBeenCalledWith({ sessionId: 's1' }, ' /clear ', [])
    const settled = pending.then(value => ({ value }), error => ({ error }))
    if (outcome === 'overlap') {
      const firstFinish = finish
      act(() => { pending = runner.execute({ sessionId: 's1' }, '/clear', []) })
      await act(async () => {
        executed('s1', 'clear', { kind: 'error', text: '请先结束当前请求' })
        firstFinish({ kind: 'success' })
        await settled
      })
      expect(dialog()?.querySelector('[role="status"]')?.textContent).toBe('clear.loading')
      act(() => close().click())
      expect(dialog()).not.toBeNull()
    } else {
      act(() => {
        executed('other-session', 'clear', { kind: 'error', text: '无关失败' })
        executed('s1', 'compact', { kind: 'error', text: '无关失败' })
      })
    }
    if (outcome === 'dispose') {
      act(() => { for (const dispose of disposers.splice(0)) dispose() })
      expect(dialog()).toBeNull()
      expect(runner.execute).toBe(native)
      expect(off).toHaveBeenCalledOnce()
    }
    const result = outcome === 'admission-error' ? { kind: 'error', text: '未能执行清理' } : { kind: 'success' }
    await act(async () => {
      if (outcome === 'failure' || outcome === 'empty-failure') fail(new Error(outcome === 'failure' ? '清理失败' : ''))
      else {
        if (outcome === 'handler-error') executed('s1', 'clear', { kind: 'error', text: '请先结束当前请求' })
        else executed('s1', 'clear', result)
        finish(result)
      }
      if (outcome === 'overlap') await pending
      else await settled
    })
    expect(document.querySelector('[data-state="ongoing"]')).toBeNull()
    if (outcome === 'dispose') expect(dialog()).toBeNull()
    else {
      expect(dialog()).not.toBeNull()
      if (outcome === 'success') expect(dialog()?.querySelector('[role="status"]')?.textContent).toBe('clear.success')
      else {
        expect(dialog()?.querySelector('[role="alert"]')?.textContent).toContain('clear.error')
        const message = outcome === 'handler-error' || outcome === 'overlap' ? '请先结束当前请求' : outcome === 'admission-error' ? '未能执行清理' : outcome === 'empty-failure' ? '' : '清理失败'
        expect(dialog()?.textContent).toContain(message)
      }
      act(() => close().click())
      expect(dialog()).toBeNull()
    }
    if (outcome === 'failure' || outcome === 'empty-failure') expect(await settled).toEqual({ error: new Error(outcome === 'failure' ? '清理失败' : '') })
    else expect(await settled).toEqual({ value: result })
    if (outcome !== 'dispose') {
      act(() => { pending = runner.execute({ sessionId: 's1' }, '/clear', []) })
      expect(dialog()?.querySelector('[role="status"]')?.textContent).toBe('clear.loading')
      await act(async () => { executed('s1', 'clear', { kind: 'success' }); finish({ kind: 'success' }); await pending })
      expect(dialog()?.querySelector('[role="status"]')?.textContent).toBe('clear.success')
      act(() => dialog()!.querySelector<HTMLButtonElement>('button:not([aria-label])')!.click())
      expect(dialog()).toBeNull()
    }
    // Other commands keep their original result without displaying a clear modal.
    act(() => { pending = runner.execute({ sessionId: 's1' }, '/compact', []) })
    expect(dialog()).toBeNull()
    await act(async () => { finish({ kind: 'success' }); await pending })
    for (const dispose of disposers.splice(0)) dispose()
    expect(runner.execute).toBe(native)
  } finally {
    act(() => root.unmount())
    for (const dispose of disposers) dispose()
    mount.remove()
    proxy.remove()
  }
})

it('preserves the command caller context and receives actual Cordis command outcomes', async () => {
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  const ctx = new Context()
  const core = slots()
  const fake = context(core)
  for (const name of ['slots', 'locale', 'layout'] as const) ctx.provide(name, fake[name])
  class Remote extends Service {
    constructor(scope: Context) { super(scope, 'remote') }
  }
  class Commands extends Service {
    static inject = ['remote', 'remote.commands']
    constructor(scope: Context) { super(scope, 'commandUi') }
    async execute(session: { sessionId: string }, line: string) {
      const result = await this.ctx.remote.commands.execute(session.sessionId as never, line, [])
      if (line === '/clear') {
        const events = this.ctx as unknown as {
          emit(event: 'command/executed', sessionId: string, name: string, result: { kind: 'error'; text: string }): void
        }
        events.emit('command/executed', session.sessionId, 'clear', { kind: 'error', text: '真实清理失败' })
      }
      return result
    }
  }
  const execute = vi.fn(async () => ({ kind: 'success' }))
  try {
    await ctx.plugin(scope => { scope.provide('remote.commands', { execute }) }).await()
    await ctx.plugin(Remote).await()
    await ctx.plugin(Commands).await()
    await ctx.plugin({ inject: ['slots', 'locale', 'layout'], apply }).await()
    expect(Object.hasOwn(ctx.get('commandUi'), 'execute')).toBe(true)
    const entry = core.entries('shell.overlay').find(item => item.options.id === 'remote-control.clear')!
    const { progress } = (entry.inject as () => { progress: { getSnapshot(): unknown } })()
    await ctx.inject(['commandUi', 'remote', 'remote.commands'], async (scope) => {
      const commands = scope.get('commandUi') as unknown as Commands
      await expect(commands.execute({ sessionId: 's1' }, '/clear')).resolves.toEqual({ kind: 'success' })
      expect(progress.getSnapshot()).toEqual({ kind: 'error', error: '真实清理失败' })
      await expect(commands.execute({ sessionId: 's1' }, '/compact')).resolves.toEqual({ kind: 'success' })
    }).await()
    expect(execute.mock.calls).toEqual([['s1', '/clear', []], ['s1', '/compact', []]])
  } finally {
    await ctx.fiber.dispose()
    proxy.remove()
  }
})

it.each([false, true])('uses remote directory flows only on proxy pages (%s)', (proxyPage) => {
  const core = slots()
  const disposers: (() => void)[] = []
  const native = () => null
  const names = ['sidebar.workspaces.directoryFlow', 'conversation.hero.workspace.directoryFlow'] as const
  for (const name of names) core.register({ name }, native)
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  if (proxyPage) document.head.append(proxy)
  try {
    apply(context(core, disposers))
    for (const name of names) {
      expect(core.entries(name)[0]?.component === native).toBe(!proxyPage)
      if (proxyPage) {
        expect(core.entries(name)[0]?.options).toMatchObject({ priority: -10 })
        expect(core.entries(name)[0]?.locale).toBe('remote-control')
      }
    }
    for (const dispose of disposers.splice(0)) dispose()
    for (const name of names) expect(core.entries(name)[0]?.component).toBe(native)
  } finally {
    for (const dispose of disposers) dispose()
    proxy.remove()
  }
})

it('wires the file-source picker and renamed copy without a separate command', () => {
  const core = slots()
  const disposers: (() => void)[] = []
  const ctx = context(core, disposers)
  const register = vi.fn(() => () => {})
  const dictionaries = vi.fn(() => () => {})
  const services: Record<string, unknown> = {
    commandUi: { register }, sessions: {},
    conversation: { input: { pickFiles: () => {}, canPickFiles: () => true } },
    sidebarRight: { openResource: () => {} },
  }
  Object.assign(ctx, {
    inject: (_names: string[], run: (scope: Context) => void) => { run(ctx) },
    get: (name: string) => services[name],
  })
  Object.assign(ctx.locale, { bind: () => (key: string) => key, register: dictionaries })
  try {
    apply(ctx)
    expect(register).not.toHaveBeenCalled()
    expect(dictionaries).toHaveBeenCalledWith('remote-control', expect.objectContaining({
      zh: expect.objectContaining({
        'files.title': '远端文件', 'files.local': '手机文件',
        'files.sourceDescription': '上传手机文件，或引用远端路径。',
      }),
      en: expect.objectContaining({ 'files.title': 'Remote files' }),
    }))
    expect(core.entries('shell.overlay').map(entry => entry.options.id)).toContain('remote-control.files')
  } finally { for (const dispose of disposers) dispose() }
})

it('places the pairing entry at the sidebar foot instead of the session header', () => {
  const core = slots()
  const disposers: (() => void)[] = []
  try {
    apply(context(core, disposers))
    expect(core.entries('sidebar.footer.action').map(entry => entry.options.id)).toContain('remote-control')
    expect(core.entries('conversation.session.header.utilities').map(entry => entry.options.id)).not.toContain('remote-control')
  } finally {
    for (const dispose of disposers) dispose()
  }
})

it('uses the refresh command only for an explicit manual QR refresh', async () => {
  const core = slots()
  const disposers: (() => void)[] = []
  const fetcher = vi.fn(async (_url: string, _options?: RequestInit) =>
    Response.json({ url: 'https://host/?pair=test', expiresAt: 1, pairedUntil: -1 }))
  vi.stubGlobal('fetch', fetcher)
  try {
    apply(context(core, disposers))
    const entry = core.entries('sidebar.footer.action').find(item => item.options.id === 'remote-control')!
    const inject = entry.inject as () => { start: (workspaceId?: string, refresh?: boolean) => Promise<unknown> }
    await inject().start(undefined, true)
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({ action: 'refresh' })
    await inject().start()
    expect(JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body))).toEqual({ action: 'start' })
  } finally {
    for (const dispose of disposers) dispose()
    vi.unstubAllGlobals()
  }
})

it('leaves frontend access to the browser without a plugin preview entry', () => {
  const core = slots()
  const disposers: (() => void)[] = []
  try {
    apply(context(core, disposers))
    expect(core.entries('conversation.session.header.utilities').map(entry => entry.options.id))
      .not.toContain('remote-control.preview')
  } finally {
    for (const dispose of disposers) dispose()
  }
})

it('adds the drawer dismissal layer to the frame-wide overlay list', () => {
  const core = slots()
  const disposers: (() => void)[] = []
  try {
    apply(context(core, disposers))
    expect(core.entries('shell.overlay').map(entry => entry.options.id))
      .toEqual(expect.arrayContaining(['remote-control.dismiss']))
    // The Agent card moved to harness-provider.
    expect(core.entries('shell.overlay').map(entry => entry.options.id)).not.toContain('remote-control.agents')
  } finally {
    for (const dispose of disposers) dispose()
  }
})

it('patches the drawer only on a narrow frame that came through the proxy', () => {
  const proxied = document.createElement('style')
  proxied.setAttribute('data-dsh-remote-control', '')
  const sheet = () => document.head.querySelector('style[data-dsh-remote-control-drawer-selection]')
  /** Apply the plugin as one frame shape would see it; the result disposes that whole activation. */
  const activate = (narrow: boolean, installProxyStyle: boolean): (() => void) => {
    if (installProxyStyle) document.head.append(proxied)
    else proxied.remove()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: narrow, addEventListener: () => {}, removeEventListener: () => {} }),
    })
    const disposers: (() => void)[] = []
    apply(context(slots(), disposers))
    return () => { for (const dispose of disposers) dispose() }
  }
  try {
    // A proxied phone frames gets the drawer sheet, and disposing the activation takes it away.
    const phone = activate(true, true)
    try {
      expect(sheet()).not.toBeNull()
      expect(sheet()?.textContent).toContain('.hp-delegate[data-hp-mode]{display:grid;')
      expect(sheet()?.textContent).toContain('[data-composer-card] ~ [class*="_dock"]{order:-1;')
    } finally { phone() }
    expect(sheet()).toBeNull()

    // A local narrow window never came through the proxy, so the shell keeps its own styling.
    const local = activate(true, false)
    expect(sheet()).toBeNull()
    local()

    // Neither does a wide frame that did come through the proxy.
    const wide = activate(false, true)
    expect(sheet()).toBeNull()
    wide()
  } finally {
    proxied.remove()
    sheet()?.remove()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    })
  }
})

it('opens the left and right sidebars with one-finger swipes across the phone conversation', () => {
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  frame.innerHTML = '<div class="ui_layout__sidebarCol__h1"></div>'
    + '<main class="ui_layout__centerCol__h1"><button data-sidebar-right-expand>右侧栏</button>'
    + '<div data-conversation-scroll>消息</div><textarea></textarea></main>'
    + '<div data-rightbar-col></div>'
  frame.setAttribute('data-sidebar-collapsed', '')
  frame.setAttribute('data-rightbar-collapsed', '')
  document.body.append(frame)
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
  })
  const content = frame.querySelector('[data-conversation-scroll]')!
  const input = frame.querySelector('textarea')!
  let leftOpens = 0
  let rightOpens = 0
  frame.querySelector('button')!.addEventListener('click', () => {
    rightOpens++
    frame.removeAttribute('data-rightbar-collapsed')
  })
  const disposers: (() => void)[] = []
  const ctx = context(slots(), disposers)
  ctx.layout.toggleSidebar = () => {
    leftOpens++
    frame.removeAttribute('data-sidebar-collapsed')
  }
  const touch = (target: Element, type: string, x: number, y: number, count = 1): void => {
    const event = new Event(type, { bubbles: true })
    const points = Array.from({ length: count }, (_, identifier) => ({ identifier, clientX: x, clientY: y }))
    Object.defineProperties(event, {
      touches: { value: type === 'touchend' ? [] : points },
      changedTouches: { value: points },
    })
    target.dispatchEvent(event)
  }
  const swipe = (target: Element, x1: number, y1: number, x2: number, y2: number, count = 1): void => {
    touch(target, 'touchstart', x1, y1, count)
    touch(target, 'touchend', x2, y2, count)
  }
  try {
    apply(ctx)
    swipe(content, 20, 100, 140, 110)
    expect(leftOpens).toBe(1)
    swipe(content, 20, 100, 140, 110)
    expect(leftOpens).toBe(1)
    swipe(content, 300, 100, 180, 110)
    expect(rightOpens).toBe(1)
    swipe(content, 300, 100, 180, 110)
    expect(rightOpens).toBe(1)

    frame.setAttribute('data-sidebar-collapsed', '')
    frame.setAttribute('data-rightbar-collapsed', '')
    swipe(content, 20, 100, 65, 105)
    swipe(content, 20, 100, 140, 190)
    swipe(content, 20, 100, 140, 110, 2)
    swipe(input, 20, 100, 140, 110)
    const horizontal = document.createElement('div')
    horizontal.style.overflowX = 'auto'
    Object.defineProperties(horizontal, {
      scrollWidth: { value: 300 },
      clientWidth: { value: 100 },
    })
    content.append(horizontal)
    swipe(horizontal, 20, 100, 140, 110)
    touch(content, 'touchstart', 20, 100)
    touch(content, 'touchcancel', 140, 110)
    touch(content, 'touchend', 140, 110)
    expect(leftOpens).toBe(1)
    expect(rightOpens).toBe(1)

    swipe(content, 300, 100, 245, 105)
    expect(rightOpens).toBe(2)
    frame.setAttribute('data-rightbar-collapsed', '')
    swipe(content, 20, 100, 75, 105)
    expect(leftOpens).toBe(2)

    for (const dispose of disposers.splice(0)) dispose()
    swipe(content, 20, 100, 140, 110)
    expect(leftOpens).toBe(2)
  } finally {
    for (const dispose of disposers) dispose()
    proxy.remove()
    frame.remove()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    })
  }
})

it.each(['left', 'center'])('ignores WeChat exit coordinates when leaving %s', (area) => {
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  frame.toggleAttribute('data-sidebar-collapsed', area === 'center')
  frame.setAttribute('data-rightbar-collapsed', '')
  frame.innerHTML = '<div class="ui_layout__sidebarCol__h1"><div data-left>左栏</div></div>'
    + '<main class="ui_layout__centerCol__h1"><div data-conversation-scroll>会话</div>'
    + '<button data-sidebar-right-expand>右栏</button></main>'
  document.body.append(frame)
  Object.defineProperty(window, 'matchMedia', { configurable: true,
    value: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }) })
  const target = frame.querySelector(area === 'left' ? '[data-left]' : '[data-conversation-scroll]')!
  const disposers: (() => void)[] = []
  const ctx = context(slots(), disposers)
  ctx.layout.toggleSidebar = () => { frame.toggleAttribute('data-sidebar-collapsed') }
  const expand = vi.fn()
  frame.querySelector('button')!.addEventListener('click', expand)
  const touch = (type: string, x: number, y: number): void => {
    const event = new Event(type, { bubbles: true })
    const point = { identifier: 0, clientX: x, clientY: y }
    Object.defineProperties(event, { touches: { value: type === 'touchend' ? [] : [point] },
      changedTouches: { value: [point] } })
    target.dispatchEvent(event)
  }
  try {
    apply(ctx)
    // Actual phone trace: swiping right to exit moves the WebView, flipping its local coordinates.
    // The drawer may follow the finger until then, but the page is left as it was.
    const points = area === 'left' ? [[12, 394], [29.33, 404.67], [35, 407.33], [-286.33, 462.33]]
      : [[13, 267.67], [27, 273.33], [47.33, 278.67], [54.67, 280.67], [-281.67, 313]]
    touch('touchstart', points[0]![0]!, points[0]![1]!)
    for (const [x, y] of points.slice(1)) touch('touchmove', x!, y!)
    touch('touchend', points.at(-1)![0]!, points.at(-1)![1]!)
    expect(frame.hasAttribute('data-sidebar-collapsed')).toBe(area === 'center')
    expect(expand).not.toHaveBeenCalled()
    // A fresh, normal left swipe still closes the drawer or opens the right panel.
    touch('touchstart', 300, 300)
    touch('touchmove', 240, 300)
    touch('touchend', 180, 300)
    if (area === 'left') expect(frame.hasAttribute('data-sidebar-collapsed')).toBe(true)
    else expect(expand).toHaveBeenCalledTimes(1)
  } finally {
    for (const dispose of disposers) dispose()
    proxy.remove()
    frame.remove()
    Object.defineProperty(window, 'matchMedia', { configurable: true,
      value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }) })
  }
})

it.each([[20, 140], [300, 180]])('keeps text selection drags out of sidebar swipes (%i → %i)', (from, to) => {
  vi.useFakeTimers()
  const innerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth')!
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  frame.setAttribute('data-sidebar-collapsed', '')
  frame.setAttribute('data-rightbar-collapsed', '')
  frame.innerHTML = '<div class="ui_layout__sidebarCol__h1"></div>'
    + '<main class="ui_layout__centerCol__h1"><button data-sidebar-right-expand>右侧栏</button>'
    + '<div data-conversation-scroll>复制这段会话内容</div></main>'
  document.body.append(frame)
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
  })
  const content = frame.querySelector('[data-conversation-scroll]')!
  const selection = window.getSelection()!
  const select = (): void => {
    const range = document.createRange()
    range.selectNodeContents(content)
    selection.removeAllRanges()
    selection.addRange(range)
  }
  const touch = (type: string, x: number, prevented = false): Event => {
    const event = new Event(type, { bubbles: true, cancelable: true })
    const point = { identifier: 0, clientX: x, clientY: 100 }
    Object.defineProperties(event, {
      touches: { value: type === 'touchend' ? [] : [point] },
      changedTouches: { value: [point] },
    })
    content.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(prevented)
    return event
  }
  const toggle = vi.fn()
  frame.querySelector('button')!.addEventListener('click', toggle)
  const disposers: (() => void)[] = []
  const ctx = context(slots(), disposers)
  ctx.layout.toggleSidebar = toggle
  try {
    apply(ctx)
    // Drag an existing selection, even if the browser clears it before the finger lifts.
    select()
    touch('touchstart', from!)
    selection.removeAllRanges()
    touch('touchend', to!)
    expect(toggle).not.toHaveBeenCalled()

    // A new selection may become visible only at the end of the touch.
    touch('touchstart', from!)
    select()
    touch('touchend', to!)
    expect(toggle).not.toHaveBeenCalled()
    expect(selection.toString()).toBe('复制这段会话内容')
    selection.removeAllRanges()

    // Copy clears the range, but that same touch still belongs to text selection.
    touch('touchstart', from!)
    select()
    document.dispatchEvent(new Event('selectionchange'))
    selection.removeAllRanges()
    touch('touchend', to!)
    expect(toggle).not.toHaveBeenCalled()

    touch('touchstart', from!)
    content.dispatchEvent(new Event('contextmenu', { bubbles: true }))
    touch('touchend', to!)
    expect(toggle).not.toHaveBeenCalled()

    // Native long-press selection may not announce its range until after touchend.
    touch('touchstart', from!)
    vi.advanceTimersByTime(600)
    touch('touchmove', to!)
    touch('touchend', to!)
    expect(toggle).not.toHaveBeenCalled()

    // A collapsed caret and a slow swipe that starts moving promptly still allow navigation; the
    // drawer then follows the finger, and 120px is a third of this viewport.
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 360 })
    select()
    selection.collapseToStart()
    touch('touchstart', from!)
    touch('touchmove', from! + Math.sign(to! - from!) * 20, true)
    vi.advanceTimersByTime(600)
    touch('touchend', to!)
    expect(toggle).toHaveBeenCalledTimes(1)
  } finally {
    for (const dispose of disposers) dispose()
    selection.removeAllRanges()
    proxy.remove()
    frame.remove()
    vi.useRealTimers()
    Object.defineProperty(window, 'innerWidth', innerWidth)
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    })
  }
})

it.each([false, true])('closes an open phone sidebar with a reverse swipe inside that sidebar (native dialog: %s)', (native) => {
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  frame.innerHTML = '<div class="ui_layout__sidebarCol__h1"><div ' + (native ? 'role="dialog" data-shortcut-modal="sidebar"' : '')
    + '><div data-left-content>左栏</div><div role="dialog" data-nested-dialog>弹窗</div><input data-left-input></div></div>'
    + '<main class="ui_layout__centerCol__h1"><div data-conversation-scroll>消息</div>'
    + '<button data-sidebar-right-expand>右栏</button></main>'
    + '<div data-rightbar-col><div data-sidebar-right-panel="fullscreen" data-sidebar-right-open>'
    + '<div data-right-content>右栏内容</div><button data-sidebar-right-toggle>收起</button></div></div>'
  frame.setAttribute('data-sidebar-collapsed', '')
  frame.setAttribute('data-rightbar-collapsed', '')
  document.body.append(frame)
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
  })
  const disposers: (() => void)[] = []
  const ctx = context(slots(), disposers)
  ctx.layout.toggleSidebar = () => {
    frame.toggleAttribute('data-sidebar-collapsed')
  }
  frame.querySelector('[data-sidebar-right-expand]')!.addEventListener('click', () => {
    frame.removeAttribute('data-rightbar-collapsed')
  })
  frame.querySelector('[data-sidebar-right-toggle]')!.addEventListener('click', () => {
    frame.setAttribute('data-rightbar-collapsed', '')
  })
  const swipe = (target: Element, x1: number, x2: number): void => {
    for (const [type, x] of [['touchstart', x1], ['touchend', x2]] as const) {
      const event = new Event(type, { bubbles: true })
      const point = { identifier: 0, clientX: x, clientY: 100 }
      Object.defineProperties(event, {
        touches: { value: type === 'touchend' ? [] : [point] },
        changedTouches: { value: [point] },
      })
      target.dispatchEvent(event)
    }
  }
  try {
    apply(ctx)
    swipe(frame.querySelector('[data-conversation-scroll]')!, 20, 140)
    expect(frame.hasAttribute('data-sidebar-collapsed')).toBe(false)
    swipe(frame.querySelector('[data-nested-dialog]')!, 140, 85)
    expect(frame.hasAttribute('data-sidebar-collapsed')).toBe(false)
    swipe(frame.querySelector('[data-left-input]')!, 140, 85)
    expect(frame.hasAttribute('data-sidebar-collapsed')).toBe(false)
    swipe(frame.querySelector('[data-left-content]')!, 140, 85)
    expect(frame.hasAttribute('data-sidebar-collapsed')).toBe(true)

    swipe(frame.querySelector('[data-conversation-scroll]')!, 300, 180)
    expect(frame.hasAttribute('data-rightbar-collapsed')).toBe(false)
    swipe(frame.querySelector('[data-right-content]')!, 180, 235)
    expect(frame.hasAttribute('data-rightbar-collapsed')).toBe(true)
  } finally {
    for (const dispose of disposers) dispose()
    proxy.remove()
    frame.remove()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    })
  }
})

it('moves the phone drawer and right panel with the finger and settles them on release', () => {
  vi.useFakeTimers()
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  frame.innerHTML = '<div class="ui_layout__sidebarCol__h1"><div data-left-content>左栏</div></div>'
    + '<main class="ui_layout__centerCol__h1"><div data-conversation-scroll>消息</div>'
    + '<button data-sidebar-right-expand>右栏</button></main>'
    + '<div data-rightbar-col><div data-sidebar-right-panel="fullscreen">'
    + '<div data-dockkit-host="dock"><div data-right-content>右栏内容</div></div>'
    + '<button data-sidebar-right-toggle>收起</button></div></div>'
  frame.setAttribute('data-sidebar-collapsed', '')
  frame.setAttribute('data-rightbar-collapsed', '')
  document.body.append(frame)
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({ matches: !query.includes('prefers-reduced-motion'), addEventListener: () => {}, removeEventListener: () => {} }),
  })
  const drawer = frame.querySelector<HTMLElement>('[class*="_sidebarCol"]')!
  const panel = frame.querySelector<HTMLElement>('[data-sidebar-right-panel]')!
  const dock = frame.querySelector<HTMLElement>('[data-dockkit-host]')!
  drawer.getBoundingClientRect = () => ({ width: 300 }) as DOMRect
  panel.getBoundingClientRect = () => ({ width: 400 }) as DOMRect
  const disposers: (() => void)[] = []
  const ctx = context(slots(), disposers)
  ctx.layout.toggleSidebar = () => { frame.toggleAttribute('data-sidebar-collapsed') }
  frame.querySelector('[data-sidebar-right-expand]')!.addEventListener('click', () => {
    panel.setAttribute('data-sidebar-right-open', '')
  })
  frame.querySelector('[data-sidebar-right-toggle]')!.addEventListener('click', () => {
    panel.removeAttribute('data-sidebar-right-open')
  })
  const content = frame.querySelector('[data-conversation-scroll]')!
  const touch = (target: Element, type: string, x: number): Event => {
    const event = new Event(type, { bubbles: true, cancelable: true })
    const point = { identifier: 0, clientX: x, clientY: 100 }
    Object.defineProperties(event, {
      touches: { value: type === 'touchend' || type === 'touchcancel' ? [] : [point] },
      changedTouches: { value: [point] },
    })
    target.dispatchEvent(event)
    return event
  }
  const open = (): boolean => !frame.hasAttribute('data-sidebar-collapsed')
  try {
    apply(ctx)
    // Opening: the drawer is expanded at once and parked under the finger.
    touch(content, 'touchstart', 20)
    expect(touch(content, 'touchmove', 40).defaultPrevented).toBe(true)
    expect(open()).toBe(true)
    expect(drawer.style.transform).toBe('translate3d(-280px, 0, 0)')
    expect(drawer.style.transition).toBe('none')
    touch(content, 'touchmove', 80)
    vi.advanceTimersByTime(16)
    expect(drawer.style.transform).toBe('translate3d(-240px, 0, 0)')
    // A slow release short of a third springs back closed.
    vi.advanceTimersByTime(500)
    touch(content, 'touchend', 80)
    expect(open()).toBe(false)
    expect(drawer.style.transform).toBe('translate3d(-300px, 0, 0)')
    expect(drawer.style.transition).toContain('transform')
    vi.advanceTimersByTime(300)
    expect(drawer.style.transform).toBe('')
    expect(drawer.style.transition).toBe('')

    // A slow drag past a third stays open.
    touch(content, 'touchstart', 20)
    touch(content, 'touchmove', 40)
    touch(content, 'touchmove', 140)
    vi.advanceTimersByTime(500)
    touch(content, 'touchend', 140)
    expect(open()).toBe(true)
    expect(drawer.style.transform).toBe('translate3d(0px, 0, 0)')
    vi.advanceTimersByTime(300)
    expect(drawer.style.transform).toBe('')

    // A short fling closes it.
    const left = frame.querySelector('[data-left-content]')!
    touch(left, 'touchstart', 250)
    touch(left, 'touchmove', 230)
    expect(drawer.style.transform).toBe('translate3d(-20px, 0, 0)')
    vi.advanceTimersByTime(16)
    touch(left, 'touchmove', 190)
    vi.advanceTimersByTime(16)
    touch(left, 'touchend', 190)
    expect(open()).toBe(false)
    expect(drawer.style.transform).toBe('translate3d(-300px, 0, 0)')
    vi.advanceTimersByTime(300)
    expect(drawer.style.transform).toBe('')

    // The right panel follows from its off-screen edge, and dragging back cancels it.
    touch(content, 'touchstart', 300)
    touch(content, 'touchmove', 280)
    expect(panel.hasAttribute('data-sidebar-right-open')).toBe(true)
    expect(dock.style.transform).toBe('translate3d(380px, 0, 0)')
    touch(content, 'touchmove', 100)
    vi.advanceTimersByTime(16)
    expect(dock.style.transform).toBe('translate3d(200px, 0, 0)')
    vi.advanceTimersByTime(16)
    touch(content, 'touchmove', 250)
    vi.advanceTimersByTime(16)
    touch(content, 'touchend', 250)
    expect(panel.hasAttribute('data-sidebar-right-open')).toBe(false)
    expect(dock.style.transform).toBe('translate3d(400px, 0, 0)')
    vi.advanceTimersByTime(300)
    expect(dock.style.transform).toBe('')

    // An interrupted drag leaves the page where it started.
    touch(content, 'touchstart', 20)
    touch(content, 'touchmove', 120)
    expect(open()).toBe(true)
    touch(content, 'touchcancel', 120)
    expect(open()).toBe(false)
    vi.advanceTimersByTime(300)
    expect(drawer.style.transform).toBe('')
    touch(content, 'touchstart', 20)
    touch(content, 'touchmove', 120)
    for (const dispose of disposers.splice(0)) dispose()
    expect(open()).toBe(false)
    expect(drawer.style.transform).toBe('')
  } finally {
    for (const dispose of disposers) dispose()
    proxy.remove()
    frame.remove()
    vi.useRealTimers()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    })
  }
})

it('taps the iOS App haptic when a drawer drag crosses its release point or is flung', () => {
  vi.useFakeTimers()
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  frame.innerHTML = '<div class="ui_layout__sidebarCol__h1"><div data-left-content>左栏</div></div>'
    + '<main class="ui_layout__centerCol__h1"><div data-conversation-scroll>消息</div></main>'
  frame.setAttribute('data-sidebar-collapsed', '')
  frame.setAttribute('data-rightbar-collapsed', '')
  document.body.append(frame)
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({ matches: !query.includes('prefers-reduced-motion'), addEventListener: () => {}, removeEventListener: () => {} }),
  })
  frame.querySelector<HTMLElement>('[class*="_sidebarCol"]')!.getBoundingClientRect = () => ({ width: 300 }) as DOMRect
  const haptic = vi.fn()
  Object.defineProperty(window, 'webkit', { configurable: true, value: { messageHandlers: { haptic: { postMessage: haptic } } } })
  const disposers: (() => void)[] = []
  const ctx = context(slots(), disposers)
  ctx.layout.toggleSidebar = () => { frame.toggleAttribute('data-sidebar-collapsed') }
  const content = frame.querySelector('[data-conversation-scroll]')!
  const left = frame.querySelector('[data-left-content]')!
  const touch = (target: Element, type: string, x: number): void => {
    const event = new Event(type, { bubbles: true, cancelable: true })
    const point = { identifier: 0, clientX: x, clientY: 100 }
    Object.defineProperties(event, {
      touches: { value: type === 'touchend' ? [] : [point] },
      changedTouches: { value: [point] },
    })
    target.dispatchEvent(event)
  }
  try {
    apply(ctx)
    // Short of a third: no tap, and the drawer springs back.
    touch(content, 'touchstart', 20)
    touch(content, 'touchmove', 40)
    touch(content, 'touchmove', 100)
    vi.advanceTimersByTime(500)
    touch(content, 'touchend', 100)
    expect(haptic).not.toHaveBeenCalled()
    vi.advanceTimersByTime(300)
    // Crossing the release point taps, crossing back taps again, and so does crossing once more.
    touch(content, 'touchstart', 20)
    touch(content, 'touchmove', 40)
    touch(content, 'touchmove', 130)
    expect(haptic).toHaveBeenCalledTimes(1)
    touch(content, 'touchmove', 160)
    expect(haptic).toHaveBeenCalledTimes(1)
    touch(content, 'touchmove', 90)
    expect(haptic).toHaveBeenCalledTimes(2)
    touch(content, 'touchmove', 200)
    vi.advanceTimersByTime(500)
    touch(content, 'touchend', 200)
    expect(haptic).toHaveBeenCalledTimes(3)
    expect(frame.hasAttribute('data-sidebar-collapsed')).toBe(false)
    vi.advanceTimersByTime(300)
    // A short fling that commits taps once on release.
    touch(left, 'touchstart', 250)
    touch(left, 'touchmove', 230)
    vi.advanceTimersByTime(16)
    touch(left, 'touchmove', 190)
    vi.advanceTimersByTime(16)
    touch(left, 'touchend', 190)
    expect(frame.hasAttribute('data-sidebar-collapsed')).toBe(true)
    expect(haptic).toHaveBeenCalledTimes(4)
  } finally {
    for (const dispose of disposers) dispose()
    delete (window as { webkit?: unknown }).webkit
    proxy.remove()
    frame.remove()
    vi.useRealTimers()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    })
  }
})

// Session identity and right-panel tabs are restored by the host; this plugin remembers only
// which area and global main panel were visible, without pulling a returning user off that page.
it.each([
  ['left', null], ['center', null], ['right', null],
  ['center', 'plugins'], ['center', 'schedules'], ['center', 'custom-tasks'],
] as const)('restores the phone page after leaving %s / %s', async (area, panelId) => {
  const key = 'dsh-remote-control.last-page.v1'
  localStorage.removeItem(key)
  document.documentElement.removeAttribute('data-remote-control-landed')
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  frame.setAttribute('data-sidebar-collapsed', '')
  frame.innerHTML = '<div class="ui_layout__sidebarCol__h1"></div>'
    + '<main class="ui_layout__centerCol__h1"><div data-conversation-session="A"></div>'
    + '<button data-sidebar-right-expand>打开右侧栏</button></main>'
    + '<div data-rightbar-col><div data-sidebar-right-panel="fullscreen" data-sidebar-right-open>'
    + '<button data-sidebar-right-toggle>收起</button></div></div>'
  document.body.append(frame)
  const panel = frame.querySelector('[data-sidebar-right-panel]')!
  panel.querySelector('button')!.addEventListener('click', () => { panel.removeAttribute('data-sidebar-right-open') })
  frame.querySelector('[data-sidebar-right-expand]')!.addEventListener('click', () => {
    panel.setAttribute('data-sidebar-right-open', '')
    frame.setAttribute('data-sidebar-collapsed', '')
  })
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
  })
  let visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  let now = 1_000_000
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
  const tick = (): Promise<void> => new Promise(resolve => { setTimeout(resolve, 0) })
  const disposers: (() => void)[] = []
  const core = slots()
  let offMain = panelId === null ? undefined
    : core.register({ name: 'main', key: panelId }, (() => null) as never)
  const ctx = context(core, disposers)
  let toggles = 0
  ctx.layout.toggleSidebar = () => {
    toggles++
    setTimeout(() => { frame.toggleAttribute('data-sidebar-collapsed') }, 0)
  }
  const drawerOpen = (): boolean => !frame.hasAttribute('data-sidebar-collapsed')
  const rightOpen = (): boolean => panel.hasAttribute('data-sidebar-right-open')
  const touch = (): void => {
    const event = new Event('touchstart', { bubbles: true })
    const point = { identifier: 0, clientX: 100, clientY: 100 }
    Object.defineProperties(event, { touches: { value: [point] }, changedTouches: { value: [point] } })
    document.body.dispatchEvent(event)
  }
  const expectPage = (): void => {
    expect(drawerOpen()).toBe(area === 'left')
    expect(rightOpen()).toBe(area === 'right')
    expect(ctx.layout.panelInfo.getSnapshot().activePanelId).toBe(panelId)
    expect(frame.querySelector('[data-conversation-session]')?.getAttribute('data-conversation-session')).toBe('A')
  }
  try {
    apply(ctx)
    await tick()
    await tick()
    expect(drawerOpen()).toBe(true) // No saved page: preserve the first visit's drawer landing.
    expect(rightOpen()).toBe(false)
    touch()
    ctx.layout.selectPanel(panelId as MainPanelId | null)
    frame.toggleAttribute('data-sidebar-collapsed', area !== 'left')
    panel.toggleAttribute('data-sidebar-right-open', area === 'right')
    await tick()
    expect(JSON.parse(localStorage.getItem(key) ?? 'null')).toEqual({ area, panelId })

    // WeChat's floating WebView can reset the live layout while the page is hidden.
    const before = toggles
    visibility = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
    frame.setAttribute('data-sidebar-collapsed', '')
    panel.removeAttribute('data-sidebar-right-open')
    ctx.layout.selectPanel(null)
    await tick()
    expect(JSON.parse(localStorage.getItem(key) ?? 'null')).toEqual({ area, panelId })
    now += 60_000
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    await tick()
    await tick()
    expectPage()
    if (area !== 'left') expect(toggles).toBe(before)

    // Back/forward caching can send pagehide/pageshow without a visibility change.
    touch()
    window.dispatchEvent(new Event('pagehide'))
    frame.setAttribute('data-sidebar-collapsed', '')
    panel.removeAttribute('data-sidebar-right-open')
    ctx.layout.selectPanel(null)
    await tick()
    expect(JSON.parse(localStorage.getItem(key) ?? 'null')).toEqual({ area, panelId })
    window.dispatchEvent(new Event('pageshow'))
    await tick()
    await tick()
    expectPage()

    // A full document reload starts with the host's default layout and a restored Session A.
    for (const dispose of disposers.splice(0)) dispose()
    offMain?.()
    document.documentElement.removeAttribute('data-remote-control-landed')
    ctx.layout.selectPanel(null)
    frame.setAttribute('data-sidebar-collapsed', '')
    panel.toggleAttribute('data-sidebar-right-open', area !== 'right')
    apply(ctx)
    await tick()
    await tick()
    if (panelId !== null) {
      expect(ctx.layout.panelInfo.getSnapshot().activePanelId).toBeNull()
      expect(JSON.parse(localStorage.getItem(key) ?? 'null')).toEqual({ area, panelId })
      offMain = core.register({ name: 'main', key: panelId }, (() => null) as never)
      await tick()
      await tick()
    }
    expectPage()

    // Late native right-panel restoration must not replace the saved area.
    panel.toggleAttribute('data-sidebar-right-open', area !== 'right')
    frame.setAttribute('data-sidebar-collapsed', '')
    await tick()
    await tick()
    expectPage()

    // A user's first interaction stops startup restoration; HMR must not apply it again.
    touch()
    ctx.layout.selectPanel(null)
    frame.setAttribute('data-sidebar-collapsed', '')
    panel.removeAttribute('data-sidebar-right-open')
    await tick()
    for (const dispose of disposers.splice(0)) dispose()
    apply(ctx)
    await tick()
    await tick()
    expect(drawerOpen()).toBe(false)
    expect(rightOpen()).toBe(false)
  } finally {
    for (const dispose of disposers) dispose()
    offMain?.()
    localStorage.removeItem(key)
    proxy.remove()
    frame.remove()
    Reflect.deleteProperty(document, 'visibilityState')
    document.documentElement.removeAttribute('data-remote-control-landed')
    clock.mockRestore()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    })
  }
})

it.each(['invalid JSON', 'invalid area', 'missing panel', 'blocked storage'])('handles %s during phone page restoration', (value) => {
  vi.useFakeTimers()
  const key = 'dsh-remote-control.last-page.v1'
  localStorage.setItem(key, value === 'missing panel' ? JSON.stringify({ area: 'center', panelId: 'removed' })
    : value === 'invalid area' ? JSON.stringify({ area: 'diagonal', panelId: null }) : 'not-json')
  document.documentElement.removeAttribute('data-remote-control-landed')
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  frame.setAttribute('data-sidebar-collapsed', '')
  frame.innerHTML = '<div class="ui_layout__sidebarCol__h1"></div><main class="ui_layout__centerCol__h1"></main>'
  document.body.append(frame)
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
  })
  const disposers: (() => void)[] = []
  const ctx = context(slots(), disposers)
  ctx.layout.toggleSidebar = () => { frame.toggleAttribute('data-sidebar-collapsed') }
  try {
    if (value === 'blocked storage') {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    }
    expect(() => { apply(ctx) }).not.toThrow()
    vi.advanceTimersByTime(10_000)
    expect(ctx.layout.panelInfo.getSnapshot().activePanelId).toBeNull()
    expect(frame.hasAttribute('data-sidebar-collapsed')).toBe(value === 'missing panel')
    if (value === 'missing panel') expect(JSON.parse(localStorage.getItem(key) ?? 'null'))
      .toEqual({ area: 'center', panelId: null })
  } finally {
    for (const dispose of disposers) dispose()
    vi.restoreAllMocks()
    localStorage.removeItem(key)
    frame.remove()
    proxy.remove()
    document.documentElement.removeAttribute('data-remote-control-landed')
    vi.useRealTimers()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    })
  }
})

// The phone shows a Session row's action strip outright (see drawer-style), so a long press is no
// longer a way to its "…" menu: it stays an ordinary press that neither opens a menu nor eats the lift.
it('leaves a long press on a drawer Session row alone', () => {
  vi.useFakeTimers()
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  frame.innerHTML = '<div class="ui_layout__sidebarCol__h1"><div class="ws__sessionRow__h1" data-row-key="session:s1">'
    + '<span data-title>会话</span><span class="ws__rowActions__h1"><span class="ui__root__h1">'
    + '<button data-trigger>…</button></span><button data-archive>归档</button></span></div></div>'
  document.body.append(frame)
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
  })
  let menus = 0
  frame.querySelector('[data-trigger]')!.addEventListener('click', () => { menus++ })
  const title = frame.querySelector('[data-title]')!
  const touch = (target: Element, type: string, x = 100, y = 100): Event => {
    const event = new Event(type, { bubbles: true, cancelable: true })
    const point = { identifier: 0, clientX: x, clientY: y }
    Object.defineProperties(event, {
      touches: { value: type === 'touchend' ? [] : [point] },
      changedTouches: { value: [point] },
    })
    target.dispatchEvent(event)
    return event
  }
  const disposers: (() => void)[] = []
  try {
    apply(context(slots(), disposers))
    touch(title, 'touchstart')
    vi.advanceTimersByTime(1000)
    expect(menus).toBe(0)
    expect(touch(title, 'touchend').defaultPrevented).toBe(false)
  } finally {
    for (const dispose of disposers) dispose()
    vi.useRealTimers()
    proxy.remove()
    frame.remove()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    })
  }
})

it('shows full git history details on a label hold without taking taps or row menus', () => {
  vi.useFakeTimers()
  const prototype = HTMLDialogElement.prototype
  const show = Object.getOwnPropertyDescriptor(prototype, 'showModal')
  const close = Object.getOwnPropertyDescriptor(prototype, 'close')
  // jsdom has the element but no native top layer; browser checks cover the real modal.
  Object.defineProperty(prototype, 'showModal', { configurable: true, value() {
    this.setAttribute('open', '')
    this.querySelector('button')?.focus()
  } })
  Object.defineProperty(prototype, 'close', { configurable: true, value() {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  } })
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
  })
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  frame.innerHTML = '<aside class="ui_layout__sidebarCol__h1">'
    + '<div data-scroll-key="history" class="git_gitSectionBodyHistory"></div></aside>'
  document.body.append(frame)
  const disposers: (() => void)[] = []
  const touch = (target: Element, type: string, x = 100, count = 1): Event => {
    const event = new Event(type, { bubbles: true, cancelable: true })
    const points = Array.from({ length: count }, (_, identifier) => ({ identifier, clientX: x, clientY: 100 }))
    Object.defineProperties(event, {
      touches: { value: type === 'touchend' || type === 'touchcancel' ? [] : points },
      changedTouches: { value: points },
    })
    target.dispatchEvent(event)
    return event
  }
  const details = () => document.querySelector<HTMLDialogElement>('[data-remote-control-git-details]')
  try {
    apply(context(slots(), disposers))
    // History can load after the phone patches are installed.
    const row = document.createElement('div')
    row.className = 'git_gitLogRow'
    row.setAttribute('role', 'button')
    row.tabIndex = 0
    row.title = 'main origin/main dsh-remote-control-01\n作者 · 2026-10-06T12:00:00+08:00\n' + 'a'.repeat(40)
    row.innerHTML = '<span class="git_gitLogSubject"></span><span class="git_gitLogRef">main</span>'
      + '<span class="git_gitLogRef">origin/main</span><span class="git_gitLogRef"></span>'
    const subject = row.firstElementChild!
    subject.textContent = '完整提交说明 <img src=x onerror=alert(1)>'
    const label = row.lastElementChild!
    label.textContent = 'dsh-remote-control-01/' + 'very-long-'.repeat(20)
    frame.querySelector('[data-scroll-key="history"]')!.append(row)
    let clicks = 0
    let menus = 0
    row.addEventListener('click', () => { clicks++ })
    row.addEventListener('contextmenu', () => { menus++ })
    touch(label, 'touchstart')
    vi.advanceTimersByTime(200)
    expect(touch(label, 'touchend').defaultPrevented).toBe(false)
    label.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(clicks).toBe(1)
    expect(details()).toBeNull()
    for (const type of ['move', 'cancel', 'multi', 'removed']) {
      touch(label, 'touchstart')
      if (type === 'move') touch(label, 'touchmove', 130)
      if (type === 'cancel') touch(label, 'touchcancel')
      if (type === 'multi') touch(label, 'touchmove', 100, 2)
      if (type === 'removed') row.remove()
      vi.advanceTimersByTime(600)
      expect(details()).toBeNull()
      touch(label, 'touchend')
      frame.querySelector('[data-scroll-key="history"]')!.append(row)
    }
    touch(label, 'touchstart')
    vi.advanceTimersByTime(500)
    const dialog = details()!
    expect(dialog).not.toBeNull()
    expect(dialog.hasAttribute('open')).toBe(true)
    expect(dialog.getAttribute('aria-label')).toBe('提交详情')
    expect([...dialog.querySelectorAll('dd')].map(value => value.textContent)).toEqual([
      subject.textContent, 'main\norigin/main\n' + label.textContent,
      '作者 · 2026-10-06T12:00:00+08:00', 'a'.repeat(40),
    ])
    expect(dialog.querySelector('img')).toBeNull()
    const menu = new Event('contextmenu', { bubbles: true, cancelable: true })
    label.dispatchEvent(menu)
    expect(menu.defaultPrevented).toBe(true)
    expect(menus).toBe(0)
    expect(document.querySelectorAll('[data-remote-control-git-details]')).toHaveLength(1)
    expect(touch(label, 'touchend').defaultPrevented).toBe(true)
    label.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(clicks).toBe(1)
    dialog.querySelector('button')!.click()
    expect(details()).toBeNull()
    expect(document.activeElement).toBe(row)
    subject.dispatchEvent(new Event('contextmenu', { bubbles: true, cancelable: true }))
    expect(menus).toBe(1)
    touch(subject, 'touchstart')
    vi.advanceTimersByTime(600)
    expect(details()).toBeNull()
    touch(subject, 'touchend')
    touch(label, 'touchstart')
    vi.advanceTimersByTime(500)
    expect(details()).not.toBeNull()
    for (const dispose of disposers.splice(0)) dispose()
    expect(details()).toBeNull()
    touch(label, 'touchstart')
    vi.advanceTimersByTime(600)
    expect(details()).toBeNull()
  } finally {
    for (const dispose of disposers) dispose()
    proxy.remove()
    frame.remove()
    if (show) Object.defineProperty(prototype, 'showModal', show)
    else Reflect.deleteProperty(prototype, 'showModal')
    if (close) Object.defineProperty(prototype, 'close', close)
    else Reflect.deleteProperty(prototype, 'close')
    vi.useRealTimers()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    })
  }
})

// A phone frame has no room for a right track (the shell's computeColumns gives it 0), so the right
// panel opens fullscreen over a frame that keeps `data-rightbar-collapsed`: open is the panel's own
// `data-sidebar-right-open`, and a reverse swipe must close it all the same.
it('closes the fullscreen phone right panel over a frame that keeps no right track', () => {
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  frame.setAttribute('data-sidebar-collapsed', '')
  frame.setAttribute('data-rightbar-collapsed', '')
  frame.innerHTML = '<div class="ui_layout__sidebarCol__h1"></div><main class="ui_layout__centerCol__h1"></main>'
    + '<div data-rightbar-col><div data-sidebar-right-panel="fullscreen" data-sidebar-right-open>'
    + '<div data-guide>指南</div><button data-sidebar-right-toggle>收起</button></div></div>'
  document.body.append(frame)
  const panel = frame.querySelector('[data-sidebar-right-panel]')!
  frame.querySelector('[data-sidebar-right-toggle]')!.addEventListener('click', () => {
    panel.removeAttribute('data-sidebar-right-open')
  })
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
  })
  const disposers: (() => void)[] = []
  const swipe = (target: Element, x1: number, x2: number): void => {
    for (const [type, x] of [['touchstart', x1], ['touchend', x2]] as const) {
      const event = new Event(type, { bubbles: true })
      const point = { identifier: 0, clientX: x, clientY: 100 }
      Object.defineProperties(event, {
        touches: { value: type === 'touchend' ? [] : [point] },
        changedTouches: { value: [point] },
      })
      target.dispatchEvent(event)
    }
  }
  try {
    apply(context(slots(), disposers))
    swipe(frame.querySelector('[data-guide]')!, 100, 220)
    expect(panel.hasAttribute('data-sidebar-right-open')).toBe(false)
  } finally {
    for (const dispose of disposers) dispose()
    proxy.remove()
    frame.remove()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    })
  }
})

// An open sidebar is mostly controls (file rows, tabs, session actions) inside scrollers that also
// scroll sideways: a closing swipe that starts on them still closes, unless a text field has it or
// the scroller underneath can still scroll that way.
it('closes an open phone sidebar from a swipe that starts on its controls', () => {
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  frame.innerHTML = '<div class="ui_layout__sidebarCol__h1"><button data-left-row>会话</button></div>'
    + '<main class="ui_layout__centerCol__h1"></main>'
    + '<div data-rightbar-col><div data-sidebar-right-panel="fullscreen" data-sidebar-right-open>'
    + '<div data-files style="overflow-x:auto"><button data-file>src/client/AgentBoard.tsx</button></div>'
    + '<input data-filter><button data-sidebar-right-toggle>收起</button></div></div>'
  document.body.append(frame)
  const files = frame.querySelector<HTMLElement>('[data-files]')!
  Object.defineProperties(files, { scrollWidth: { value: 500 }, clientWidth: { value: 300 } })
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
  })
  const disposers: (() => void)[] = []
  const ctx = context(slots(), disposers)
  ctx.layout.toggleSidebar = () => { frame.toggleAttribute('data-sidebar-collapsed') }
  frame.querySelector('[data-sidebar-right-toggle]')!.addEventListener('click', () => {
    frame.setAttribute('data-rightbar-collapsed', '')
  })
  const swipe = (target: Element, x1: number, x2: number): void => {
    for (const [type, x] of [['touchstart', x1], ['touchend', x2]] as const) {
      const event = new Event(type, { bubbles: true })
      const point = { identifier: 0, clientX: x, clientY: 100 }
      Object.defineProperties(event, {
        touches: { value: type === 'touchend' ? [] : [point] },
        changedTouches: { value: [point] },
      })
      target.dispatchEvent(event)
    }
  }
  try {
    apply(ctx)
    // A text field keeps its own drag, and a list scrolled right takes the swipe back to its start.
    swipe(frame.querySelector('[data-filter]')!, 100, 220)
    files.scrollLeft = 60
    swipe(frame.querySelector('[data-file]')!, 100, 220)
    expect(frame.hasAttribute('data-rightbar-collapsed')).toBe(false)
    // At the list's start there is nothing left to scroll: the swipe over a file row closes the panel.
    files.scrollLeft = 0
    swipe(frame.querySelector('[data-file]')!, 100, 220)
    expect(frame.hasAttribute('data-rightbar-collapsed')).toBe(true)

    swipe(frame.querySelector('[data-left-row]')!, 220, 100)
    expect(frame.hasAttribute('data-sidebar-collapsed')).toBe(true)
  } finally {
    for (const dispose of disposers) dispose()
    proxy.remove()
    frame.remove()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    })
  }
})

// Chat preferences are page-local on a proxied page (the Host persists them for loopback pages
// only), so every phone load would open at Detailed; the remote page starts both at Compact.
it('starts remote chat work steps and performance usage at compact, once per registration', async () => {
  const proxied = document.createElement('style')
  proxied.setAttribute('data-dsh-remote-control', '')
  /** One Chat settings row, registered the way the shell's Chat plugin does. */
  const row = (core: SlotCore, id: string, setter: string, calls: string[]): void => {
    core.register({
      name: 'settings.general.item', id,
      inject: () => ({ [setter]: (mode: string) => { calls.push(`${id}:${mode}`) } }),
    } as never, (() => null) as never)
  }
  const activate = (installProxyStyle: boolean): { calls: string[]; core: SlotCore; dispose: () => void } => {
    if (installProxyStyle) document.head.append(proxied)
    else proxied.remove()
    const calls: string[] = []
    const core = slots()
    row(core, 'transcript-view', 'setTranscriptView', calls)
    row(core, 'link-opening', 'setLinkOpening', calls)
    const disposers: (() => void)[] = []
    apply(context(core, disposers))
    return { calls, core, dispose: () => { for (const dispose of disposers) dispose() } }
  }
  try {
    const remote = activate(true)
    expect(remote.calls).toEqual(['transcript-view:compact'])
    // A row the Chat plugin registers later still starts at Compact...
    row(remote.core, 'performance-usage', 'setPerformanceUsage', remote.calls)
    await Promise.resolve()
    expect(remote.calls).toEqual(['transcript-view:compact', 'performance-usage:compact'])
    // ...and later ledger changes leave a choice made on the phone alone.
    row(remote.core, 'other', 'setOther', remote.calls)
    await Promise.resolve()
    expect(remote.calls).toEqual(['transcript-view:compact', 'performance-usage:compact'])
    remote.dispose()

    // A local page keeps the shell's own defaults and its persisted choice.
    const local = activate(false)
    row(local.core, 'performance-usage', 'setPerformanceUsage', local.calls)
    await Promise.resolve()
    expect(local.calls).toEqual([])
    local.dispose()
  } finally {
    proxied.remove()
  }
})

function phoneTranscript() {
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  frame.innerHTML = '<div class="ui_layout__sidebarCol__h1"></div>'
    + '<main class="ui_layout__centerCol__h1"><div data-conversation-scroll>'
    + '<div data-chat-flow><div class="ui_chat__older__h1" data-chat-history="idle"><button>加载更早</button></div>'
    + '<p data-chat-paging-anchor>会话内容</p></div></div></main>'
  document.body.append(frame)
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({ matches: !query.includes('prefers-reduced-motion'), addEventListener: () => {}, removeEventListener: () => {} }),
  })
  const scroller = frame.querySelector<HTMLElement>('[data-conversation-scroll]')!
  const column = frame.querySelector<HTMLElement>('[data-chat-flow]')!
  const message = frame.querySelector('p')!
  const button = frame.querySelector('button')!
  Object.defineProperties(scroller, {
    scrollHeight: { value: 900 },
    clientHeight: { value: 400 },
  })
  const history = button.parentElement!
  const touch = (type: string, y: number, count = 1, cancelable = true): Event => {
    const event = new Event(type, { bubbles: true, cancelable })
    const points = Array.from({ length: count }, (_, index) => ({ identifier: index + 1, clientX: 160, clientY: y }))
    Object.defineProperties(event, {
      touches: { value: type === 'touchend' ? [] : points },
      changedTouches: { value: points },
    })
    message.dispatchEvent(event)
    return event
  }
  const disposers: (() => void)[] = []
  apply(context(slots(), disposers))
  return { scroller, column, message, button, history, touch, close() {
    for (const dispose of disposers) dispose()
    proxy.remove()
    frame.remove()
  } }
}

it('limits only momentum toward older messages and releases on the next gesture', () => {
  const { scroller, touch, close } = phoneTranscript()
  const scroll = (top: number) => {
    scroller.scrollTop = top
    scroller.dispatchEvent(new Event('scroll'))
  }
  try {
    scroll(500)
    touch('touchstart', 100)
    touch('touchmove', 200, 1, false)
    scroll(400)
    touch('touchend', 200)
    scroll(360)
    expect(scroller.scrollTop).toBe(360)
    scroll(40)
    expect(scroller.scrollTop).toBeCloseTo(400 - 400 / 3)
    expect(scroller.style.overflowY).toBe('hidden')
    touch('touchstart', 300)
    expect(scroller.style.overflowY).toBe('')
    scroll(80)
    expect(scroller.scrollTop).toBe(80)
    touch('touchend', 100)
    scroll(470)
    expect(scroller.scrollTop).toBe(470)

    touch('touchstart', 100)
    touch('touchend', 200)
    scroll(410)
    scroll(360)
    expect(scroller.scrollTop).toBe(360)
    expect(scroller.style.overflowY).toBe('hidden')
  } finally { close() }
})

it.each([0, 120, 300])('keeps the reading position when the host compensates %i px of a prepend', async compensation => {
  const { scroller, message, history, touch, close } = phoneTranscript()
  try {
    let offset = 60
    message.getBoundingClientRect = () => new DOMRect(0, offset - scroller.scrollTop, 300, 120)
    history.dataset.chatHistory = 'pendingConsumption'
    scroller.scrollTop = 100
    touch('touchstart', 100)
    touch('touchmove', 150, 1, false)
    scroller.scrollTop = 50
    touch('touchend', 150)
    scroller.scrollTop = 30
    scroller.dispatchEvent(new Event('scroll'))
    offset += 300
    scroller.scrollTop += compensation
    history.dataset.chatHistory = 'idle'
    await Promise.resolve()
    expect(message.getBoundingClientRect().top).toBe(30)
  } finally { close() }
})

it('pulls to load earlier messages only at the top of the phone conversation', () => {
  const { scroller, column, button, history, touch, close } = phoneTranscript()
  const progress = () => button.style.getPropertyValue('--dsh-pull-progress')
  let loads = 0
  button.addEventListener('click', () => { loads++ })
  try {
    touch('touchstart', 190)
    expect(touch('touchmove', 90).defaultPrevented).toBe(false)
    touch('touchend', 90)
    touch('touchstart', 100)
    touch('touchmove', 105)
    const pull = touch('touchmove', 172)
    expect(pull.defaultPrevented).toBe(true)
    expect(column.style.transform).toBe('')
    expect(progress()).toBe('1')
    touch('touchend', 172)
    expect(loads).toBe(1)
    expect(progress()).toBe('')
    expect(column.style.transform).toBe('')

    touch('touchstart', 100)
    touch('touchmove', 190)
    touch('touchmove', 136)
    expect(progress()).toBe('0.5')
    touch('touchend', 136)
    expect(progress()).toBe('')
    expect(loads).toBe(1)

    touch('touchstart', 100)
    touch('touchmove', 190)
    touch('touchcancel', 190)
    expect(progress()).toBe('')
    expect(loads).toBe(1)

    touch('touchstart', 100)
    touch('touchmove', 190)
    history.dataset.chatHistory = 'loading'
    touch('touchend', 190)
    expect(progress()).toBe('')
    expect(loads).toBe(1)

    touch('touchstart', 100)
    touch('touchmove', 190)
    expect(progress()).toBe('')
    expect(column.style.transform).toBe('')
    history.dataset.chatHistory = 'pendingConsumption'
    touch('touchmove', 280)
    touch('touchend', 280)
    expect(loads).toBe(1)
    history.dataset.chatHistory = 'idle'

    scroller.scrollTop = 100
    touch('touchstart', 100)
    expect(touch('touchmove', 190).defaultPrevented).toBe(false)
    touch('touchend', 190)
    expect(loads).toBe(1)

    scroller.scrollTop = 0
    button.disabled = true
    touch('touchstart', 100)
    touch('touchmove', 190)
    touch('touchend', 190)
    expect(loads).toBe(1)

    button.disabled = false
    touch('touchstart', 100)
    touch('touchmove', 190)
    touch('touchstart', 190, 2)
    expect(progress()).toBe('')
    touch('touchend', 190)
    expect(loads).toBe(1)
    history.dataset.chatHistory = 'error'
    touch('touchstart', 100)
    touch('touchmove', 190)
    touch('touchend', 190)
    expect(loads).toBe(2)
  } finally { close() }
})

it('rebounds an upward pull at the bottom without moving the composer', () => {
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  frame.innerHTML = '<div class="ui_layout__sidebarCol__h1"></div>'
    + '<main class="ui_layout__centerCol__h1"><div data-conversation-scroll>'
    + '<div data-chat-flow><p>会话内容</p></div><div data-composer-seat>输入框</div></div></main>'
  document.body.append(frame)
  let reducedMotion = false
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({ matches: query.includes('prefers-reduced-motion') ? reducedMotion : true,
      addEventListener: () => {}, removeEventListener: () => {} }),
  })
  const scroller = frame.querySelector<HTMLElement>('[data-conversation-scroll]')!
  const column = frame.querySelector<HTMLElement>('[data-chat-flow]')!
  const message = frame.querySelector('p')!
  Object.defineProperties(scroller, {
    scrollHeight: { value: 900 },
    clientHeight: { value: 400 },
  })
  scroller.scrollTop = 500
  const touch = (type: string, y: number): Event => {
    const event = new Event(type, { bubbles: true, cancelable: true })
    const point = { identifier: 1, clientX: 160, clientY: y }
    Object.defineProperties(event, {
      touches: { value: type === 'touchend' ? [] : [point] },
      changedTouches: { value: [point] },
    })
    message.dispatchEvent(event)
    return event
  }
  const disposers: (() => void)[] = []
  try {
    apply(context(slots(), disposers))
    touch('touchstart', 90)
    expect(touch('touchmove', 190).defaultPrevented).toBe(false)
    touch('touchend', 190)
    touch('touchstart', 190)
    expect(touch('touchmove', 90).defaultPrevented).toBe(true)
    expect(column.style.transform).toMatch(/translate3d\(0px, -/u)
    touch('touchend', 90)
    expect(column.style.transform).toBe('translate3d(0px, 0px, 0px)')
    expect(column.style.transition).toContain('transform 220ms')
    expect(frame.querySelector('[data-composer-seat]')?.getAttribute('style')).toBeNull()

    reducedMotion = true
    touch('touchstart', 190)
    touch('touchmove', 90)
    touch('touchend', 90)
    expect(column.style.transform).toBe('')
    expect(column.style.transition).toBe('')
  } finally {
    for (const dispose of disposers) dispose()
    proxy.remove()
    frame.remove()
  }
})

it.each([false, true])('rebounds only the workspace list at both ends while keeping the Agent board and bars pinned (installed host: %s)', (installed) => {
  vi.useFakeTimers()
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  const region = '<div class="ui_sidebar__regionArea__h1"><div class="ui_workspace__root__h1">'
    + '<div class="ui_workspace__sectionHeader__h1"><span>工作区</span></div>'
    + '<div class="ui_workspace__listArea__h1"><div class="ui_workspace__treeBody__h1">'
    + '<div class="ui_workspace__list__h1">'
    + '<button data-project>项目</button><input><div role="dialog">菜单</div>'
    + '</div></div></div></div></div>'
  frame.innerHTML = '<div class="ui_layout__sidebarCol__h1"><div class="ui_sidebar__root__h1">'
    + '<div class="ui_sidebar__logoRow__h1"><button>收起</button></div>'
    + (installed
      ? '<div class="ui_sidebar__newSessionRow__h1"><div data-hp-agents><button data-agent>Agent</button></div></div>'
        + '<div class="kB3qhq_scrollRegion"><div class="kB3qhq_scrollArea">'
        + '<nav class="ui_sidebar__panelList__h1"><button>插件</button><button>自动化任务</button></nav>'
        + `${region}</div><span class="kB3qhq_scrollFade"></span></div>`
      : '<div data-hp-agents><button data-agent>Agent</button></div>'
        + '<nav class="ui_sidebar__panelList__h1"><button>插件</button><button>自动化任务</button></nav>'
        + region)
    + '<div class="ui_sidebar__footArea__h1"><button>设置</button></div></div></div>'
  document.body.append(frame)
  let reducedMotion = false
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({ matches: query.includes('prefers-reduced-motion') ? reducedMotion : true,
      addEventListener: () => {}, removeEventListener: () => {} }),
  })
  const scroller = frame.querySelector<HTMLElement>('.ui_workspace__listArea__h1')!
  const tree = frame.querySelector<HTMLElement>('.ui_workspace__treeBody__h1')!
  const agents = frame.querySelector<HTMLElement>(installed ? '.ui_sidebar__newSessionRow__h1' : '[data-hp-agents]')!
  const header = frame.querySelector<HTMLElement>('.ui_workspace__sectionHeader__h1')!
  const target = frame.querySelector('[data-project]')!
  Object.defineProperties(scroller, { scrollHeight: { value: 900 }, clientHeight: { value: 400 } })
  const parseY = (el: HTMLElement): number => {
    const match = el.style.transform.match(/translate3d\(0px,\s*(-?\d+(?:\.\d+)?)px,\s*0px\)/u)
    return match ? Number(match[1]) : 0
  }
  const touch = (element: Element, type: string, y: number, x = 160, count = 1): Event => {
    const event = new Event(type, { bubbles: true, cancelable: true })
    const points = Array.from({ length: count }, (_, identifier) => ({ identifier, clientX: x, clientY: y }))
    Object.defineProperties(event, {
      touches: { value: type === 'touchend' || type === 'touchcancel' ? [] : points },
      changedTouches: { value: points },
    })
    element.dispatchEvent(event)
    return event
  }
  const disposers: (() => void)[] = []
  try {
    apply(context(slots(), disposers))
    // Pulling on the pinned Agent board never moves the board or the workspace list.
    const agentButton = frame.querySelector('[data-agent]')!
    touch(agentButton, 'touchstart', 100)
    touch(agentButton, 'touchmove', 200)
    vi.advanceTimersByTime(16)
    expect(agents.getAttribute('style')).toBeNull()
    expect(tree.getAttribute('style')).toBeNull()
    touch(agentButton, 'touchend', 200)

    // Mid-list scrolling stays native.
    scroller.scrollTop = 100
    touch(target, 'touchstart', 100)
    expect(touch(target, 'touchmove', 200).defaultPrevented).toBe(false)
    // Continuing past the top boundary starts damping from the edge without jumping.
    scroller.scrollTop = 0
    expect(touch(target, 'touchmove', 220).defaultPrevented).toBe(true)
    vi.advanceTimersByTime(16)
    expect(parseY(tree)).toBeGreaterThan(0)
    expect(parseY(tree)).toBeLessThan(20)
    expect(agents.getAttribute('style')).toBeNull()
    expect(header.getAttribute('style')).toBeNull()
    touch(target, 'touchend', 220)
    vi.advanceTimersByTime(350)

    // At the top: claim from the first pixel to block WebKit rubber-band, and damp-stretch only the workspace list downward.
    scroller.scrollTop = 0
    touch(target, 'touchstart', 100)
    expect(touch(target, 'touchmove', 103).defaultPrevented).toBe(true)
    expect(touch(target, 'touchmove', 200).defaultPrevented).toBe(true)
    vi.advanceTimersByTime(16)
    const pull100 = parseY(tree)
    expect(pull100).toBeGreaterThan(15)
    expect(pull100).toBeLessThan(64)
    expect(tree.style.willChange).toBe('transform')
    if (installed) expect(frame.querySelector('.kB3qhq_scrollRegion')?.getAttribute('style')).toBeNull()
    // Deeper pull keeps increasing with resistance instead of hitting a flat wall.
    expect(touch(target, 'touchmove', 350).defaultPrevented).toBe(true)
    vi.advanceTimersByTime(16)
    expect(parseY(tree)).toBeGreaterThan(pull100)
    expect(parseY(tree)).toBeLessThan(64)
    for (const pinned of [agents, header, ...frame.querySelectorAll('.ui_sidebar__logoRow__h1,.ui_sidebar__panelList__h1,.ui_sidebar__footArea__h1')]) {
      expect(pinned.getAttribute('style')).toBeNull()
    }
    touch(target, 'touchend', 350)
    expect(tree.style.transform).toBe('translate3d(0px, 0px, 0px)')
    expect(tree.style.transition).toContain('transform')
    vi.advanceTimersByTime(350)
    expect(tree.style.transform).toBe('')
    expect(tree.style.willChange).toBe('')

    // An upward drag at the top is an ordinary scroll.
    touch(target, 'touchstart', 200)
    expect(touch(target, 'touchmove', 197).defaultPrevented).toBe(false)
    touch(target, 'touchend', 197)

    // At the bottom: damp-stretch only the workspace list upward and rebound smoothly without moving the Agent board or bars.
    scroller.scrollTop = 500
    touch(target, 'touchstart', 200)
    expect(touch(target, 'touchmove', 100).defaultPrevented).toBe(true)
    vi.advanceTimersByTime(16)
    expect(parseY(tree)).toBeLessThan(-15)
    expect(agents.getAttribute('style')).toBeNull()
    expect(header.getAttribute('style')).toBeNull()
    expect(frame.querySelector('.ui_sidebar__panelList__h1')?.getAttribute('style')).toBeNull()
    expect(frame.querySelector('.ui_sidebar__footArea__h1')?.getAttribute('style')).toBeNull()
    touch(target, 'touchcancel', 100)
    expect(tree.style.transform).toBe('translate3d(0px, 0px, 0px)')
    expect(tree.style.transition).toContain('transform')
    vi.advanceTimersByTime(350)

    reducedMotion = true
    touch(target, 'touchstart', 200)
    touch(target, 'touchmove', 100)
    vi.advanceTimersByTime(16)
    touch(target, 'touchend', 100)
    expect(tree.style.transform).toBe('')
    expect(tree.style.transition).toBe('')
    for (const selector of ['input', '[role="dialog"]', '.ui_sidebar__logoRow__h1 button', '.ui_sidebar__panelList__h1 button', '.ui_sidebar__footArea__h1 button']) {
      const element = frame.querySelector(selector)!
      touch(element, 'touchstart', 200)
      expect(touch(element, 'touchmove', 100).defaultPrevented).toBe(false)
      touch(element, 'touchend', 100)
    }
    // A sideways drag belongs to the drawer's closing swipe, not to the rebound.
    touch(target, 'touchstart', 200)
    touch(target, 'touchmove', 200, 80)
    expect(tree.style.transform).toBe('')
    touch(target, 'touchcancel', 200)
    touch(target, 'touchstart', 200, 160, 2)
    expect(touch(target, 'touchmove', 100, 160, 2).defaultPrevented).toBe(false)
    touch(target, 'touchcancel', 100)
    touch(target, 'touchstart', 200)
    touch(target, 'touchmove', 100)
    for (const dispose of disposers.splice(0)) dispose()
    expect(tree.style.transform).toBe('')
  } finally {
    for (const dispose of disposers) dispose()
    vi.useRealTimers()
    proxy.remove()
    frame.remove()
  }
})

// Models configuration is a desktop task; the phone's Settings keep every other section.
it('hides the Models section from phone Settings and leaves it when selected', async () => {
  const proxied = document.createElement('style')
  proxied.setAttribute('data-dsh-remote-control', '')
  const modal = document.createElement('div')
  modal.setAttribute('data-shortcut-modal', 'settings')
  const cell = (label: string, current = false): string => '<button type="button" class="s_navCell"'
    + (current ? ' aria-current="true"' : '') + `><svg></svg><span class="s_navLabel">${label}</span></button>`
  const activate = (narrow: boolean, installProxyStyle: boolean): { core: SlotCore; dispose: () => void } => {
    if (installProxyStyle) document.head.append(proxied)
    else proxied.remove()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: narrow, addEventListener: () => {}, removeEventListener: () => {} }),
    })
    const core = slots()
    core.register({ name: 'settings.section', id: 'general', order: 0, label: '通用' } as never, (() => null) as never)
    core.register({ name: 'settings.section', id: 'models', order: 10, label: () => '模型' } as never, (() => null) as never)
    const disposers: (() => void)[] = []
    apply(context(core, disposers))
    return { core, dispose: () => { for (const dispose of disposers) dispose() } }
  }
  const settle = () => new Promise(resolve => setTimeout(resolve, 0))
  const button = (label: string) => [...modal.querySelectorAll('button')]
    .find(candidate => candidate.textContent === label)!
  try {
    // The Settings dialog opens on Models (a remembered choice): the phone hides it and moves on.
    modal.innerHTML = `<nav><div class="s_navList">${cell('通用')}${cell('模型', true)}</div></nav>`
    document.body.append(modal)
    let picked = ''
    modal.addEventListener('click', (event) => { picked = (event.target as Element).textContent ?? '' })
    const phone = activate(true, true)
    expect(button('模型').style.display).toBe('none')
    expect(button('通用').style.display).toBe('')
    expect(picked).toBe('通用')
    // A dialog opened later is handled too.
    modal.innerHTML = `<nav><div class="s_navList">${cell('通用', true)}${cell('模型')}</div></nav>`
    await settle()
    expect(button('模型').style.display).toBe('none')
    phone.dispose()
    // Disposing the phone patch gives the row back.
    expect(button('模型').style.display).toBe('')

    // A local window keeps its Models section.
    modal.innerHTML = `<nav><div class="s_navList">${cell('通用', true)}${cell('模型')}</div></nav>`
    const local = activate(true, false)
    await settle()
    expect(button('模型').style.display).toBe('')
    local.dispose()
  } finally {
    proxied.remove()
    modal.remove()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    })
  }
})


it('closes the command launcher on a second click after its source is cleared', () => {
  const card = document.createElement('div')
  card.setAttribute('data-composer-card', '')
  const launcher = document.createElement('button')
  launcher.className = '_add'
  launcher.setAttribute('aria-haspopup', 'listbox')
  const editor = document.createElement('div')
  editor.setAttribute('data-composer-input', '')
  const menu = document.createElement('div')
  menu.setAttribute('data-trigger-menu', '')
  card.append(launcher, editor)
  document.body.append(card)
  let hostClicks = 0
  launcher.addEventListener('click', () => {
    hostClicks++
    // The host's focus tracking clears the launcher source before its toggle runs.
    // Its second click therefore leaves this already-open menu in place.
    if (!menu.isConnected) card.append(menu)
  })
  editor.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') menu.remove()
  })
  const disposers: (() => void)[] = []
  try {
    apply(context(slots(), disposers))
    launcher.click()
    expect(menu.isConnected).toBe(true)
    launcher.click()
    expect(menu.isConnected).toBe(false)
    expect(hostClicks).toBe(1)
    launcher.click()
    expect(menu.isConnected).toBe(true)
  } finally {
    for (const dispose of disposers) dispose()
    card.remove()
  }
})

it('keeps direct and wrapped composer chips unshrunk and springs them together past the pinned ends', () => {
  const doc = new DOMParser().parseFromString(phoneDocument('<head></head>'), 'text/html')
  const proxy = doc.querySelector<HTMLStyleElement>('style[data-dsh-remote-control]')!
  document.head.append(proxy)
  // jsdom does not apply media queries. Activate the built phone rules.
  const phone = Array.from(proxy.sheet!.cssRules).find(rule => rule instanceof CSSMediaRule
    && rule.conditionText === '(max-width: 720px)') as CSSMediaRule
  proxy.textContent = Array.from(phone.cssRules, rule => rule.cssText).join('')
  const card = document.createElement('div')
  card.setAttribute('data-composer-card', '')
  card.innerHTML = '<div class="ui_conversation__row__h1">'
    + '<div class="ui_conversation__tools__h1"><button class="ui_conversation__add__h1">+</button>'
    + '<div class="ui_conversation__modes__h1"><div data-slot="p"><div id="mode">自动</div></div></div>'
    + '<div data-slot="l"><div data-slot-item><div id="harness">Claude Code · 100%</div></div></div></div>'
    + '<div class="ui_conversation__trailing__h1"><div class="ui_conversation__standardControls__h1">'
    + '<div data-slot="m"><div id="model">Opus</div></div></div>'
    + '<div class="ui_conversation__activity__h1"><div data-slot="a"><button id="mic">mic</button></div></div>'
    + '<button class="ui_conversation__primary__h1">发送</button></div></div>'
  document.body.append(card)
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({ matches: !query.includes('prefers-reduced-motion'), addEventListener: () => {}, removeEventListener: () => {} }),
  })
  const strip = card.firstElementChild as HTMLElement
  Object.defineProperties(strip, { scrollWidth: { value: 600 }, clientWidth: { value: 300 } })
  const chips = ['mode', 'harness', 'model'].map(id => document.getElementById(id)!)
  const pinned = [card.querySelector<HTMLElement>('[class*="_add"]')!, document.getElementById('mic')!,
    card.querySelector<HTMLElement>('[class*="_primary"]')!]
  const touch = (type: string, x: number, y = 20): Event => {
    const event = new Event(type, { bubbles: true, cancelable: true })
    const points = [{ identifier: 1, clientX: x, clientY: y }]
    Object.defineProperties(event, {
      touches: { value: type === 'touchend' ? [] : points },
      changedTouches: { value: points },
    })
    chips[1]!.dispatchEvent(event)
    return event
  }
  const disposers: (() => void)[] = []
  try {
    apply(context(slots(), disposers))
    for (const chip of chips) expect.soft(getComputedStyle(chip).flexShrink, chip.id).toBe('0')
    // At the start, a further rightward drag stretches the chips, capped, and springs back on release.
    strip.scrollLeft = 0
    touch('touchstart', 100)
    touch('touchmove', 110)
    const pull = touch('touchmove', 250)
    expect(pull.defaultPrevented).toBe(true)
    for (const chip of chips) expect(chip.style.transform).toBe('translateX(40px)')
    for (const end of pinned) expect(end.style.transform).toBe('')
    touch('touchend', 250)
    for (const chip of chips) {
      expect(chip.style.transform).toBe('translateX(0px)')
      expect(chip.style.transition).toContain('transform')
    }

    // Mid-strip the drag is the strip's own scroll.
    strip.scrollLeft = 100
    touch('touchstart', 100)
    touch('touchmove', 110)
    expect(touch('touchmove', 190).defaultPrevented).toBe(false)
    expect(chips[0]!.style.transform).toBe('')
    touch('touchend', 190)

    // At the end the pull runs the other way.
    strip.scrollLeft = 300
    touch('touchstart', 200)
    touch('touchmove', 190)
    touch('touchmove', 150)
    expect(chips[0]!.style.transform).toBe('translateX(-23px)')
    touch('touchend', 150)

    // A vertical gesture is never a strip pull.
    strip.scrollLeft = 0
    touch('touchstart', 100, 20)
    touch('touchmove', 104, 60)
    expect(touch('touchmove', 150, 90).defaultPrevented).toBe(false)
    expect(chips[0]!.style.transform).toBe('')
  } finally {
    for (const dispose of disposers) dispose()
    proxy.remove()
    card.remove()
  }
})

it('opens Sessions the iOS app queues from notification taps and folds the phone drawer', async () => {
  const ctx = new Context()
  const fake = context(slots())
  const toggleSidebar = vi.fn()
  fake.layout.toggleSidebar = toggleSidebar
  for (const name of ['slots', 'locale', 'layout'] as const) ctx.provide(name, fake[name])
  const opened: string[] = []
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  const frame = document.createElement('div')
  frame.className = 'x_frame_1'
  frame.innerHTML = '<div class="x_sidebarCol_1"></div>'
  document.body.append(frame)
  const narrow = window.matchMedia
  const win = window as { __dshRemoteOpen?: unknown[] }
  // A cold launch from a notification queues before the client has loaded.
  win.__dshRemoteOpen = ['s1']
  try {
    await ctx.plugin({ inject: ['slots', 'locale', 'layout'], apply }).await()
    expect(opened).toEqual([])
    Object.defineProperty(window, 'matchMedia', {
      configurable: true, value: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
    })
    // The Workspace UI may mount after this plugin.
    await ctx.plugin((scope) => { scope.provide('uiWorkspace', { openSession: (id: string) => { opened.push(id) } }) }).await()
    expect(opened).toEqual(['s1'])
    expect(toggleSidebar).toHaveBeenCalledOnce()
    // A tap while the page is up; the drawer is already folded this time.
    frame.setAttribute('data-sidebar-collapsed', '')
    win.__dshRemoteOpen.push('s2', 42)
    window.dispatchEvent(new Event('dsh-remote-open'))
    expect(opened).toEqual(['s1', 's2'])
    expect(win.__dshRemoteOpen).toEqual([])
    expect(toggleSidebar).toHaveBeenCalledOnce()
  } finally {
    await ctx.fiber.dispose()
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: narrow })
    proxy.remove()
    frame.remove()
    delete win.__dshRemoteOpen
  }
  window.dispatchEvent(new Event('dsh-remote-open'))
  expect(opened).toEqual(['s1', 's2'])
})

it('opens a file link written as path:line on the real file, at that line', async () => {
  const ctx = new Context()
  const fake = context(slots())
  for (const name of ['slots', 'locale', 'layout'] as const) ctx.provide(name, fake[name])
  const opened: { address: string; options: unknown }[] = []
  // The shell's right sidebar as every file opener reaches it: one instance, the method on its prototype.
  class Sidebar {
    openResource(address: string, options?: unknown): void {
      expect(this).toBe(sidebar)
      opened.push({ address, options })
    }
  }
  const sidebar = new Sidebar()
  const file = 'dsh-resource://file/session/s1/src/acp-adapter.ts'
  const open = (address: string, options?: unknown): unknown => {
    opened.length = 0
    sidebar.openResource(address, options)
    return opened[0]
  }
  try {
    await ctx.plugin({ inject: ['slots', 'locale', 'layout'], apply }).await()
    // The shell package may load after this plugin.
    await ctx.plugin((scope) => { scope.provide('sidebarRight', sidebar) }).await()
    // `[acp-adapter.ts:1026](src/acp-adapter.ts:1026)`: the shell reads a line only from `#L1026`.
    expect(open(`${file}:1026`)).toEqual({ address: file, options: { params: { line: 1026 } } })
    expect(open(`${file}:1026:7`)).toEqual({ address: file, options: { params: { line: 1026 } } })
    expect(open(`${file}:10-20`)).toEqual({ address: file, options: { params: { line: 10 } } })
    expect(open(`${file}:5`, { pane: 'p1' })).toEqual({ address: file, options: { pane: 'p1', params: { line: 5 } } })
    // A line the caller already parsed wins over the suffix.
    expect(open(`${file}:12`, { params: { line: 40 } })).toEqual({ address: file, options: { params: { line: 40 } } })
    expect(open(file)).toEqual({ address: file })
    expect(open(file, { params: { line: 3 } })).toEqual({ address: file, options: { params: { line: 3 } } })
    expect(open('dsh-resource://file/session/s1/C:/x/y.ts')).toEqual({ address: 'dsh-resource://file/session/s1/C:/x/y.ts' })
    expect(open('dsh-resource://plan/s1/call:12')).toEqual({ address: 'dsh-resource://plan/s1/call:12' })
  } finally {
    await ctx.fiber.dispose()
  }
  expect(open(`${file}:9`)).toEqual({ address: `${file}:9` })
})

it('coalesces swipe touchmoves per animation frame, caches targets, measures before toggling, and promotes GPU layers', () => {
  vi.useFakeTimers()
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  frame.innerHTML = '<div class="ui_layout__sidebarCol__h1"><div data-left-content>左栏</div></div>'
    + '<main class="ui_layout__centerCol__h1"><div data-conversation-scroll>消息</div></main>'
    + '<div data-remote-control-scrim></div>'
  frame.setAttribute('data-sidebar-collapsed', '')
  frame.setAttribute('data-rightbar-collapsed', '')
  document.body.append(frame)
  const dpr = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio')
  Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 3 })
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({ matches: !query.includes('prefers-reduced-motion'), addEventListener: () => {}, removeEventListener: () => {} }),
  })
  const drawer = frame.querySelector<HTMLElement>('[class*="_sidebarCol"]')!
  const scrim = frame.querySelector<HTMLElement>('[data-remote-control-scrim]')!
  const order: string[] = []
  drawer.getBoundingClientRect = () => { order.push('measure'); return { width: 300 } as DOMRect }
  const disposers: (() => void)[] = []
  const ctx = context(slots(), disposers)
  ctx.layout.toggleSidebar = () => { order.push('toggle'); frame.toggleAttribute('data-sidebar-collapsed') }
  const content = frame.querySelector('[data-conversation-scroll]')!
  const touch = (type: string, x: number): void => {
    const event = new Event(type, { bubbles: true, cancelable: true })
    const point = { identifier: 0, clientX: x, clientY: 100 }
    Object.defineProperties(event, {
      touches: { value: type === 'touchend' ? [] : [point] },
      changedTouches: { value: [point] },
    })
    content.dispatchEvent(event)
  }
  try {
    apply(ctx)
    touch('touchstart', 20)
    // Lock frame measures drawer width before mutating layout via toggleSidebar.
    touch('touchmove', 40.33)
    expect(order).toEqual(['measure', 'toggle'])
    expect(frame.hasAttribute('data-remote-control-swiping')).toBe(true)
    expect(drawer.style.willChange).toBe('transform')
    expect(scrim.style.willChange).toBe('opacity')
    expect(drawer.style.transform).toBe('translate3d(-279.67px, 0, 0)')

    const querySpy = vi.spyOn(frame, 'querySelectorAll')
    // Multiple touchmove events within a single frame coalesce into one rAF paint without re-querying DOM.
    touch('touchmove', 60)
    touch('touchmove', 80)
    touch('touchmove', 110.67)
    expect(drawer.style.transform).toBe('translate3d(-279.67px, 0, 0)')
    vi.advanceTimersByTime(16)
    expect(drawer.style.transform).toBe('translate3d(-209.33px, 0, 0)')
    expect(querySpy).not.toHaveBeenCalled()

    vi.advanceTimersByTime(500)
    touch('touchend', 110.67)
    expect(frame.hasAttribute('data-remote-control-swiping')).toBe(true)
    vi.advanceTimersByTime(300)
    expect(frame.hasAttribute('data-remote-control-swiping')).toBe(false)
    expect(drawer.style.willChange).toBe('')
    expect(scrim.style.willChange).toBe('')
    expect(drawer.style.transform).toBe('')
  } finally {
    for (const dispose of disposers) dispose()
    vi.restoreAllMocks()
    proxy.remove()
    frame.remove()
    vi.useRealTimers()
    if (dpr) Object.defineProperty(window, 'devicePixelRatio', dpr)
    else Reflect.deleteProperty(window, 'devicePixelRatio')
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    })
  }
})

it('ignores unrelated DOM subtree churn when tracking the last phone page', async () => {
  const key = 'dsh-remote-control.last-page.v1'
  localStorage.removeItem(key)
  document.documentElement.setAttribute('data-remote-control-landed', '')
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  frame.setAttribute('data-sidebar-collapsed', '')
  frame.innerHTML = '<div class="ui_layout__sidebarCol__h1"></div>'
    + '<main class="ui_layout__centerCol__h1"><div data-chat-flow></div></main>'
  document.body.append(frame)
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
  })
  const disposers: (() => void)[] = []
  const tick = (): Promise<void> => new Promise(resolve => { setTimeout(resolve, 0) })
  try {
    apply(context(slots(), disposers))
    await tick()
    const querySpy = vi.spyOn(document, 'querySelector')
    const chat = frame.querySelector('[data-chat-flow]')!
    for (let index = 0; index < 10; index++) {
      const node = document.createElement('p')
      node.textContent = `msg-${index}`
      chat.append(node)
    }
    await tick()
    expect(querySpy).not.toHaveBeenCalled()
  } finally {
    for (const dispose of disposers) dispose()
    vi.restoreAllMocks()
    localStorage.removeItem(key)
    document.documentElement.removeAttribute('data-remote-control-landed')
    proxy.remove()
    frame.remove()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    })
  }
})

it('progressively collapses and expands the Agent board list with drag progress, snap thresholds and tile transitions', () => {
  vi.useFakeTimers()
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  document.head.append(proxy)
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  frame.innerHTML = '<div class="ui_layout__sidebarCol__h1"><div class="ui_sidebar__root__h1">'
    + '<div class="ui_sidebar__logoRow__h1"><button>收起</button></div>'
    + '<div class="ui_sidebar__newSessionRow__h1"><div data-hp-agents><section class="hp-agents-card">'
    + '<div class="hp-agents-tiles">'
    + '<button class="hp-agents-tile" data-state="running" aria-pressed="false">运行中</button>'
    + '<button class="hp-agents-tile" data-state="done" aria-pressed="true">已完成</button>'
    + '</div><div class="hp-agents-list"><div class="hp-agents-group"><div><button>条目</button></div></div></div>'
    + '</section></div></div>'
    + '<div class="kB3qhq_scrollRegion"><div class="kB3qhq_scrollArea">'
    + '<nav class="ui_sidebar__panelList__h1"><button>插件</button></nav>'
    + '<div class="ui_sidebar__regionArea__h1"><div class="ui_workspace__root__h1">'
    + '<div class="ui_workspace__sectionHeader__h1">工作区</div>'
    + '<div class="ui_workspace__listArea__h1"><div class="ui_workspace__treeBody__h1">'
    + '<button data-project>项目</button></div></div></div></div></div></div>'
    + '<div class="ui_sidebar__footArea__h1"><button>设置</button></div></div></div>'
  document.body.append(frame)
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({ matches: !query.includes('prefers-reduced-motion'), addEventListener: () => {}, removeEventListener: () => {} }),
  })
  const board = frame.querySelector<HTMLElement>('[data-hp-agents]')!
  const list = frame.querySelector<HTMLElement>('.hp-agents-list')!
  const runningTile = frame.querySelector<HTMLButtonElement>('[data-state="running"]')!
  const doneTile = frame.querySelector<HTMLButtonElement>('[data-state="done"]')!
  const listArea = frame.querySelector<HTMLElement>('.ui_workspace__listArea__h1')!
  const tree = frame.querySelector<HTMLElement>('.ui_workspace__treeBody__h1')!
  const project = frame.querySelector<HTMLElement>('[data-project]')!
  Object.defineProperties(listArea, { scrollHeight: { value: 900 }, clientHeight: { value: 400 } })
  Object.defineProperties(list, { scrollHeight: { value: 200 } })
  list.getBoundingClientRect = () => ({ height: 200, width: 320, top: 0, left: 0, right: 320, bottom: 200, x: 0, y: 0, toJSON: () => ({}) })
  const collapsed = (): boolean => board.hasAttribute('data-dsh-remote-agents-collapsed')
  const selectTile = (tile: HTMLButtonElement): void => {
    for (const item of [runningTile, doneTile]) item.setAttribute('aria-pressed', String(item === tile))
  }
  runningTile.addEventListener('click', () => { selectTile(runningTile) })
  doneTile.addEventListener('click', () => { selectTile(doneTile) })
  const touch = (element: Element, type: string, x: number, y: number): Event => {
    const event = new Event(type, { bubbles: true, cancelable: true })
    const point = { identifier: 0, clientX: x, clientY: y }
    Object.defineProperties(event, {
      touches: { value: type === 'touchend' ? [] : [point] },
      changedTouches: { value: [point] },
    })
    element.dispatchEvent(event)
    return event
  }
  const disposers: (() => void)[] = []
  try {
    apply(context(slots(), disposers))
    expect(collapsed()).toBe(false)

    // Horizontal swipe in workspaces does not collapse or partially fade the Agent board.
    touch(project, 'touchstart', 200, 200)
    touch(project, 'touchmove', 120, 200)
    touch(project, 'touchend', 120, 200)
    expect(collapsed()).toBe(false)
    expect(list.style.opacity).toBe('')

    // Slow partial upward drag (< 1/3) gradually shrinks and fades the list, then springs back open on release.
    touch(project, 'touchstart', 160, 300)
    vi.advanceTimersByTime(100)
    expect(touch(project, 'touchmove', 160, 250).defaultPrevented).toBe(true)
    expect(collapsed()).toBe(false)
    expect(parseFloat(list.style.height)).toBeCloseTo(150, 0)
    expect(parseFloat(list.style.opacity)).toBeCloseTo(0.75, 2)
    expect(parseFloat(list.style.marginTop)).toBeCloseTo(-1.5, 1)
    vi.advanceTimersByTime(120)
    touch(project, 'touchend', 160, 250)
    expect(collapsed()).toBe(false)
    expect(list.style.transition).toContain('opacity')
    vi.advanceTimersByTime(300)
    expect(list.style.height).toBe('')
    expect(list.style.opacity).toBe('')

    // Dragging upward past 1/3 smoothly snaps closed on release.
    touch(project, 'touchstart', 160, 300)
    vi.advanceTimersByTime(100)
    touch(project, 'touchmove', 160, 200)
    expect(collapsed()).toBe(false)
    expect(parseFloat(list.style.height)).toBeCloseTo(100, 0)
    expect(parseFloat(list.style.opacity)).toBeCloseTo(0.5, 2)
    vi.advanceTimersByTime(120)
    touch(project, 'touchend', 160, 200)
    expect(collapsed()).toBe(true)
    expect(list.style.height).toBe('0px')
    expect(list.style.opacity).toBe('0')
    vi.advanceTimersByTime(300)
    expect(list.style.height).toBe('')

    // Scrolling back to top keeps it collapsed so the first workspace does not jump under the thumb.
    listArea.scrollTop = 0
    listArea.dispatchEvent(new Event('scroll'))
    expect(collapsed()).toBe(true)

    // Short slow downward pull at the top (< 1/3) progressively previews the list without rubber-banding workspaces, then rebounds closed.
    touch(project, 'touchstart', 160, 100)
    vi.advanceTimersByTime(100)
    expect(touch(project, 'touchmove', 160, 140).defaultPrevented).toBe(true)
    expect(collapsed()).toBe(true)
    expect(tree.style.transform).toBe('')
    expect(parseFloat(list.style.height)).toBeCloseTo(40, 0)
    expect(parseFloat(list.style.opacity)).toBeCloseTo(0.2, 2)
    vi.advanceTimersByTime(120)
    touch(project, 'touchend', 160, 140)
    expect(collapsed()).toBe(true)
    vi.advanceTimersByTime(300)
    expect(list.style.height).toBe('')

    // Pulling down past 1/3 progressively reveals the list and snaps open on release.
    touch(project, 'touchstart', 160, 100)
    vi.advanceTimersByTime(100)
    expect(touch(project, 'touchmove', 160, 190).defaultPrevented).toBe(true)
    expect(parseFloat(list.style.height)).toBeCloseTo(90, 0)
    expect(parseFloat(list.style.opacity)).toBeCloseTo(0.45, 2)
    expect(tree.style.transform).toBe('')
    vi.advanceTimersByTime(120)
    touch(project, 'touchend', 160, 190)
    expect(collapsed()).toBe(false)
    vi.advanceTimersByTime(300)
    expect(list.style.height).toBe('')

    // Fast upward fling collapses even below the 1/3 distance threshold.
    touch(project, 'touchstart', 160, 300)
    vi.advanceTimersByTime(16)
    touch(project, 'touchmove', 160, 270)
    touch(project, 'touchend', 160, 270)
    expect(collapsed()).toBe(true)
    vi.advanceTimersByTime(300)

    // Fast downward fling at top expands even below the 1/3 distance threshold.
    touch(project, 'touchstart', 160, 100)
    vi.advanceTimersByTime(16)
    touch(project, 'touchmove', 160, 130)
    touch(project, 'touchend', 160, 130)
    expect(collapsed()).toBe(false)
    vi.advanceTimersByTime(300)

    // Dragging upward past full height finishes collapsing and forwards overflow scroll to the workspace list.
    listArea.scrollTop = 0
    touch(project, 'touchstart', 160, 360)
    vi.advanceTimersByTime(100)
    touch(project, 'touchmove', 160, 120)
    expect(listArea.scrollTop).toBeGreaterThan(0)
    touch(project, 'touchend', 160, 120)
    expect(collapsed()).toBe(true)
    vi.advanceTimersByTime(300)

    // Scrolling down to the top in one continuous drag and continuing past the top edge expands progressively.
    listArea.scrollTop = 80
    touch(project, 'touchstart', 160, 100)
    vi.advanceTimersByTime(50)
    expect(touch(project, 'touchmove', 160, 180).defaultPrevented).toBe(false)
    expect(collapsed()).toBe(true)
    listArea.scrollTop = 0
    vi.advanceTimersByTime(50)
    expect(touch(project, 'touchmove', 160, 260).defaultPrevented).toBe(true)
    expect(parseFloat(list.style.height)).toBeCloseTo(80, 0)
    expect(tree.style.transform).toBe('')
    vi.advanceTimersByTime(120)
    touch(project, 'touchend', 160, 260)
    expect(collapsed()).toBe(false)
    vi.advanceTimersByTime(300)

    // Tapping the already-active tile while expanded smoothly collapses the list.
    doneTile.click()
    expect(collapsed()).toBe(true)
    expect(list.style.transition).toContain('opacity')
    vi.advanceTimersByTime(300)
    expect(list.style.height).toBe('')

    // Tapping a different tile while collapsed expands the list onto that filter.
    runningTile.click()
    expect(collapsed()).toBe(false)
    expect(runningTile.getAttribute('aria-pressed')).toBe('true')
    vi.advanceTimersByTime(300)
    expect(list.style.height).toBe('')

    // Switching to another tile while expanded keeps the list open.
    doneTile.click()
    expect(collapsed()).toBe(false)
    expect(doneTile.getAttribute('aria-pressed')).toBe('true')

    // Programmatic/native scrolling down in the workspace list also collapses the board.
    listArea.scrollTop = 24
    listArea.dispatchEvent(new Event('scroll'))
    expect(collapsed()).toBe(true)
    vi.advanceTimersByTime(300)

    for (const dispose of disposers.splice(0)) dispose()
    expect(collapsed()).toBe(false)
    expect(list.style.height).toBe('')
  } finally {
    vi.useRealTimers()
    for (const dispose of disposers) dispose()
    proxy.remove()
    frame.remove()
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
    })
  }
})

it('asks where an outside link opens once mounted by the remote page', () => {
  const marker = document.createElement('style')
  marker.setAttribute('data-dsh-remote-control', '')
  document.head.append(marker)
  const core = slots()
  const disposers: (() => void)[] = []
  const mount = document.createElement('div')
  document.body.append(mount)
  const root = createRoot(mount)
  try {
    apply(context(core, disposers))
    const entry = core.entries('shell.overlay').find(item => item.options.id === 'remote-control.browser')
    act(() => { root.render(createElement(entry!.component as never, { t: (key: string) => key })) })
    const link = document.createElement('a')
    link.href = 'http://10.0.0.8/'
    link.target = '_blank'
    mount.after(link)
    act(() => { link.click() })
    expect(document.querySelector('[role="dialog"][aria-label="browser.choose"]')?.textContent).toContain('http://10.0.0.8/')
    link.remove()
  } finally {
    act(() => { root.unmount() })
    for (const dispose of disposers) dispose()
    mount.remove()
    marker.remove()
  }
})
