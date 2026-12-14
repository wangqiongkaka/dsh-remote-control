// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { phoneDocument } from '../dist/phone-document.js'
import { applyDrawerSelection, DRAWER_HEADER, DRAWER_SCROLL_ROOT, DRAWER_STYLE_ATTRIBUTE } from '../dist/client/drawer-style.js'

/** The injected sheet, or undefined while none is mounted. */
function sheet(): HTMLStyleElement | null {
  return document.head.querySelector(`style[${DRAWER_STYLE_ATTRIBUTE}]`)
}

it('keeps the blank composer with the headline after a client-only reload', () => {
  const dispose = applyDrawerSelection()
  try {
    const phone = Array.from(sheet()!.sheet!.cssRules).find(rule => rule instanceof CSSMediaRule
      && rule.conditionText === '(max-width: 720px)') as CSSMediaRule
    const rules = Array.from(phone.cssRules).map(rule => rule.cssText).join('')
    expect(rules).not.toContain('[data-conversation-scroll] > [data-composer-seat]')
    expect(rules).toContain('min-height: 36px !important')
  } finally { dispose() }
})

it.each(['proxy', 'client'])('hides phone sidebar launchers and collapse icons while keeping tools (%s)', source => {
  const dispose = source === 'client' ? applyDrawerSelection() : undefined
  const doc = source === 'client' ? document : new DOMParser().parseFromString(phoneDocument('<head></head>'), 'text/html')
  const style = document.createElement('style')
  style.textContent = Array.from(doc.querySelectorAll('style'), node => node.textContent).join('')
  const frame = document.createElement('div')
  frame.className = 'app_frame'
  frame.innerHTML = '<aside class="app_sidebarCol"><div class="app_root"><div class="app_logoRow">'
    + '<button class="app_toggle" data-sidebar-toggle></button></div><nav class="app_panelList"><button></button></nav></div></aside>'
    + '<aside data-sidebar-right-panel data-sidebar-right-open><button data-sidebar-right-mode></button>'
    + '<button data-sidebar-right-toggle></button></aside>'
    + '<header data-window-drag><div data-conversation-header-leading></div>'
    + '<div class="ui_titleRow"><div class="ui_titleCluster"><nav class="ui_crumbs"></nav>'
    + '<div class="ui_headerActions"></div></div><div class="ui_headerUtilities"><button></button></div>'
    + '<div data-conversation-header-corner><button data-sidebar-right-expand></button></div></div></header>'
  document.head.append(style)
  document.body.append(frame)
  try {
    const css = (selector: string) => getComputedStyle(frame.querySelector(selector)!)
    const launchers = () => ['[data-conversation-header-leading]', '[data-conversation-header-corner]']
      .map(selector => css(selector).display)
    expect(launchers()).toEqual(['block', 'block'])
    const toggles = ['[data-sidebar-toggle]', '[data-sidebar-right-toggle]']
    for (const toggle of toggles) expect(css(toggle).display).not.toBe('none')
    // A client reload can still have the old proxy rule hiding utilities.
    style.textContent = (source === 'client' ? '.ui_headerUtilities{display:none !important}' : '')
      + Array.from(style.sheet!.cssRules)
        .filter((rule): rule is CSSMediaRule => rule instanceof CSSMediaRule && rule.conditionText === '(max-width: 720px)')
        .flatMap(rule => Array.from(rule.cssRules, child => child.cssText)).join('')
    expect(launchers()).toEqual(['none', 'none'])
    expect(css('.ui_headerActions').display).not.toBe('none')
    expect(css('.ui_headerUtilities').display).toBe('flex')
    expect(css('.ui_titleRow').overflowX).toBe('auto')
    for (const toggle of toggles) expect(css(toggle).display).toBe('none')
    expect(css('[data-sidebar-right-mode]').display).not.toBe('none')
    expect(css('.app_panelList button').display).not.toBe('none')
    if (source === 'client') expect(css('.app_root').gridTemplateColumns).toBe('minmax(40px,1fr) auto')
  } finally { style.remove(); frame.remove(); dispose?.() }
})

it.each(['proxy', 'client'])('hides only the inspector launcher in phone mode (%s)', source => {
  const dispose = source === 'client' ? applyDrawerSelection() : undefined
  const doc = source === 'client' ? document : new DOMParser().parseFromString(phoneDocument('<head></head>'), 'text/html')
  const style = document.createElement('style')
  style.textContent = Array.from(doc.querySelectorAll('style'), node => node.textContent).join('')
  const overlay = document.createElement('div')
  overlay.dataset.slot = 'shell.overlay'
  overlay.innerHTML = '<div data-slot-item data-plugin="@deepseek-ai/dsh-experimental-inspector">'
    + '<button class="x_launcher"></button><button class="x_close"></button></div>'
    + '<div data-slot-item data-plugin="other"><button class="x_launcher"></button></div>'
  document.head.append(style)
  document.body.append(overlay)
  try {
    const visible = () => Array.from(overlay.querySelectorAll('button'), button => getComputedStyle(button).display !== 'none')
    expect(visible()).toEqual([true, true, true])
    // Activate the phone breakpoint in jsdom.
    style.textContent = Array.from(style.sheet!.cssRules)
      .filter((rule): rule is CSSMediaRule => rule instanceof CSSMediaRule && rule.conditionText === '(max-width: 1023px)')
      .flatMap(rule => Array.from(rule.cssRules, child => child.cssText)).join('')
    expect(visible()).toEqual([false, true, true])
  } finally { style.remove(); overlay.remove(); dispose?.() }
})

afterEach(() => { sheet()?.remove() })

it('fills the phone drawer to the bottom and puts the safe area inside its scrollport after a reload', () => {
  const dispose = applyDrawerSelection()
  try {
    const phone = Array.from(sheet()!.sheet!.cssRules).find(rule => rule instanceof CSSMediaRule
      && rule.conditionText === '(max-width: 720px)') as CSSMediaRule
    const rules = Array.from(phone.cssRules).filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule)
    const drawer = rules.find(rule => rule.selectorText.split(',').some(selector => selector.endsWith(' [class*="_sidebarCol"]'))
      && rule.style.getPropertyValue('height'))
    expect(drawer?.style.getPropertyValue('height')).toBe('calc(var(--dsh-remote-keyboard-height,100dvh) - var(--dsh-remote-top-clearance))')
    expect(sheet()!.textContent).toContain('height:calc(var(--dsh-remote-keyboard-height,100dvh) - var(--dsh-remote-top-clearance)) !important')
    const root = rules.find(rule => rule.selectorText === DRAWER_SCROLL_ROOT)
    expect(root?.style.getPropertyValue('padding-bottom')).toBe('var(--dsh-remote-bottom-clearance)')
    expect(sheet()!.textContent).toContain('padding-bottom:var(--dsh-remote-bottom-clearance) !important}')
  } finally { dispose() }
})

it('bounds the drawer scrim above the same safe area as the phone sidebar', () => {
  const dispose = applyDrawerSelection()
  try {
    const shared = Array.from(sheet()!.sheet!.cssRules).find(rule => rule instanceof CSSMediaRule
      && rule.conditionText === '(max-width: 1023px)') as CSSMediaRule
    const scrim = Array.from(shared.cssRules).find(rule => rule instanceof CSSStyleRule
      && rule.selectorText.split(',').includes('[data-remote-control-scrim]')) as CSSStyleRule | undefined
    // An unbounded black scrim darkens the home-indicator band that the drawer leaves exposed.
    expect(scrim).toBeDefined()
    expect(scrim?.style.getPropertyValue('height')).toContain('- var(--dsh-remote-bottom-clearance)')
    expect(scrim?.style.getPropertyValue('height')).toContain('var(--dsh-remote-keyboard-height,100dvh)')
    expect(scrim?.style.getPropertyValue('top')).toContain('var(--dsh-remote-keyboard-shift,0px)')
    expect(scrim?.style.getPropertyValue('bottom')).toBe('auto')
    expect(scrim?.style.getPropertyPriority('bottom')).toBe('important')
  } finally { dispose() }
})

