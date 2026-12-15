// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { applyDrawerSelection } from '../dist/client/drawer-style.js'
import { phoneDocument } from '../dist/phone-document.js'

let dispose: (() => void) | undefined
afterEach(() => { dispose?.(); dispose = undefined; document.head.replaceChildren(); document.body.replaceChildren() })

const tick = () => new Promise(resolve => setTimeout(resolve, 0))

// The host's New Session stack (ConversationContent, EmptyHero, AgentPresetSeat, WorktreeToggle).
function mount({ options = true, wrapped = false } = {}) {
  const frame = document.createElement('main')
  frame.className = 'AppFrame_frame_x'
  frame.innerHTML = '<aside class="Layout_sidebarCol_x"></aside>'
    + '<div data-phase="hero">'
    + (wrapped ? '<div data-slot-factory="conversation.content" style="display:contents">' : '')
    + '<div data-conversation-content data-content-phase="hero" data-conversation-variant="main">'
    + (wrapped ? '<div data-slot="conversation.hero.frame" style="display:contents"><div data-slot-children="conversation.hero.frame" style="display:contents">' : '')
    + '<div data-conversation-scroll><div data-composer-seat><div class="ConversationRoot_composerStack_x ConversationRoot_composerHero_x">'
    + '<div class="HeroShell_root_x">探索未至之境</div>'
    + '<div class="ConversationRoot_heroWorkspaceRow_x">'
    + '<button type="button" class="EmptyHero_workspace_x" aria-haspopup="menu" aria-expanded="false"><svg class="EmptyHero_folder_x"></svg>'
    + '<span class="EmptyHero_workspaceLabel_x">dsh-remote-control</span><svg class="EmptyHero_chevron_x"></svg></button>'
    // The host renders the preset seat inside its slot's display:contents anchor.
    + '<div data-slot="conversation.hero.agentPreset" style="display:contents">'
    + '<span class="Menu_root_x AgentPresetSeat_menuAnchor_x"><button type="button" class="AgentPresetSeat_seat_x" aria-haspopup="menu" aria-expanded="false">'
    + '<svg class="AgentPresetSeat_seatIcon_x"></svg><span class="AgentPresetSeat_seatLabel_x">标准模式</span><svg class="AgentPresetSeat_chevron_x"></svg></button></span></div>'
    + (options ? '<div class="ConversationRoot_heroOptions_x"><span class="WorktreeToggle_root_x" data-forge-worktree="">'
      + '<button type="button" class="WorktreeToggle_current_x" data-forge-current-branch=""><svg></svg><span class="WorktreeToggle_baseLabel_x">main</span></button>'
      + '<label class="WorktreeToggle_toggle_x"><input type="checkbox" class="WorktreeToggle_checkbox_x">新建工作树</label>'
      + '</span></div>' : '')
    + '</div>'
    + '<div class="InputBar_root_x InputBar_hero_x"><div data-composer-card="">输入框</div></div>'
    + '</div></div></div>' + (wrapped ? '</div></div></div>' : '') + '</div></div>'
  document.body.append(frame)
  const row = frame.querySelector<HTMLElement>('[class*="_heroWorkspaceRow"]')!
  return { frame, row, capsule: () => frame.querySelector<HTMLButtonElement>('[data-remote-control-hero-summary]') }
}

it('summarizes the row in one capsule before it, and follows the host labels', async () => {
  const { row, capsule } = mount()
  dispose = applyDrawerSelection()
  expect(capsule()?.nextElementSibling).toBe(row)
  expect(capsule()?.querySelector('[data-part="name"]')?.textContent).toBe('dsh-remote-control')
  expect(capsule()?.querySelector('[data-part="rest"]')?.textContent).toBe('· main · 标准模式')
  expect(capsule()?.getAttribute('aria-expanded')).toBe('false')

  row.querySelector('[class*="_seatLabel"]')!.textContent = '深度模式'
  await tick()
  expect(capsule()?.querySelector('[data-part="rest"]')?.textContent).toBe('· main · 深度模式')

  const worktree = row.querySelector<HTMLInputElement>('input[type="checkbox"]')!
  worktree.checked = true
  worktree.dispatchEvent(new Event('change', { bubbles: true }))
  expect(capsule()?.querySelector('[data-part="rest"]')?.textContent).toBe('· main · 深度模式 · 新建工作树')
  expect(capsule()?.getAttribute('aria-label')).toBe('新会话设置：dsh-remote-control · main · 深度模式 · 新建工作树')
})

it('leaves out entries the host does not render', () => {
  const { capsule } = mount({ options: false })
  dispose = applyDrawerSelection()
  expect(capsule()?.querySelector('[data-part="rest"]')?.textContent).toBe('· 标准模式')
})

