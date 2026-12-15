/**
 * Phone New Session row as one summary capsule over a settings sheet.
 *
 * The host's row (workspace chip, Agent preset seat, worktree branch and checkbox) stays mounted
 * and keeps every control and menu of its own; it is only hidden behind a capsule that reads its
 * labels. Tapping the capsule shows the same row restyled as a sheet over the composer, so each
 * entry still opens the host's own picker. Without this script the row keeps its one-line layout.
 */

import { SUMMARY_HERO } from '../narrow-style.ts'

export const HERO_ROW_ATTRIBUTE = 'data-remote-control-hero-row'
export const HERO_OPEN_ATTRIBUTE = 'data-remote-control-hero-open'
export const HERO_SUMMARY_ATTRIBUTE = 'data-remote-control-hero-summary'

const ROW = `${SUMMARY_HERO} [class*="_composerHero"] > [class*="_heroWorkspaceRow"]`
/** Portaled host popups the sheet's controls open; a tap inside one belongs to the sheet. */
const POPUP = '[role="menu"],[role="listbox"],[role="dialog"],[role="tooltip"],[data-anchor-side]'
const SVG = 'http://www.w3.org/2000/svg'

function icon(path: string, size: number): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('width', String(size))
  svg.setAttribute('height', String(size))
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '1.6')
  svg.setAttribute('aria-hidden', 'true')
  const shape = document.createElementNS(SVG, 'path')
  shape.setAttribute('d', path)
  svg.append(shape)
  return svg
}

const text = (row: Element, selector: string): string => row.querySelector(selector)?.textContent?.trim() ?? ''

/** The capsule's two parts: the workspace, then branch, preset and a requested worktree. */
export function heroSummary(row: Element): { readonly name: string; readonly rest: string } {
  const worktree = row.querySelector<HTMLInputElement>('[data-forge-worktree] input[type="checkbox"]')
  const rest = [
    text(row, '[data-forge-worktree] :is([data-forge-current-branch],[data-forge-base-branch])'),
    text(row, 'button[class*="_seat"] [class*="_seatLabel"]'),
    worktree?.checked === true ? '新建工作树' : '',
  ].filter(Boolean)
  return { name: text(row, '[class*="_workspaceLabel"]'), rest: rest.map(part => `· ${part}`).join(' ') }
}

function attach(row: HTMLElement): () => void {
  const capsule = document.createElement('button')
  capsule.type = 'button'
  capsule.setAttribute(HERO_SUMMARY_ATTRIBUTE, '')
  capsule.setAttribute('aria-haspopup', 'dialog')
  const name = document.createElement('span')
  name.setAttribute('data-part', 'name')
  const rest = document.createElement('span')
  rest.setAttribute('data-part', 'rest')
  const disc = document.createElement('span')
  disc.setAttribute('data-part', 'disc')
  disc.append(icon('M5 6.5 8 9.5 11 6.5', 16))
  capsule.append(icon('M2.5 5.5A1.5 1.5 0 0 1 4 4h3l1.5 1.5H12a1.5 1.5 0 0 1 1.5 1.5v4.5A1.5 1.5 0 0 1 12 13H4a1.5 1.5 0 0 1-1.5-1.5z', 16), name, rest, disc)
  row.before(capsule)
  row.setAttribute(HERO_ROW_ATTRIBUTE, '')
  row.setAttribute('role', 'dialog')
  row.setAttribute('aria-label', '新会话设置')

  const sync = (): void => {
    const summary = heroSummary(row)
    if (name.textContent !== summary.name) name.textContent = summary.name
    if (rest.textContent !== summary.rest) rest.textContent = summary.rest
    capsule.setAttribute('aria-label', `新会话设置：${[summary.name, summary.rest].filter(Boolean).join(' ')}`)
    // The host can open a picker from elsewhere (the inert composer asks for a workspace); its
    // menu anchors to the chip, which must be on screen for the menu to find it.
    if (row.querySelector('[aria-expanded="true"]')) set(true)
  }
  let swallow = false
  function set(open: boolean): void {
    if (row.hasAttribute(HERO_OPEN_ATTRIBUTE) !== open) row.toggleAttribute(HERO_OPEN_ATTRIBUTE, open)
    capsule.setAttribute('aria-expanded', String(open))
  }
  const toggle = (): void => { set(!row.hasAttribute(HERO_OPEN_ATTRIBUTE)) }
  // WebKit may omit click after a tap on blank space. Never suppress the next gesture.
  const reset = (): void => { swallow = false }
  // A tap beside the sheet only closes it; the click under the scrim never reaches the page.
  const down = (event: PointerEvent): void => {
    reset()
    if (!row.hasAttribute(HERO_OPEN_ATTRIBUTE) || !(event.target instanceof Node)) return
    if (row.contains(event.target) || capsule.contains(event.target)) return
    if (event.target instanceof Element && event.target.closest(POPUP)) return
    // An open host menu closes itself on this press; the sheet waits for the next one.
    if (row.querySelector('[aria-expanded="true"]')) return
    swallow = true
    set(false)
  }
  const click = (event: MouseEvent): void => {
    if (!swallow) return
    swallow = false
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  const changes = new MutationObserver(sync)
  changes.observe(row, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'aria-expanded'] })
  row.addEventListener('change', sync)
  capsule.addEventListener('click', toggle)
  document.addEventListener('pointerdown', down, true)
  document.addEventListener('keydown', reset, true)
  document.addEventListener('click', click, true)
  set(false)
  sync()
  return () => {
    changes.disconnect()
    row.removeEventListener('change', sync)
    document.removeEventListener('pointerdown', down, true)
    document.removeEventListener('keydown', reset, true)
    document.removeEventListener('click', click, true)
    capsule.remove()
    for (const attribute of [HERO_ROW_ATTRIBUTE, HERO_OPEN_ATTRIBUTE, 'role', 'aria-label']) row.removeAttribute(attribute)
  }
}

/** The drawer also runs on tablets, but the summary's stylesheet only applies on phones. */
export function followHeroSummary(): () => void {
  const phone = window.matchMedia?.('(max-width: 720px)')
  const rows = new Map<HTMLElement, () => void>()
  const scan = (): void => {
    for (const [row, dispose] of rows) {
      if (row.isConnected && phone?.matches !== false) continue
      dispose()
      rows.delete(row)
    }
    if (phone?.matches === false) return
    for (const row of document.querySelectorAll<HTMLElement>(ROW)) {
      if (!rows.has(row)) rows.set(row, attach(row))
    }
  }
  // Streaming transcripts churn the page; only a hero row arriving or leaving needs a scan.
  const hasRow = (node: Node): boolean => node instanceof Element && (
    node.matches(ROW) || (node.childElementCount > 0 && node.querySelector(ROW) !== null))
  const observer = new MutationObserver((records) => {
    for (const row of rows.keys()) if (!row.isConnected) { scan(); return }
    for (const record of records) {
      for (const node of record.addedNodes) if (hasRow(node)) { scan(); return }
    }
  })
  observer.observe(document.body, { childList: true, subtree: true })
  phone?.addEventListener('change', scan)
  scan()
  return () => {
    phone?.removeEventListener('change', scan)
    observer.disconnect()
    for (const dispose of rows.values()) dispose()
    rows.clear()
  }
}