it('updates every page edge and the viewport on an older proxied phone document', () => {
  const viewport = document.createElement('meta')
  viewport.name = 'viewport'; viewport.content = 'width=device-width, initial-scale=1'
  document.head.append(viewport)
  const dispose = applyDrawerSelection()
  try {
    expect(viewport.content).toContain('viewport-fit=cover')
    const css = sheet()!.textContent!
    expect(css).toContain('--dsh-remote-bottom-clearance:max(8px,env(safe-area-inset-bottom,0px))')
    expect(css).toContain('padding-bottom:var(--dsh-remote-bottom-clearance) !important')
    expect(css).toContain('bottom:var(--dsh-remote-bottom-clearance) !important')
    expect(css).toContain('body > [role="presentation"]:has(> [role="dialog"])')
    expect(css).toContain('[data-sidebar-right-panel="fullscreen"]{width:calc(100vw - env(safe-area-inset-left,0px) - env(safe-area-inset-right,0px)) !important}')
    expect(css).toContain('html[data-dsh-remote-keyboard]{--dsh-remote-bottom-clearance:4px}')
    const shared = css.slice(css.indexOf('@media (max-width: 1023px){'), css.indexOf('@media (max-width: 720px){'))
    expect(shared).toContain('margin-top:var(--dsh-remote-keyboard-shift,0px) !important')
    dispose()
    expect(viewport.content).toBe('width=device-width, initial-scale=1')
  } finally { dispose(); viewport.remove() }
})

it.each([true, false])('moves statistics above the input after a client reload (dock marker: %s)', marked => {
  // HMR replaces the client plugin, not the phone's already parsed proxy HTML.
  const proxy = document.createElement('style')
  proxy.setAttribute('data-dsh-remote-control', '')
  proxy.textContent = '.host_root{display:flex;flex-direction:column}.host_dock{order:0;padding-top:4px}'
  const root = document.createElement('div')
  root.className = 'host_root'
  // The installed desktop host predates data-composer-dock; both versions use the dock class.
  root.innerHTML = `<div data-composer-card>草稿</div><div class="host_dock" ${marked ? 'data-composer-dock' : ''}>`
    + '<button>性能</button><button>总量</button></div>'
  document.head.append(proxy)
  document.body.append(root)
  const dispose = applyDrawerSelection()
  const dock = root.querySelector<HTMLElement>('.host_dock')!
  const card = root.querySelector<HTMLElement>('[data-composer-card]')!
  // jsdom does not apply media queries: activate just the client sheet's phone rules.
  const phoneRules = sheet()!.sheet!.cssRules
  for (const rule of Array.from(phoneRules)) {
    if (rule instanceof CSSMediaRule && rule.conditionText === '(max-width: 720px)') {
      sheet()!.append(document.createTextNode(Array.from(rule.cssRules).map(value => value.cssText).join('')))
    }
  }
  try {
    expect(Number(getComputedStyle(dock).order)).toBeLessThan(Number(getComputedStyle(card).order || 0))
    expect(getComputedStyle(dock).paddingTop).toBe('0px')
    expect(dock.querySelectorAll('button')).toHaveLength(2)
    dispose()
    expect(getComputedStyle(dock).order).toBe('0')
  } finally { dispose(); root.remove(); proxy.remove() }
})

it.each([
  ['light', 'rgb(255, 255, 255)', 'rgba(248, 249, 250, 0.58)'],
  ['dark', 'rgb(44, 44, 46)', 'rgba(67, 69, 74, 0.45)'],
])('gives quota panels and picker menus opaque %s theme backgrounds', (_, solid, translucent) => {
  const host = document.createElement('style')
  host.textContent = `.hp-menu,.hp-panel{background:${translucent}}`
  const root = document.createElement('div')
  root.innerHTML = '<div class="hp-anchor"><div class="hp-panel hp-panel-right">本周 剩余 95%</div></div>'
    + '<div class="hp-anchor"><div class="hp-menu hp-menu-left">Codex</div></div>'
  document.body.append(root)
  const dispose = applyDrawerSelection()
  // jsdom cannot resolve CSS variables; substitute only the theme's solid surface color.
  sheet()!.textContent = sheet()!.textContent!.replaceAll('var(--dsw-alias-bg-layer-2)', solid)
  // Provider styles can arrive after this plugin's sheet during a client reload.
  document.head.append(host)
  try {
    for (const popup of root.querySelectorAll('.hp-panel,.hp-menu')) {
      expect(getComputedStyle(popup).backgroundColor).toBe(solid)
    }
  } finally { dispose(); host.remove(); root.remove() }
})

it('separates the current session from a latched hover in the drawer', () => {
  const dispose = applyDrawerSelection()
  const css = sheet()?.textContent ?? ''
  // The session the user is in takes the active fill the shell's own sidebar nav uses...
  expect(css).toContain('[class*="_sessionRow"][aria-selected="true"]')
  expect(css).toContain('var(--dsw-specific-sidebar-nav-item-active)')
  // ...and on a touch device the row a finger last landed on paints nothing at all.
  expect(css).toContain('@media (hover: none)')
  expect(css).toContain('[class*="_sessionRow"]:hover:not([aria-selected="true"])')
  expect(css).toContain('[class*="_projectRow"]:hover')
  dispose()
})

// WebKit treats a tap that first produces a hover-only layout change as the hover, so a row that
// grows its action strip or drops its timestamp on that tap needs a second one to open. A Session
// row instead always wears its hover shape on touch, its actions showing; search rows keep resting.
it('always shows session row actions on a touch device, and keeps search rows at rest', () => {
  const dispose = applyDrawerSelection()
  const css = sheet()?.textContent ?? ''
  const touch = css.slice(css.indexOf('@media (hover: none){'))
  expect(touch).toContain('[class*="_sessionRow"] [class*="_rowActions"]{display:inline-flex !important}')
  expect(touch).toContain('[class*="_sessionRow"] [class*="_time"],[class*="_sessionRow"] [class*="_pinIndicator"]{display:none !important}')
  expect(css).not.toContain('[class*="_sessionRow"]:hover:not([class*="_menuOpen"])')
  expect(css).toContain('[class*="_searchResultRow"]:hover:not([class*="_menuOpen"]) [class*="_rowActions"]{display:none !important}')
  expect(css).toContain('[class*="_chevron"]{display:none !important}')
  expect(css).toContain('[class*="_folder"]{display:inline-flex !important}')
  // With the latched fill gone, the pressed fill is what answers the finger.
  expect(css).toContain('[class*="_sessionRow"]:active')
  expect(css).toContain('var(--dsw-alias-interactive-bg-active)')
  dispose()
})

// Each top-level Workspace section (its row, Session rows and overflow control) reads as one card;
// a child Workspace in tree grouping stays inside its parent's card instead of nesting another.
it('draws each top-level workspace section as an outlined card', () => {
  const dispose = applyDrawerSelection()
  const css = sheet()?.textContent ?? ''
  const card = '[class*="_sidebarCol"] [role="tree"] > [class*="_groupSection"]'
  expect(css).toContain(`${card}{padding:4px;border-radius:16px;box-shadow:inset 0 0 0 0.5px var(--dsw-alias-border-l3)}`)
  expect(css).toContain(`${card} + [class*="_groupSection"]{margin-top:8px !important}`)
  expect(css).toContain(`${card} > [class*="_projectRow"] [class*="_title"]{font-weight:600}`)
  dispose()
})