it('opens the sheet from the capsule and closes it on a tap beside it without passing the tap on', () => {
  const { frame, row, capsule } = mount()
  dispose = applyDrawerSelection()
  capsule()!.click()
  expect(row.hasAttribute('data-remote-control-hero-open')).toBe(true)
  expect(capsule()!.getAttribute('aria-expanded')).toBe('true')

  // Taps inside the sheet, or inside a portaled host menu, keep it open.
  row.querySelector('button')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  const menu = document.createElement('div')
  menu.setAttribute('role', 'menu')
  document.body.append(menu)
  menu.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  expect(row.hasAttribute('data-remote-control-hero-open')).toBe(true)

  const beside = frame.querySelector<HTMLElement>('[class*="HeroShell"]')!
  const reached = vi.fn()
  beside.addEventListener('click', reached)
  beside.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  beside.click()
  expect(row.hasAttribute('data-remote-control-hero-open')).toBe(false)
  expect(capsule()!.getAttribute('aria-expanded')).toBe('false')
  expect(reached).not.toHaveBeenCalled()
  beside.click()
  expect(reached).toHaveBeenCalledTimes(1)
})

it.each(['pointerdown', 'keydown'])('allows the next %s after WebKit dismisses without a click', (type) => {
  const { frame, capsule } = mount()
  dispose = applyDrawerSelection()
  capsule()!.click()
  frame.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  expect(capsule()!.getAttribute('aria-expanded')).toBe('false')
  capsule()!.dispatchEvent(type === 'keydown'
    ? new KeyboardEvent(type, { key: 'Enter', bubbles: true })
    : new PointerEvent(type, { bubbles: true }))
  capsule()!.click()
  expect(capsule()!.getAttribute('aria-expanded')).toBe('true')
})

it('lets an open host menu close first, and opens the sheet for a picker the host opens elsewhere', async () => {
  const { frame, row } = mount()
  dispose = applyDrawerSelection()
  const chip = row.querySelector('button')!
  chip.setAttribute('aria-expanded', 'true')
  await tick()
  expect(row.hasAttribute('data-remote-control-hero-open')).toBe(true)

  frame.querySelector('[class*="HeroShell"]')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  expect(row.hasAttribute('data-remote-control-hero-open')).toBe(true)
  chip.setAttribute('aria-expanded', 'false')
  await tick()
  frame.querySelector('[class*="HeroShell"]')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
  expect(row.hasAttribute('data-remote-control-hero-open')).toBe(false)
})

it('removes the capsule with the row, and restores the row when disposed', async () => {
  const first = mount()
  dispose = applyDrawerSelection()
  first.row.remove()
  await tick()
  expect(first.capsule()).toBeNull()

  first.frame.remove()
  const second = mount()
  await tick()
  expect(second.capsule()).not.toBeNull()
  dispose()
  dispose = undefined
  expect(second.capsule()).toBeNull()
  expect(second.row.hasAttribute('data-remote-control-hero-row')).toBe(false)
  expect(second.row.hasAttribute('role')).toBe(false)
})

it('leaves other embedded conversations alone', () => {
  const { frame, capsule } = mount({ wrapped: true })
  frame.querySelector('[data-conversation-content]')!.setAttribute('data-conversation-variant', 'embedded')
  dispose = applyDrawerSelection()
  expect(capsule()).toBeNull()
})

it.each(['proxy', 'client'] as const)('shares the new session capsule and sheet with review chat (%s)', source => {
  const { frame, row, capsule } = mount({ wrapped: true })
  const review = frame.querySelector('[data-phase]')!
  review.removeAttribute('data-phase')
  review.setAttribute('data-forge-review-conversation', 'review')
  review.querySelector('[data-conversation-content]')!.setAttribute('data-conversation-variant', 'embedded')
  activatePhoneStyles(source)
  if (source === 'proxy') dispose = applyDrawerSelection()
  expect(capsule()?.getAttribute('aria-label')).toBe('新会话设置：dsh-remote-control · main · 标准模式')
  expect(getComputedStyle(capsule()!).height).toBe('48px')
  expect(getComputedStyle(capsule()!).getPropertyValue('--dsh-composer-side-clearance')).toBe('16px')
  expect(getComputedStyle(row).display).toBe('none')
  capsule()!.click()
  expect(getComputedStyle(row).bottom).toBe('0px')
  expect(getComputedStyle(row.querySelector('input')!).width).toBe('44px')
  row.querySelector('input')!.click()
  expect(capsule()!.textContent).toContain('· 新建工作树')
})

it('restores the host controls when rotating past phone width and reattaches once on return', () => {
  const media = Object.assign(new EventTarget(), { matches: true })
  vi.stubGlobal('matchMedia', (query: string) => query === '(max-width: 720px)' ? media : undefined)
  try {
    const { frame, row, capsule } = mount({ wrapped: true })
    dispose = applyDrawerSelection()
    capsule()!.click()
    media.matches = false
    media.dispatchEvent(new Event('change'))
    expect(capsule()).toBeNull()
    expect(row.hasAttribute('data-remote-control-hero-open')).toBe(false)
    media.matches = true
    media.dispatchEvent(new Event('change'))
    expect(frame.querySelectorAll('[data-remote-control-hero-summary]')).toHaveLength(1)
    expect(capsule()?.getAttribute('aria-expanded')).toBe('false')
  } finally { vi.unstubAllGlobals() }
})