// dsh-git-sidebar marks an unfolded main checkout and its Worktree sections; on the phone they read as one card.
it('joins an unfolded main checkout and its Worktrees into one outlined card', () => {
  const dispose = applyDrawerSelection()
  const css = sheet()?.textContent ?? ''
  expect(css).toContain('[data-git-worktree-open],[data-git-worktree-child]{box-shadow:none !important;'
    + 'border:.5px solid var(--dsw-alias-border-l3);border-bottom:0;box-sizing:border-box}')
  expect(css).toContain('[data-git-worktree-open]{border-radius:16px 16px 0 0 !important}')
  // Closes dsh-git-sidebar's 4px gap between the sections of one card, outranking the 8px card gap by order.
  const card = '[class*="_sidebarCol"] [role="tree"] > [class*="_groupSection"]'
  const gap = css.indexOf(`${card} + [class*="_groupSection"]{margin-top:8px !important}`)
  const joined = css.indexOf(`${card}[data-git-worktree-child]{margin-top:-4px !important;border-top:0;border-radius:0 !important}`)
  expect(gap).toBeGreaterThan(-1)
  expect(joined).toBeGreaterThan(gap)
  expect(css).toContain(`${card}[data-git-worktree-last]{border-bottom:.5px solid var(--dsw-alias-border-l3);border-radius:0 0 16px 16px !important}`)
  dispose()
})

it('raises the drawer rows to touch height at phone width', () => {
  const dispose = applyDrawerSelection()
  const css = sheet()?.textContent ?? ''
  const phone = css.slice(css.indexOf('@media (max-width: 720px){'))
  expect(phone).not.toBe(css)
  expect(phone).toContain('[class*="_projectRow"]{height:44px !important}')
  expect(phone).toContain('[class*="_sessionRow"]{height:40px !important}')
  expect(phone).toContain('[class*="_sessionOverflowButton"]{height:36px !important}')
  expect(phone).toContain('[class*="_sidebarCol"] [role="tree"] > [class*="_groupSection"]{padding:2px;border-radius:14px}')
  expect(phone).toContain('[class*="_sidebarCol"] [role="tree"] > [class*="_groupSection"] + [class*="_groupSection"]{margin-top:6px !important}')
  dispose()
})

// The Agent card takes the seat: the shell's New Session button goes, a Workspace row's stays.
it('hides the sidebar New Session button in the drawer', () => {
  const dispose = applyDrawerSelection()
  const css = sheet()?.textContent ?? ''
  expect(css).toContain('[class*="_sidebarCol"] button[class*="_newSession"]{display:none !important}')
  expect(css).not.toContain('button[class*="_newSession"]{height')
  dispose()
})

it.each(['添加工作区', 'Add workspace'])('keeps the drawer add-workspace entry visible (%s)', (label) => {
  const root = document.createElement('div')
  root.innerHTML = '<aside class="ui_layout__sidebarCol__h1"><header>'
    + `<button aria-label="${label}">添加</button>`
    + '<button aria-label="搜索会话">搜索</button><button aria-label="视图选项">视图</button></header>'
    + '<div class="ui_workspace__projectRow__h1"><span class="ui_workspace__folder__h1">文件夹</span>'
    + '<button aria-label="新建会话">新建会话</button></div></aside>'
    + `<button aria-label="${label}">其他页面</button>`
  document.body.append(root)
  const dispose = applyDrawerSelection()
  const add = root.querySelector('aside header button')!
  try {
    expect(getComputedStyle(add).display).not.toBe('none')
    for (const control of root.querySelectorAll('button:not(aside header button:first-child),span')) {
      expect(getComputedStyle(control).display).not.toBe('none')
    }
    dispose()
    expect(getComputedStyle(add).display).not.toBe('none')
  } finally { dispose(); root.remove() }
})

it('keeps project actions visible on touch so a session can be created', () => {
  const dispose = applyDrawerSelection()
  const css = sheet()?.textContent ?? ''
  expect(css).toContain('[class*="_projectRow"] [class*="_rowActions"]{display:inline-flex !important}')
  expect(css).not.toContain('[class*="_projectRow"]:hover:not([class*="_menuOpen"]) [class*="_rowActions"]{display:none !important}')
  dispose()
})

it.each([false, true])('keeps the project icon flex layout after a touch (worktree: %s)', (worktree) => {
  const host = document.createElement('style')
  host.textContent = '.host_slot{display:inline-flex;width:16px;height:20px}'
    + '.host_projectRow[data-hover] .host_folder{display:none}'
    + '[data-git-worktree-folder] > svg{display:none}'
    + '[data-git-worktree-folder]::before{content:"";width:16px;height:16px;background:currentColor}'
  document.head.append(host)
  const row = document.createElement('div')
  row.className = 'host_projectRow'
  const folder = document.createElement('span')
  folder.className = 'host_slot host_folder host_folderActive'
  if (worktree) folder.setAttribute('data-git-worktree-folder', '')
  folder.innerHTML = '<svg width="16" height="16"></svg>'
  row.append(folder)
  document.body.append(row)
  const dispose = applyDrawerSelection()
  const touch = document.createElement('style')
  // jsdom cannot evaluate hover media queries or latch :hover. Activate the actual touch
  // rules through an equivalent attribute; keep their declarations unchanged.
  const media = Array.from(sheet()!.sheet!.cssRules).find(rule => rule instanceof CSSMediaRule
    && rule.conditionText === '(hover: none)') as CSSMediaRule
  touch.textContent = Array.from(media!.cssRules)
    .map(rule => rule.cssText.replaceAll(':hover', '[data-hover]')).join('')
  document.head.append(touch)
  try {
    expect(getComputedStyle(folder).display).toBe('inline-flex')
    row.setAttribute('data-hover', '')
    // The worktree's sized ::before needs a flex parent to paint when its SVG is hidden.
    expect(getComputedStyle(folder).display).toBe('inline-flex')
    if (worktree) expect(getComputedStyle(folder.firstElementChild!).display).toBe('none')
  } finally {
    dispose()
    host.remove()
    touch.remove()
    row.remove()
  }
})

it('removes the sheet it injected', () => {
  const dispose = applyDrawerSelection()
  expect(sheet()).not.toBeNull()
  dispose()
  expect(sheet()).toBeNull()
})

it.each([false, true])('pins the Agent board at the top and scrolls only the Workspace list (installed host: %s)', installed => {
  // harness-provider's own card rules: the group caps itself to five rows and scrolls inside.
  const provider = document.createElement('style')
  provider.textContent = '.hp-agents-card{margin:4px 0 8px;padding:8px;gap:6px;border-radius:16px}'
    + '.hp-agents-tile{height:60px;padding:8px 10px !important;border-radius:12px}'
    + '.hp-agents-tile b{font-size:20px;line-height:24px}'
    + '.hp-agents-list{max-height:40dvh;overflow:auto}'
    + '.hp-agents-group > div{max-height:248px;overflow-y:auto}'
    + '.kB3qhq_scrollArea{overflow:hidden auto}'
  document.head.append(provider)
  const card = '<div data-hp-agents><section class="hp-agents-card"><div class="hp-agents-head">Agent 运行</div>'
    + '<div class="hp-agents-tiles"><button class="hp-agents-tile"><span>已完成</span><b>1</b></button></div>'
    + '<div class="hp-agents-list"><section class="hp-agents-group"><h3>已完成</h3><div>'
    + '<div class="hp-agents-item">会话</div>'.repeat(8) + '</div></section></div></section></div>'
  const workspace = '<div class="ui_sidebar__regionArea__h1"><div class="ui_workspace__root__h1">'
    + '<div class="ui_workspace__sectionHeader__h1"><span class="ui_workspace__sectionLabel__h1">工作区</span>'
    + '<div class="ui_workspace__searchSlot__h1"><button class="ui_workspace__searchButton__h1">搜索</button></div>'
    + '<div class="ui_workspace__headerActions__h1"><button class="ui_workspace__iconButton__h1">视图</button>'
    + '<button class="ui_workspace__iconButton__h1 ui_workspace__add__h1">新建</button></div></div>'
    + '<div class="ui_workspace__listArea__h1"><div class="ui_workspace__treeBody__h1">'
    + '<div class="ui_workspace__list__h1" role="tree">项目</div></div></div></div></div>'
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  frame.innerHTML = '<div class="ui_layout__sidebarCol__h1"><div class="ui_sidebar__root__h1">'
    + '<div class="ui_sidebar__logoRow__h1">品牌</div>'
    + (installed
      // The installed host keeps the card's row on the root and nests navigation and Workspaces.
      ? `<div class="ui_sidebar__newSessionRow__h1">${card}</div><div class="kB3qhq_scrollRegion"><div class="kB3qhq_scrollArea">`
        + `<nav class="ui_sidebar__panelList__h1">插件</nav>${workspace}</div></div>`
      : `<nav class="ui_sidebar__panelList__h1">插件</nav>${card}${workspace}`)
    + '<div class="ui_sidebar__footArea__h1">设置</div></div></div>'
  document.body.append(frame)
  const dispose = applyDrawerSelection()
  const style = (selector: string): CSSStyleDeclaration => getComputedStyle(frame.querySelector(selector)!)
  try {
    // The drawer itself stays fixed so the header, Agent board, Workspace header and footer never scroll away.
    expect(style('.ui_sidebar__root__h1').overflowY).toBe('hidden')
    expect(style('.ui_sidebar__logoRow__h1').gridRow).toBe('1')
    expect(style(installed ? '.ui_sidebar__newSessionRow__h1' : '[data-hp-agents]').gridRow).toBe('2')
    expect(style('.hp-agents-head').display).toBe('none')
    expect(style('.hp-agents-group h3').display).toBe('none')
    expect(style('.hp-agents-card').padding).toBe('8px')
    expect(style('.hp-agents-tile').height).toBe('60px')
    expect(style('.hp-agents-tile b').fontSize).toBe('20px')
    expect(style('.ui_sidebar__logoRow__h1').boxSizing).toBe('border-box')
    expect(style('.hp-agents-list').overflow).toBe('visible')
    expect(style('.hp-agents-list').maxHeight).toBe('none')
    expect(style('.hp-agents-group').flexShrink).toBe('0')
    expect(style('.hp-agents-group > div').overflowY).toBe('auto')
    expect(style('.hp-agents-group > div').maxHeight).toBe('calc(var(--dsh-remote-agent-rows,5) * 48px + 8px)')
    // Collapsed board hides its list via zero height and opacity so progressive drag can measure and animate it.
    const board = frame.querySelector('[data-hp-agents]')!
    board.setAttribute('data-dsh-remote-agents-collapsed', '')
    expect(style('.hp-agents-list').height).toBe('0px')
    expect(style('.hp-agents-list').maxHeight).toBe('0px')
    expect(style('.hp-agents-list').marginTop).toBe('-6px')
    expect(style('.hp-agents-list').opacity).toBe('0')
    expect(style('.hp-agents-list').overflow).toBe('hidden')
    expect(style('.hp-agents-list').visibility).toBe('hidden')
    expect(style('.hp-agents-list').pointerEvents).toBe('none')
    board.removeAttribute('data-dsh-remote-agents-collapsed')
    expect(style('.hp-agents-list').maxHeight).toBe('none')
    expect(style('.hp-agents-list').opacity).not.toBe('0')
    expect(style('.hp-agents-list').visibility).not.toBe('hidden')
    // Only the Workspace list area scrolls beneath the pinned Agent board and Workspace header.
    expect(style('.ui_sidebar__regionArea__h1').minHeight).toBe('0px')
    expect(style('.ui_workspace__root__h1').maxHeight).toBe('none')
    expect(style('.ui_workspace__root__h1').height).toBe('auto')
    expect(style('.ui_workspace__listArea__h1').overflowX).toBe('hidden')
    expect(style('.ui_workspace__listArea__h1').overflowY).toBe('auto')
    expect(style('.ui_workspace__listArea__h1').overscrollBehaviorY).toBe('none')
    expect(style('.ui_workspace__listArea__h1').scrollbarWidth).toBe('none')
    expect(style('.ui_workspace__list__h1').overflowY).toBe('visible')
    const sheetText = document.querySelector(`[${DRAWER_STYLE_ATTRIBUTE}]`)!.textContent
    // The title takes the left seat and the three controls (search, view options, add) hug the
    // right edge, level with the Workspace cards below the header. Host builds disagree on the
    // row's own packing, so the sheet packs it and gives the title the free space.
    expect(style('.ui_workspace__sectionHeader__h1').justifyContent).toBe('flex-end')
    expect(style('.ui_workspace__sectionLabel__h1').marginRight).toBe('auto')
    expect(style('.ui_workspace__searchSlot__h1').marginLeft).toBe('auto')
    expect(sheetText).toContain('justify-content:flex-end;flex-wrap:nowrap;'
      + 'margin-right:calc(2px - var(--dsh-sidebar-inline-padding,12px));'
      + 'padding-right:calc(var(--dsh-sidebar-inline-padding,12px) - var(--dsh-scrollbar-width,5px) - 2px)')
  } finally { dispose(); frame.remove(); provider.remove() }
})

it('hides the sidebar header shortcut tooltip on phones without changing the button or other hints', () => {
  const frame = document.createElement('div')
  frame.className = 'host_frame'
  frame.innerHTML = '<aside class="host_sidebarCol"><div class="host_root">'
    + '<div class="host_logoRow"><button class="host_toggle" aria-label="收起侧边栏">收起</button>'
    + '<span role="tooltip">收起侧边栏 ⌥ ⌘ B</span></div>'
    + '<nav class="host_panelList"><span role="tooltip">插件</span></nav></div></aside>'
  document.body.append(frame)
  const dispose = applyDrawerSelection()
  const tooltip = frame.querySelector('.host_logoRow [role="tooltip"]')!
  const toggle = frame.querySelector<HTMLButtonElement>('button')!
  let clicked = false
  toggle.onclick = () => { clicked = true }
  try {
    expect(getComputedStyle(tooltip).display).toBe('none')
    expect(getComputedStyle(frame.querySelector('nav [role="tooltip"]')!).display).not.toBe('none')
    expect(toggle.getAttribute('aria-label')).toBe('收起侧边栏')
    toggle.focus()
    toggle.click()
    expect(clicked).toBe(true)
    expect(document.activeElement).toBe(toggle)
    frame.setAttribute('data-sidebar-collapsed', '')
    expect(getComputedStyle(tooltip).display).toBe('none')
    dispose()
    expect(getComputedStyle(tooltip).display).not.toBe('none')
  } finally { dispose(); frame.remove() }
})

it.each(['proxy', 'client'])('hides the portalled toggle tooltip after cold-start autofocus via %s styles', delivery => {
  const frame = document.createElement('div')
  frame.innerHTML = '<aside class="host_sidebarCol"><div class="host_logoRow">'
    + '<button data-sidebar-toggle data-modal-autofocus aria-label="收起侧边栏">收起</button>'
    + '</div></aside>'
  document.body.append(frame)
  const toggle = frame.querySelector<HTMLButtonElement>('button')!
  const proxy = document.createElement('div')
  proxy.innerHTML = phoneDocument('<head></head>')
  const style = delivery === 'proxy' ? proxy.querySelector<HTMLStyleElement>('style[data-dsh-remote-control]')! : null
  const dispose = delivery === 'client' ? applyDrawerSelection() : () => { style?.remove() }
  if (style) document.head.append(style)
  const active = document.createElement('style')
  // jsdom has no media layout; activate the delivered phone tooltip rules.
  const rules = (list: CSSRuleList): string => Array.from(list).flatMap(rule => {
    if (rule instanceof CSSMediaRule) return rules(rule.cssRules)
    return rule instanceof CSSStyleRule && rule.selectorText.includes('[role="tooltip"]') ? [rule.cssText] : []
  }).join('')
  active.textContent = rules((style ?? sheet()!).sheet!.cssRules)
  document.head.append(active)
  const tooltip = document.createElement('span')
  tooltip.setAttribute('role', 'tooltip')
  tooltip.setAttribute('data-portal', '')
  tooltip.setAttribute('data-has-shortcut', 'true')
  tooltip.textContent = '收起侧边栏 ⌥ ⌘ B'
  // Native drawer tooltips are portalled to body after the toggle receives autofocus.
  document.body.append(tooltip)
  try {
    expect(toggle.hasAttribute('data-modal-autofocus')).toBe(true)
    expect(getComputedStyle(tooltip).display).toBe('none')
    active.remove()
    dispose()
    expect(getComputedStyle(tooltip).display).not.toBe('none')
  } finally { active.remove(); dispose(); frame.remove(); tooltip.remove() }
})