// jsdom does not apply media queries; activate only the built phone rules.
function activatePhoneStyles(source: 'proxy' | 'client') {
  if (source === 'client') dispose = applyDrawerSelection()
  else {
    const doc = new DOMParser().parseFromString(phoneDocument('<head></head>'), 'text/html')
    document.head.append(...doc.querySelectorAll('style'))
  }
  const phone = document.createElement('style')
  phone.textContent = Array.from(document.styleSheets).flatMap(sheet => Array.from(sheet.cssRules))
    .filter((rule): rule is CSSMediaRule => rule instanceof CSSMediaRule && rule.conditionText === '(max-width: 720px)')
    .flatMap(rule => Array.from(rule.cssRules, child => child.cssText)).join('')
  document.head.append(phone)
}

it.each(['proxy', 'client'] as const)('aligns the new session with the keyboard only while it is open (%s)', source => {
  const { frame } = mount({ wrapped: true })
  const host = document.createElement('style')
  host.textContent = '.ConversationRoot_composerHero_x{padding-bottom:32px}'
  document.head.append(host)
  activatePhoneStyles(source)
  const layout = () => [
    getComputedStyle(frame.querySelector('[data-conversation-scroll]')!).justifyContent,
    getComputedStyle(frame.querySelector('[class*="_composerHero"]')!).paddingBottom,
  ]
  expect(layout()).toEqual(['safe center', '32px'])
  document.documentElement.setAttribute('data-dsh-remote-keyboard', '')
  try {
    expect(layout()).toEqual(['safe flex-end', '0px'])
  } finally { document.documentElement.removeAttribute('data-dsh-remote-keyboard') }
  expect(layout()).toEqual(['safe center', '32px'])
})

it.each([false, true])('hides only a managed row and opens the sheet (slot wrappers: %s)', (wrapped) => {
  // The host positions the non-scrolling conversation body, not the centered composer.
  const host = document.createElement('style')
  host.textContent = '[data-conversation-content]{position:relative}'
  document.head.append(host)
  activatePhoneStyles('proxy')
  const { frame, row, capsule } = mount({ wrapped })
  // Proxy styles alone (no script): the one-line row stays.
  expect(getComputedStyle(row).display).not.toBe('none')
  dispose = applyDrawerSelection()
  expect(getComputedStyle(row).display).toBe('none')
  expect(getComputedStyle(frame.querySelector('[data-composer-seat]')!).position).not.toBe('absolute')
  expect(getComputedStyle(frame.querySelector('[class*="HeroShell"]')!).flexGrow).not.toBe('1')
  row.setAttribute('data-remote-control-hero-open', '')
  const sheet = getComputedStyle(row)
  expect(sheet.display).toBe('flex')
  expect(sheet.flexDirection).toBe('column')
  expect(sheet.position).toBe('absolute')
  expect(sheet.bottom).toBe('0px')
  expect(sheet.maxHeight).toBe('100%')
  let anchor = row.parentElement
  while (anchor && !['relative', 'absolute', 'fixed', 'sticky'].includes(getComputedStyle(anchor).position)) {
    anchor = anchor.parentElement
  }
  expect(anchor).toBe(frame.querySelector('[data-conversation-content]'))
  expect(sheet.overflowY).toBe('auto')
  expect(sheet.left).toBe('var(--dsh-composer-side-clearance)')
  expect(getComputedStyle(row.querySelector('[class*="_heroOptions"]')!).display).toBe('contents')
  expect(getComputedStyle(row.querySelector('input[type="checkbox"]')!).width).toBe('44px')
  expect(getComputedStyle(capsule()!).height).toBe('48px')
  expect(getComputedStyle(capsule()!.querySelector('[data-part="rest"]')!).flexShrink).toBe('0')
  // Every entry, the preset in its slot anchor included, is one labelled sheet row.
  const item = (selector: string) => getComputedStyle(row.querySelector(selector)!)
  for (const selector of ['[class*="_workspace"]', '[class*="_seat"]', '[data-forge-current-branch]']) {
    expect(item(selector).display).toBe('flex')
    expect(item(selector).minHeight).toBe('50px')
  }
  expect(item('[class*="_seatIcon"]').display).toBe('none')
  expect(item('[class*="_workspaceLabel"]').overflowWrap).toBe('anywhere')
  // The scrim is a fixed layer, since a spread shadow is clipped by the scroll body and leaves the
  // safe-area inset undimmed; it lets taps through to the script that closes the sheet.
  expect(sheet.boxShadow).not.toContain('100vmax')
  const scrim = Array.from(document.styleSheets).flatMap(sheet => Array.from(sheet.cssRules))
    .find((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule && rule.selectorText.endsWith('[data-remote-control-hero-summary][aria-expanded="true"]::before'))
  expect(scrim?.style.position).toBe('fixed')
  expect(scrim?.style.pointerEvents).toBe('none')
})