it.each([false, true])('lets long workspace content grow past the host viewport cap (search: %s)', search => {
  const host = document.createElement('style')
  host.textContent = '.work_root:not(.work_rail){max-height:100cqh}'
    + '.work_root:has(.work_searchExpanded){height:100cqh}'
  document.head.append(host)
  const frame = document.createElement('div')
  frame.className = 'host_frame'
  frame.innerHTML = '<aside class="host_sidebarCol"><div class="host_root">'
    + '<div class="host_logoRow">品牌</div><nav class="host_panelList">插件</nav>'
    + '<div class="host_scrollRegion"><div class="host_scrollArea"><div class="host_regionArea">'
    + `<div class="work_root"><div class="work_sectionHeader" data-sidebar-workspace-header>工作区</div>${search ? '<input class="work_searchExpanded">' : ''}`
    + '<div class="work_listArea"><div class="work_treeBody"><div class="work_list" role="tree">'
    + '<div class="work_groupSection"><button>工作区</button></div>'.repeat(30)
    + '</div></div></div></div></div></div></div><footer class="host_footArea">账户</footer></div></aside>'
  document.body.append(frame)
  const dispose = applyDrawerSelection()
  const root = frame.querySelector('.work_root')!
  try {
    expect(getComputedStyle(root).maxHeight).toBe('none')
    expect(getComputedStyle(root).height).toBe('auto')
    dispose()
    expect(getComputedStyle(root).maxHeight).toBe('100cqh')
    if (search) expect(getComputedStyle(root).height).toBe('100cqh')
  } finally { dispose(); frame.remove(); host.remove() }
})

it('pins settings at the bottom and preserves the header button sizes and spacing', () => {
  const host = document.createElement('style')
  host.textContent = '.ui_sidebar__footArea__h1{display:flex;flex-direction:column}'
    + '.ui_sidebar__settingsArea__h1{width:100%}'
    + '.settings__triggerRow__h1{position:relative;display:flex;align-items:center;gap:8px}'
    + '.settings__trigger__h1{display:flex;align-items:center;flex:1;gap:8px;height:44px}'
  document.head.append(host)
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  frame.innerHTML = '<div class="ui_layout__sidebarCol__h1"><div class="ui_sidebar__root__h1">'
    + '<div class="ui_sidebar__logoRow__h1"><button class="ui_sidebar__brand__h1">品牌</button>'
    + '<button class="ui_sidebar__iconButton__h1 ui_sidebar__toggle__h1" aria-label="收起侧边栏"><svg width="16" height="16"></svg></button></div>'
    + '<button class="ui_sidebar__newSession__h1">新会话</button><div data-hp-agents>Agent</div>'
    + '<nav class="ui_sidebar__panelList__h1" aria-label="导航">'
    + '<button class="ui_sidebar__panelRow__h1" aria-label="插件"><span class="ui_sidebar__panelGlyph__h1"><svg width="16" height="16"></svg></span><span class="ui_sidebar__panelTitle__h1">插件</span></button>'
    + '<button class="ui_sidebar__panelRow__h1" aria-label="自动化任务"><span class="ui_sidebar__panelGlyph__h1"><svg width="20" height="20"></svg></span><span class="ui_sidebar__panelTitle__h1">自动化任务</span></button></nav>'
    + '<div class="ui_sidebar__regionArea__h1">项目</div><div class="ui_sidebar__footArea__h1">'
    + '<div class="ui_sidebar__footerActions__h1"></div><div class="ui_sidebar__settingsArea__h1">'
    + '<div data-slot="sidebar.settings" style="display:contents"><div class="settings__triggerRow__h1">'
    + '<div data-slot="settings.launcher" style="display:contents"><button class="settings__trigger__h1" aria-label="设置" aria-haspopup="dialog">'
    + '<div data-slot="settings.trigger" style="display:contents"><svg width="16" height="16"></svg>'
    + '<span class="settings__triggerLabel__h1">设置</span></div></button></div>'
    + '<button class="ConnectionIndicator__indicator__h1" data-phase="disconnected" data-connection-indicator>重新连接</button>'
    + '<button class="DesktopUpdateIndicator__indicator__h1" data-update-indicator>更新</button></div></div></div></div>'
    + '</div></div>'
  document.body.append(frame)
  const dispose = applyDrawerSelection()
  const style = (selector: string) => getComputedStyle(frame.querySelector(selector)!)
  const picked: string[] = []
  const buttons = frame.querySelectorAll<HTMLButtonElement>('button[aria-label]')
  for (const button of buttons) button.onclick = () => { picked.push(button.getAttribute('aria-label')!) }
  try {
    expect(style('.ui_sidebar__root__h1').display).toBe('grid')
    expect(style('.ui_sidebar__root__h1').columnGap).toBe('8px')
    // One painted header spans every column, including the gaps between its controls.
    expect(style('.ui_sidebar__logoRow__h1').gridColumn).toBe('1 / -1')
    // The host list cancels the root's side padding. Cover those exposed strips too,
    // without enlarging the header's layout box or moving the buttons.
    const headerShadow = style('.ui_sidebar__logoRow__h1').boxShadow
    expect(headerShadow).toContain('var(--dsh-sidebar-inline-padding,12px) 0 0 var(--dsw-specific-sidebar-fill)')
    expect(headerShadow).toContain('calc(-1 * var(--dsh-sidebar-inline-padding,12px)) 0 0 var(--dsw-specific-sidebar-fill)')
    expect(style('.ui_sidebar__brand__h1').gridColumn).toBe('1')
    expect(style('.ui_sidebar__toggle__h1').gridColumn).toBe('3')
    expect(style('.ui_sidebar__panelList__h1').gridColumn).toBe('2')
    expect(style('.ui_sidebar__footArea__h1').display).toBe('flex')
    expect(style('.ui_sidebar__footArea__h1').gridRow).toBe('4')
    expect(style('.ui_sidebar__footArea__h1').position).toBe('sticky')
    expect(style('.ui_sidebar__footArea__h1').bottom).toBe('0px')
    expect(style('.ui_sidebar__settingsArea__h1').display).not.toBe('contents')
    expect(style('.ui_sidebar__settingsArea__h1').width).toBe('100%')
    expect(style('.settings__triggerRow__h1').position).not.toBe('sticky')
    expect(style('.settings__triggerRow__h1').width).toBe('100%')
    expect(style('.settings__triggerRow__h1').gap).toBe('8px')
    expect(style('.settings__triggerLabel__h1').display).not.toBe('none')
    expect(style('[data-connection-indicator]').display).not.toBe('none')
    expect(style('[data-connection-indicator]').order).not.toBe('-1')
    const indicator = frame.querySelector<HTMLElement>('[data-connection-indicator]')!
    indicator.dataset.phase = 'connecting'
    expect(style('[data-connection-indicator]').order).not.toBe('-1')
    indicator.removeAttribute('data-phase')
    indicator.setAttribute('role', 'status')
    expect(style('[data-connection-indicator]').order).not.toBe('-1')
    expect(style('[data-update-indicator]').order).not.toBe('-1')
    // The project track takes the remaining height below the pinned Agent board and above the footer.
    expect(style('.ui_sidebar__regionArea__h1').minHeight).toBe('0px')
    expect(style('.ui_sidebar__regionArea__h1').overflowY).toBe('visible')
    for (const selector of ['.ui_sidebar__logoRow__h1', '.ui_sidebar__panelList__h1']) {
      expect(style(selector).gridRow).toBe('1')
      expect(style(selector).position).toBe('sticky')
      expect(style(selector).top).toBe('0px')
      expect(style(selector).gap).toBe('8px')
    }
    expect(style('.ui_sidebar__panelList__h1').flexDirection).toBe('row')
    expect(style('.ui_sidebar__panelTitle__h1').display).toBe('none')
    for (const button of buttons) {
      if (button.closest('.ui_sidebar__logoRow__h1,.ui_sidebar__panelList__h1')) {
        expect(getComputedStyle(button).width).toBe('40px')
        expect(getComputedStyle(button).height).toBe('40px')
        expect(getComputedStyle(button).boxSizing).toBe('border-box')
        expect(getComputedStyle(button.querySelector('svg')!).width).toBe('18px')
        expect(getComputedStyle(button.querySelector('svg')!).height).toBe('18px')
      } else {
        expect(getComputedStyle(button).height).toBe('44px')
        expect(getComputedStyle(button).gap).toBe('8px')
        expect(getComputedStyle(button).width).not.toBe('40px')
      }
      button.click()
    }
    expect(picked).toEqual(['收起侧边栏', '插件', '自动化任务', '设置'])
    frame.setAttribute('data-sidebar-collapsed', '')
    expect(style('.ui_sidebar__root__h1').display).not.toBe('grid')
    expect(style('.ui_sidebar__panelTitle__h1').display).not.toBe('none')
    expect(style('.settings__triggerRow__h1').gridColumn).not.toBe('2')
    expect(style('.settings__triggerRow__h1').width).not.toBe('100%')
    expect(style('[data-connection-indicator]').order).not.toBe('-1')
    frame.removeAttribute('data-sidebar-collapsed')
    dispose()
    expect(style('.ui_sidebar__footArea__h1').display).not.toBe('contents')
    expect(style('.settings__triggerRow__h1').gridRow).not.toBe('1')
    expect(style('[data-connection-indicator]').order).not.toBe('-1')
  } finally { dispose(); frame.remove(); host.remove() }
})

it('shares the header with nested navigation in the installed host', () => {
  const host = document.createElement('style')
  host.textContent = '.host_scrollRegion{display:flex;container-type:size}'
    + '.host_scrollArea{display:grid;overflow:auto;container-type:scroll-state}'
    + '.host_panelEntry{display:flex;border-inline:3px solid transparent}'
    + '.host_panelEntryWide .host_panelRow{width:100%;padding-right:38px}'
  document.head.append(host)
  const frame = document.createElement('div')
  frame.className = 'host_frame'
  frame.innerHTML = '<aside class="host_sidebarCol"><div class="host_root">'
    + '<div class="host_logoRow"><button class="host_brand"><span class="host_brandIdentity">'
    + '<span class="host_brandMark">鲸鱼</span><span class="host_brandName"><svg></svg></span></span></button>'
    + '<button class="host_toggle">收起</button></div>'
    + '<div class="host_newSessionRow"><div data-hp-agents>Agent 运行</div></div>'
    + '<div class="host_scrollRegion"><div class="host_scrollArea"><nav class="host_panelList">'
    + ['插件', 'Superagent', '自动化任务', 'Git'].map(label => '<div class="host_panelEntry host_panelEntryWide">'
      + `<button class="host_panelRow" aria-label="${label}"><svg></svg><span class="host_panelTitle">${label}</span>`
      + '<span class="host_panelTrailing"></span></button>'
      + '<button class="host_panelUnpin">取消置顶</button></div>').join('')
    + '<div class="host_moreAnchor"><button class="host_panelRow" aria-label="更多" aria-haspopup="menu">'
    + '<svg></svg><span class="host_panelTitle">更多</span></button></div></nav>'
    + '<div class="host_regionArea">工作区</div></div><span class="host_scrollFade"></span></div>'
    + '<footer class="host_footArea">账户</footer></div></aside>'
  document.body.append(frame)
  const dispose = applyDrawerSelection()
  const style = (selector: string) => getComputedStyle(frame.querySelector(selector)!)
  const picked: string[] = []
  for (const button of frame.querySelectorAll<HTMLButtonElement>('[aria-label]')) {
    button.onclick = () => { picked.push(button.getAttribute('aria-label')!) }
  }
  try {
    expect(style('.host_root').display).toBe('grid')
    for (const selector of ['.host_scrollRegion', '.host_scrollArea']) {
      expect(style(selector).display).toBe('contents')
      expect(style(selector).containerType).toBe('normal')
    }
    expect(style('.host_scrollFade').display).toBe('none')
    expect(style('.host_newSessionRow').gridRow).toBe('2')
    expect(style('.host_regionArea').gridRow).toBe('3')
    expect(style('.host_panelList').gridRow).toBe('1')
    expect(style('.host_panelList').gridColumn).toBe('2')
    expect(style('.host_panelList').flexDirection).toBe('row')
    expect(style('.host_panelList').overflowX).toBe('auto')
    expect(style('.host_brand').containerType).toBe('inline-size')
    expect(style('.host_brand').height).toBe('40px')
    expect(style('.host_brand').pointerEvents).toBe('none')
    expect(style('.host_brandIdentity').pointerEvents).toBe('auto')
    // jsdom has no layout. Activate the compact container's rules with the host markup.
    const compact = Array.from(sheet()!.sheet!.cssRules).find(rule => rule instanceof CSSContainerRule
      && rule.conditionText === '(max-width:175px)') as CSSContainerRule
    const narrow = document.createElement('style')
    narrow.textContent = Array.from(compact.cssRules, rule => rule.cssText).join('')
    frame.append(narrow)
    expect(style('.host_brandName').display).toBe('none')
    expect(style('.host_brandMark').display).not.toBe('none')
    narrow.remove()
    expect(style('.host_brandName').display).not.toBe('none')
    expect(style('.host_panelTrailing').position).toBe('absolute')
    expect(style('.host_panelTitle').display).toBe('none')
    expect(style('.host_panelUnpin').display).toBe('none')
    expect(style('.host_panelEntry').getPropertyValue('border-inline')).toBe('0px')
    for (const button of frame.querySelectorAll<HTMLButtonElement>('.host_panelRow')) {
      expect(getComputedStyle(button).width).toBe('40px')
      expect(getComputedStyle(button).height).toBe('40px')
      expect(getComputedStyle(button).paddingRight).toBe('0px')
      button.click()
    }
    expect(picked).toEqual(['插件', 'Superagent', '自动化任务', 'Git', '更多'])
    dispose()
    expect(style('.host_scrollRegion').display).toBe('flex')
    expect(style('.host_panelTitle').display).not.toBe('none')
  } finally { dispose(); frame.remove(); host.remove() }
})

it('keeps the account launcher transparent after hover and opening its menu', () => {
  const host = document.createElement('style')
  host.textContent = '.account_trigger[data-hover],.account_trigger[aria-expanded="true"]{background:rgb(44,44,46)}'
    + '.account_avatar,.account_menu{background:rgb(44,44,46)}'
  document.head.append(host)
  const frame = document.createElement('div')
  frame.className = 'ui_layout__frame__h1'
  const button = '<button class="account_trigger" aria-haspopup="menu" aria-expanded="true" data-hover>'
    + '<span class="account_avatar">头像</span>Mr W</button>'
  frame.innerHTML = '<aside class="ui_layout__sidebarCol__h1"><div class="ui_sidebar__root__h1">'
    + '<header class="ui_sidebar__logoRow__h1">品牌</header><footer class="ui_sidebar__footArea__h1">'
    + `<div class="ui_sidebar__settingsArea__h1">${button}</div></footer></div></aside>`
    + `<div class="account_menu" role="menu">设置</div>${button}`
  document.body.append(frame)
  const dispose = applyDrawerSelection()
  const account = frame.querySelector<HTMLButtonElement>('.account_trigger')!
  try {
    for (const expanded of [false, true]) {
      account.setAttribute('aria-expanded', String(expanded))
      expect(getComputedStyle(account).backgroundColor).toBe('rgba(0, 0, 0, 0)')
    }
    for (const selector of ['.account_avatar', '.account_menu', ':scope > .account_trigger']) {
      expect(getComputedStyle(frame.querySelector(selector)!).backgroundColor).toBe('rgb(44, 44, 46)')
    }
    frame.setAttribute('data-sidebar-collapsed', '')
    expect(getComputedStyle(account).backgroundColor).toBe('rgb(44, 44, 46)')
    frame.removeAttribute('data-sidebar-collapsed')
    dispose()
    expect(getComputedStyle(account).backgroundColor).toBe('rgb(44, 44, 46)')
  } finally { dispose(); frame.remove(); host.remove() }
})

it('fades the scrolling list into a slightly translucent footer without fading its controls', () => {
  const dispose = applyDrawerSelection()
  try {
    const rules = Array.from(sheet()!.sheet!.cssRules).filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule)
    const fade = rules.find(rule => rule.selectorText === `${DRAWER_SCROLL_ROOT} > [class*="_footArea"]::before`)
    const footer = rules.find(rule => rule.selectorText === `${DRAWER_SCROLL_ROOT} > [class*="_footArea"]`)
    expect(footer!.style.background).toBe('transparent')
    expect(footer!.style.boxShadow).toBe('')
    expect(footer!.style.opacity).toBe('')
    expect(fade).toBeDefined()
    expect(fade!.style.position).toBe('absolute')
    expect(fade!.style.top).toBe('-16px')
    expect(fade!.style.bottom).toBe('0px')
    expect(fade!.style.zIndex).toBe('-1')
    expect(fade!.style.opacity).toBe('0.9')
    expect(fade!.style.pointerEvents).toBe('none')
    // jsdom drops gradient shorthands containing a CSS variable; browser QA checks the paint.
    expect(sheet()!.textContent).toContain('background:linear-gradient(to bottom,transparent,var(--dsw-specific-sidebar-fill) 16px);pointer-events:none')
    const region = rules.find(rule => rule.selectorText === `${DRAWER_HEADER} [class*="_regionArea"]`)
    expect(region!.style.paddingBottom).toBe('')
    const phone = Array.from(sheet()!.sheet!.cssRules).find(rule => rule instanceof CSSMediaRule
      && rule.conditionText === '(max-width: 720px)') as CSSMediaRule
    const inset = Array.from(phone.cssRules).find(rule => rule instanceof CSSStyleRule
      && rule.selectorText === fade!.selectorText) as CSSStyleRule
    expect(inset.style.bottom).toBe('calc(-1 * var(--dsh-remote-bottom-clearance,0px))')
  } finally { dispose() }
})

it('keeps automation headings, actions and summaries on one line with long text reachable', () => {
  const page = document.createElement('section')
  page.dataset.testid = 'task-manager-page'
  page.innerHTML = '<div class="schedule_pageHeading"><h1>自动化任务</h1><button>新建任务</button></div>'
    + '<style>.schedule_recommendation{white-space:normal}</style>'
    + '<section data-testid="schedule-recommendations"><button class="schedule_recommendation">每日简报</button></section>'
    + '<div class="schedule_empty"><h2>还没有自动化任务，在会话中创建的任务会显示在这里</h2></div>'
    + '<span class="schedule_rowSummary"><span class="schedule_metadata">每周一到周五，每天上午十点</span></span>'
    + '<h2 class="schedule_readonlyName">每天汇总项目更新与待办事项</h2>'
    + '<div class="schedule_nextRun"><p>下次运行：2026年10月3日 上午10点</p></div>'
  document.body.append(page)
  const dispose = applyDrawerSelection()
  try {
    for (const element of page.querySelectorAll('h1,h2,.schedule_pageHeading button,.schedule_rowSummary,.schedule_metadata,.schedule_nextRun p')) {
      expect(getComputedStyle(element).whiteSpace).toBe('nowrap')
    }
    expect(getComputedStyle(page.querySelector('.schedule_recommendation')!).whiteSpace).toBe('normal')
    expect(getComputedStyle(page.querySelector('.schedule_pageHeading')!).overflowX).toBe('auto')
    expect(getComputedStyle(page.querySelector('.schedule_rowSummary')!).overflowX).toBe('auto')
    expect(getComputedStyle(page.querySelector('.schedule_empty')!).overflowX).toBe('auto')
  } finally { dispose(); page.remove() }
})

it.each([0, 3, 5, 6, 11])('limits Git changes to five visible rows without removing files (count: %s)', (count) => {
  const host = document.createElement('style')
  host.textContent = '.git_gitSectionBody{max-height:160px;overflow-y:auto;overflow-x:hidden}'
    + '.git_gitSectionBodyChanges{max-height:320px}'
    + '.git_gitSectionBodyHistory{max-height:none}'
    + '.git_gitRow{min-height:34px}'
  document.head.append(host)
  const root = document.createElement('div')
  root.innerHTML = '<div data-scroll-key="changes" class="git_gitSectionBody git_gitSectionBodyChanges">'
    + '<div class="git_gitScrollClip"><div class="git_gitScrollContent">'
    + Array.from({ length: count }, (_, i) => `<div class="git_gitRow"><input type="checkbox"><button>文件${i}</button></div>`).join('')
    + '</div></div></div>'
    + '<div data-scroll-key="stash" class="git_gitSectionBody"></div>'
    + '<div data-scroll-key="history" class="git_gitSectionBody git_gitSectionBodyHistory"></div>'
  document.body.append(root)
  const changes = root.firstElementChild!
  const dispose = applyDrawerSelection()
  try {
    expect(getComputedStyle(changes).maxHeight).toBe('170px')
    expect(getComputedStyle(changes).overflowY).toBe('auto')
    expect(changes.querySelectorAll('.git_gitRow')).toHaveLength(count)
    for (const row of changes.querySelectorAll('.git_gitRow')) {
      expect(getComputedStyle(row).minHeight).toBe('34px')
      expect(getComputedStyle(row).display).not.toBe('none')
    }
    const lastCheck = changes.querySelector<HTMLInputElement>('.git_gitRow:last-child input')
    lastCheck?.click()
    if (lastCheck) expect(lastCheck.checked).toBe(true)
    expect(getComputedStyle(root.querySelector('[data-scroll-key="stash"]')!).maxHeight).toBe('160px')
    expect(getComputedStyle(root.querySelector('[data-scroll-key="history"]')!).maxHeight).toBe('none')
    dispose()
    expect(getComputedStyle(changes).maxHeight).toBe('320px')
  } finally { dispose(); host.remove(); root.remove() }
})

it('keeps git history compact and makes long detail text wrap inside the dialog', () => {
  const host = document.createElement('style')
  host.textContent = '.git_gitSectionBodyHistory{overflow-x:hidden}'
    + '.git_gitLogRef{flex:0 1 auto;max-width:96px;text-overflow:ellipsis}'
  const root = document.createElement('div')
  root.innerHTML = '<div data-scroll-key="history" class="git_gitSectionBodyHistory">'
    + '<span class="git_gitLogRef">dsh-remote-control-01</span></div>'
    + '<dialog data-remote-control-git-details><h2>提交详情</h2><dl><dt>完整哈希</dt><dd>abcdef</dd></dl><button>关闭</button></dialog>'
  document.head.append(host)
  document.body.append(root)
  const dispose = applyDrawerSelection()
  try {
    expect(getComputedStyle(root.firstElementChild!).overflowX).toBe('hidden')
    expect(getComputedStyle(root.querySelector('.git_gitLogRef')!).maxWidth).toBe('96px')
    expect(getComputedStyle(root.querySelector('dd')!).overflowWrap).toBe('anywhere')
    expect(getComputedStyle(root.querySelector('dd')!).whiteSpace).toBe('pre-wrap')
    expect(getComputedStyle(root.querySelector('dialog button')!).minHeight).toBe('44px')
  } finally { dispose(); host.remove(); root.remove() }
})

it('stacks delegation and discussion controls with phone-sized touch targets', () => {
  const dispose = applyDrawerSelection()
  const phone = sheet()?.textContent ?? ''
  dispose()
  const mode = '.hp-delegate[data-hp-mode]'
  expect(phone).toContain(`${mode}{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));`)
  expect(phone).toContain(`${mode} > .hp-delegate-exit{grid-column:2;grid-row:1;justify-self:end;margin:0;width:36px;height:36px;position:sticky;top:-8px;z-index:1;background:var(--dsw-specific-input-major)}`)
  expect(phone).toContain(`${mode} > .hp-delegate-harness,${mode} > .hp-anchor{grid-column:1 / -1;min-width:0}`)
  expect(phone).toContain(`${mode} .hp-delegate-harness button{flex:1;justify-content:center;height:36px;`)
  expect(phone).toContain(`${mode} .hp-chip{width:100%;max-width:100%;height:36px;`)
  expect(phone).toContain(`${mode} .hp-delegate-report{min-width:0;margin-left:0;min-height:44px;padding:0 8px;gap:8px;line-height:18px;font-size:12px;white-space:normal;overflow-wrap:anywhere}`)
  expect(phone).toContain('border:.5px solid var(--dsw-alias-border-l2);border-radius:16px;background:var(--dsw-specific-input-major);')
})

it('keeps mode controls scrollable and model menus inside the visible keyboard viewport', () => {
  const dispose = applyDrawerSelection()
  const phone = sheet()?.textContent ?? ''
  dispose()
  const mode = '.hp-delegate[data-hp-mode]'
  expect(phone).toContain('max-height:min(280px,calc(var(--dsh-remote-keyboard-height,100dvh) * .45));overflow-y:auto;overscroll-behavior-y:contain')
  // A fixed menu escapes the mode bar's scroll clip, even after scrolling to the last option.
  expect(phone).toContain(`${mode} .hp-menu{position:fixed;left:16px;right:16px;`)
  expect(phone).toContain('bottom:var(--dsh-remote-mode-menu-bottom,50px);')
  expect(phone).toContain('background:var(--dsw-alias-bg-layer-2);opacity:1;backdrop-filter:none;-webkit-backdrop-filter:none;')
  expect(phone).toContain('width:auto;min-width:0;max-width:none;max-height:var(--dsh-remote-mode-menu-height,360px) !important}')
  expect(phone).toContain(`${mode} .hp-menu > *{flex-shrink:0}`)
  expect(phone).toContain(`${mode} .hp-menu :is(.hp-option,.hp-cell){min-height:44px}`)
  expect(phone).toContain(`${mode} .hp-option-hint,${mode} .hp-error{overflow-wrap:anywhere}`)
})

it('positions a newly opened task menu above its button and cleans up tracking', async () => {
  const viewport = Object.getOwnPropertyDescriptor(window, 'visualViewport')
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: {
    offsetTop: 20, addEventListener() {}, removeEventListener() {},
  } })
  const root = document.createElement('div')
  root.className = 'hp-delegate'
  root.dataset.hpMode = 'delegate'
  document.body.append(root)
  const dispose = applyDrawerSelection()
  const menu = document.createElement('div')
  menu.className = 'hp-menu'
  const button = document.createElement('button')
  button.className = 'hp-chip'
  let top = 420
  Object.defineProperty(button, 'getBoundingClientRect', { value: () => ({ top }) })
  const anchor = document.createElement('div')
  anchor.className = 'hp-anchor'
  anchor.append(button, menu)
  const settle = () => new Promise(resolve => setTimeout(resolve, 40))
  try {
    root.append(anchor)
    await settle()
    expect(menu.style.getPropertyValue('--dsh-remote-mode-menu-bottom')).toBe(`${window.innerHeight - top + 8}px`)
    expect(menu.style.getPropertyValue('--dsh-remote-mode-menu-height')).toBe('360px')
    top = 300
    root.dispatchEvent(new Event('scroll'))
    await settle()
    expect(menu.style.getPropertyValue('--dsh-remote-mode-menu-bottom')).toBe(`${window.innerHeight - top + 8}px`)
    expect(menu.style.getPropertyValue('--dsh-remote-mode-menu-height')).toBe('264px')
    top = 260
    window.dispatchEvent(new Event('resize'))
    await settle()
    expect(menu.style.getPropertyValue('--dsh-remote-mode-menu-height')).toBe('224px')
    top = 10
    root.dispatchEvent(new Event('scroll'))
    await settle()
    expect(menu.style.getPropertyValue('--dsh-remote-mode-menu-bottom')).toBe(`${window.innerHeight - 80 + 8}px`)
    expect(menu.style.getPropertyValue('--dsh-remote-mode-menu-height')).toBe('44px')
    dispose()
    expect(menu.style.getPropertyValue('--dsh-remote-mode-menu-bottom')).toBe('')
    expect(menu.style.getPropertyValue('--dsh-remote-mode-menu-height')).toBe('')
    root.dispatchEvent(new Event('scroll'))
    await settle()
    expect(menu.style.getPropertyValue('--dsh-remote-mode-menu-bottom')).toBe('')
  } finally {
    dispose()
    root.remove()
    if (viewport) Object.defineProperty(window, 'visualViewport', viewport)
    else Reflect.deleteProperty(window, 'visualViewport')
  }
})

it('overrides the native drawer width and mask after client reloads', () => {
  const dispose = applyDrawerSelection()
  try {
    const text = sheet()!.textContent!
    expect(text).toContain('[data-sidebar-drawer] [class*="_sidebarCol"]{width:min(84vw,320px) !important}')
    expect(text).toContain('[data-sidebar-drawer] [data-sidebar-mask]{display:none !important}')
    expect(text).toContain('[data-sidebar-drawer]:not([data-sidebar-collapsed]) [data-shell-leading]{display:none !important}')
    expect(text).toContain('[data-sidebar-drawer] [data-shell-leading] [data-sidebar-opener]{display:none !important}')
    expect(text).toContain('[data-sidebar-drawer] [class*="_sidebarCol"]{width:100vw !important}')
  } finally { dispose() }
})

it.each(['proxy', 'reload'] as const)('extends host modal masks across the bottom safe area without overshooting the phone settings sheet (%s)', source => {
  const host = document.createElement('style')
  host.textContent = '.modal_root{position:fixed;inset:0}.modal_mask{position:absolute;top:0;right:0;bottom:0;left:0}'
  const switcher = document.createElement('div')
  switcher.className = 'modal_root'
  switcher.setAttribute('role', 'presentation')
  switcher.innerHTML = '<div class="modal_mask" aria-hidden="true"></div><div role="dialog" aria-label="切换电脑"></div>'
  const settings = document.createElement('div')
  settings.className = 'modal_root'
  settings.setAttribute('role', 'presentation')
  settings.innerHTML = '<div class="modal_mask" aria-hidden="true"></div><div role="dialog" data-shortcut-modal="settings"></div>'
  document.body.append(switcher, settings)
  const proxy = source === 'proxy'
    ? Array.from(new DOMParser().parseFromString(phoneDocument('<head></head>'), 'text/html').querySelectorAll('style')) : []
  document.head.append(...proxy)
  const dispose = source === 'reload' ? applyDrawerSelection() : () => {}
  // Activate the built 1023px and 720px rules in source order, with the host modal sheet arriving afterwards.
  const active = document.createElement('style')
  const rulesFor = (queries: string[]) => Array.from(document.styleSheets).flatMap(s => Array.from(s.cssRules))
    .filter((rule): rule is CSSMediaRule => rule instanceof CSSMediaRule && queries.includes(rule.conditionText))
    .flatMap(rule => Array.from(rule.cssRules, child => child.cssText)).join('')
  active.textContent = rulesFor(['(max-width: 1023px)', '(max-width: 720px)'])
  document.head.append(active, host)
  try {
    expect(getComputedStyle(switcher.querySelector('.modal_mask')!).bottom).toBe('calc(0px - var(--dsh-remote-bottom-clearance,0px))')
    expect(getComputedStyle(settings.querySelector('.modal_mask')!).bottom).toBe('0px')
    // Tablet widths (721–1023px) keep settings centered above the bottom clearance, so its mask extends too.
    active.textContent = rulesFor(['(max-width: 1023px)'])
    expect(getComputedStyle(settings.querySelector('.modal_mask')!).bottom).toBe('calc(0px - var(--dsh-remote-bottom-clearance,0px))')
  } finally {
    dispose(); active.remove(); host.remove(); switcher.remove(); settings.remove()
    for (const node of proxy) node.remove()
  }
})
