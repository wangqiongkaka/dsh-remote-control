/**
 * Phone-only drawer and task-mode styling, injected by the client rather than the proxy.
 *
 * The shell paints the current session and the row under the pointer with one generic hover fill
 * (`--dsw-alias-interactive-bg-hover`), and a touch tap latches that hover — so in the drawer the
 * session you are in looks exactly like the row the finger last landed on. The theme ships a
 * sidebar navigation pair for precisely this: the settings nav paints hover with
 * `--dsw-specific-sidebar-nav-item-hover` and the open cell with `--dsw-specific-sidebar-nav-item-active`.
 *
 * The same latch also costs a tap. A row changes shape on hover — it grows its trailing action
 * strip, drops the timestamp, swaps the folder icon for a chevron — and WebKit reads a tap that
 * first produces such a change as the hover, so opening a session took two taps. On a touch device
 * a session row therefore always wears its hover shape — action strip shown, timestamp and pin
 * marker gone — so a tap changes nothing and the strip needs no hover to reach; search rows keep
 * their resting shape. Project actions stay visible because they hold the button that creates a
 * session in that project.
 *
 * The drawer also groups the list into one outlined card per top-level Workspace, and at phone
 * width (where the proxy opens the drawer full screen) gives its rows touch-sized heights.
 *
 * It lives on the client because it only matters once someone interacts with the list, and the
 * client plugin reloads with the page while the proxy's patch layer is baked into the running host
 * process. The caller owns the phone gate (wide frames and plain local windows keep the shell's own
 * styling); this module only owns the sheet.
 */

import { PHONE_CONVERSATION_HEADER_STYLE, PHONE_HEADER_HEIGHT, PHONE_INSPECTOR_STYLE, PHONE_NATIVE_DRAWER_STYLE, PHONE_DRAWER_BOTTOM_STYLE, PHONE_HERO_COMPOSER_STYLE, PHONE_PLUGIN_STYLE, PHONE_SAFE_AREA_STYLE, PHONE_SIDEBAR_TOOLTIP_STYLE, PHONE_SETTINGS_STYLE, PHONE_SUPERAGENT_STYLE, PHONE_TASK_PAGE_STYLE } from '../narrow-style.ts'
import { DEFAULT_AGENT_BOARD_ROWS, phoneViewport } from '../phone-document.ts'
import { followSettingsSheet } from './settings-sheet.ts'
import { followHeroSummary } from './hero-summary.ts'

/** Attribute on the injected sheet; the proxy's layers use their own attribute names. */
export const DRAWER_STYLE_ATTRIBUTE = 'data-dsh-remote-control-drawer-selection'

/** A top-level Workspace section of the sidebar tree; search results and the flat list have none. */
const CARD = '[class*="_sidebarCol"] [role="tree"] > [class*="_groupSection"]'

/** The expanded drawer's single scrollport; its header and footer stay sticky. */
export const DRAWER_SCROLL_ROOT = '[class*="_frame"]:has([class*="_sidebarCol"]):not([data-sidebar-collapsed]) '
  + '[class*="_sidebarCol"] [class*="_root"]:has(> [class*="_logoRow"])'

/** Share the sticky top row with the shell's existing panel navigation, without moving its DOM. */
export const DRAWER_HEADER = `${DRAWER_SCROLL_ROOT}:has([class*="_panelList"])`

/** Attribute on the Agent board host while its list is folded down to the status tiles on phones. */
export const AGENTS_COLLAPSED_ATTRIBUTE = 'data-dsh-remote-agents-collapsed'

/** The Workspace list scrollport beneath the pinned Agent board and section header. */
export const DRAWER_WORKSPACE_SCROLL = `${DRAWER_HEADER} [class*="_regionArea"] [class*="_listArea"]`

const HEADER_BUTTON = `${DRAWER_HEADER} :is(button[class*="_toggle"],button[class*="_panelRow"])`

/** The task catalog's own root keeps these phone text rules out of other panels. */
const TASKS = '[data-testid="task-manager-page"]'

/** Harness-provider's two task modes share the proxied phone's client stylesheet. */
const TASK_MODE = '.hp-delegate[data-hp-mode]'

/** Keep Git label gestures scoped to the history list, away from worktree and stash rows. */
export const GIT_HISTORY_REF = '[data-scroll-key="history"][class*="_gitSectionBodyHistory"] '
  + '[class*="_gitLogRow"] [class*="_gitLogRef"]'

const GIT_DETAILS = '[data-remote-control-git-details]'

/**
 * The current session's fill, the resting row shape that keeps a tap a tap on a touch device,
 * the Workspace cards, and touch-sized rows at phone width.
 */
// Standalone provider popups lack the host MenuSurface's opaque backing.
const DRAWER_SELECTION_STYLE = '.hp-menu,.hp-panel{background:var(--dsw-alias-bg-layer-2) !important}'
  // Five 34px file rows; the Git panel keeps its native scrolling and all entries.
  + '[data-scroll-key="changes"][class*="_gitSectionBodyChanges"]{max-height:170px !important;overflow-y:auto}'
  + `${GIT_HISTORY_REF}{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}`
  + `${GIT_DETAILS}{box-sizing:border-box;width:min(440px,calc(100vw - 32px));max-width:none;`
  + 'max-height:calc(100dvh - 32px);overflow-y:auto;margin:auto;padding:20px;border-radius:16px;'
  + 'border:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:14px/22px system-ui}'
  + `${GIT_DETAILS}::backdrop{background:rgba(0,0,0,.5)}`
  + `${GIT_DETAILS} h2{margin:0 0 16px;font-size:16px;line-height:24px}`
  + `${GIT_DETAILS} dl{margin:0}`
  + `${GIT_DETAILS} dt{font-size:13px;color:var(--dsw-alias-label-secondary)}`
  + `${GIT_DETAILS} dd{margin:4px 0 16px;white-space:pre-wrap;overflow-wrap:anywhere}`
  + `${GIT_DETAILS} button{width:100%;min-height:44px;border-radius:8px;font:inherit;`
  + 'border:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:inherit}'
  + '[class*="_sessionRow"][aria-selected="true"]'
  + '{background:var(--dsw-specific-sidebar-nav-item-active) !important}'
  + PHONE_SIDEBAR_TOOLTIP_STYLE
  // The Agent card takes New Session's seat; a Workspace row's own New Session button stays.
  + '[class*="_sidebarCol"] button[class*="_newSession"]{display:none !important}'
  // One scrollport lets the Agent card leave room for projects instead of squeezing their list.
  + `${DRAWER_SCROLL_ROOT}{overflow-x:hidden;overflow-y:auto;overscroll-behavior-y:none;scrollbar-width:none;`
  + 'scrollbar-gutter:auto;padding-top:0 !important;padding-bottom:0 !important;'
  + '--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2)}'
  + `${DRAWER_SCROLL_ROOT}::-webkit-scrollbar{display:none}`
  + `${DRAWER_SCROLL_ROOT} > *{flex-shrink:0}`
  // Workspace negative margins reach past the header box; paint over both side insets
  // without widening its grid or shifting the controls.
  + `${DRAWER_SCROLL_ROOT} > [class*="_logoRow"]{position:sticky;top:0;z-index:3;`
  + `height:${PHONE_HEADER_HEIGHT};padding-top:14px;background:var(--dsw-specific-sidebar-fill);`
  + 'box-shadow:var(--dsh-sidebar-inline-padding,12px) 0 0 var(--dsw-specific-sidebar-fill),'
  + 'calc(-1 * var(--dsh-sidebar-inline-padding,12px)) 0 0 var(--dsw-specific-sidebar-fill)}'
  + `${DRAWER_HEADER}{display:grid;grid-template-columns:minmax(40px,1fr) auto 40px;grid-template-rows:${PHONE_HEADER_HEIGHT} auto minmax(0,1fr) auto;column-gap:8px;overflow-y:hidden}`
  // Paint one full-width sticky header; its subgrid leaves the middle track to panel shortcuts.
  + `${DRAWER_HEADER} > [class*="_logoRow"]{grid-column:1 / -1;grid-row:1;display:grid;grid-template-columns:subgrid;`
  + 'gap:8px;min-width:0;box-sizing:border-box;padding:13px 0;margin-bottom:0}'
  // The wordmark shares the space left by pinned panels. Keep the whale at its natural size.
  + `${DRAWER_HEADER} > [class*="_logoRow"] > [class*="_brand"]{grid-column:1;container-type:inline-size;height:40px}`
  // Only the artwork is a New Session target, not the empty stretch before the shortcuts.
  + `${DRAWER_HEADER} button:has(> [class*="_brandIdentity"]){pointer-events:none}`
  + `${DRAWER_HEADER} [class*="_brandIdentity"]{pointer-events:auto;height:40px;padding-inline:8px}`
  + `@container (max-width:175px){${DRAWER_HEADER} [class*="_brandMark"] + [class*="_brandName"]:has(svg){display:none}}`
  + `${DRAWER_HEADER} > [class*="_logoRow"] button[class*="_toggle"]{grid-column:3;position:relative}`
  + `${DRAWER_HEADER} > [class*="_logoRow"] button[class*="_toggle"]::before{content:"";position:absolute;left:-4px;width:1px;height:18px;background:var(--dsw-alias-border-l2)}`
  + `${HEADER_BUTTON}{width:40px;height:40px;min-width:40px;min-height:40px;box-sizing:border-box;`
  + 'flex:none;margin:0;padding:0;display:inline-flex;align-items:center;justify-content:center}'
  + `${HEADER_BUTTON} svg{width:18px;height:18px;flex:none}`
  + `${DRAWER_HEADER} [class*="_panelList"]{grid-column:2;grid-row:1;position:sticky;top:0;z-index:4;`
  + `display:flex;flex-direction:row;align-items:center;align-self:start;gap:8px;height:${PHONE_HEADER_HEIGHT};box-sizing:border-box;`
  + 'min-width:0;overflow-x:auto;scrollbar-width:none;padding:13px 0;margin:0;background:var(--dsw-specific-sidebar-fill)}'
  + `${DRAWER_HEADER} [class*="_panelList"] [class*="_panelTitle"]{display:none}`
  // Installed hosts nest navigation and workspaces in two scroll wrappers; keep one drawer scrollport.
  + `${DRAWER_HEADER} > [class*="_scrollRegion"],${DRAWER_HEADER} > [class*="_scrollRegion"] > [class*="_scrollArea"]{display:contents;container-type:normal}`
  + `${DRAWER_HEADER} [class*="_scrollArea"]::before,${DRAWER_HEADER} [class*="_scrollArea"]::after{display:none}`
  + `${DRAWER_HEADER} [class*="_scrollFade"]{display:none}`
  + `${DRAWER_HEADER} > [class*="_newSessionRow"]{grid-column:1 / -1;grid-row:2;min-width:0;margin:0}`
  // Pin management remains in More. Keep trailing badges out of the icon's centering box.
  + `${DRAWER_HEADER} [class*="_panelEntry"]{flex:none;border-inline:0}`
  + `${DRAWER_HEADER} [class*="_panelTrailing"]{position:absolute;top:0;right:2px;min-width:0}`
  + `${DRAWER_HEADER} [class*="_panelUnpin"]{display:none}`
  // The tablet drawer is capped at 320px. Fit five buttons there and on the narrowest phones.
  + `@media (max-width:343px),(min-width:721px){${DRAWER_HEADER} [class*="_panelList"]{gap:2px}}`
  + `${DRAWER_HEADER} button[class*="_panelRow"]{border-inline:0;color:var(--dsw-alias-label-secondary)}`
  + `${DRAWER_HEADER} button[class*="_panelRow"]:is([aria-current="page"],[aria-expanded="true"],:active){color:var(--dsw-alias-label-primary)}`
  + `${DRAWER_HEADER} [class*="_settingsArea"] [class*="_triggerRow"]{display:flex;align-items:center;gap:8px;`
  + 'width:100%;min-height:44px;box-sizing:border-box;margin:0}'
  // Touch hover can latch after the account menu opens.
  + `${DRAWER_SCROLL_ROOT} [class*="_settingsArea"] button[class*="_trigger"][aria-haspopup="menu"]{background:transparent !important}`
  // harness-provider's Agent card takes the seat New Session leaves.
  + `${DRAWER_HEADER} > [data-hp-agents]{grid-column:1 / -1;grid-row:2;min-width:0}`
  // Keep the Agent board pinned beneath the header; only the Workspace list scrolls and bounces below it.
  + `${DRAWER_HEADER} [class*="_regionArea"]{grid-column:1 / -1;grid-row:3;min-width:0;min-height:0;display:flex;flex-direction:column;overflow:visible}`
  // Menu anchors also use _root; only the container owning the Workspace header may grow.
  + `${DRAWER_HEADER} [class*="_regionArea"] [class*="_root"]:has(> [class*="_sectionHeader"]){flex:1 1 auto;min-height:0;height:auto;max-height:none;overflow:visible}`
  + `${DRAWER_WORKSPACE_SCROLL}{flex:1 1 auto;min-width:0;min-height:0;overflow-x:hidden;overflow-y:auto;overscroll-behavior-y:none;scrollbar-width:none;scrollbar-gutter:auto;padding-bottom:12px}`
  + `${DRAWER_WORKSPACE_SCROLL}::-webkit-scrollbar{display:none}`
  // Keep the title at the left and the three controls aligned with the Workspace cards.
  + `${DRAWER_HEADER} [class*="_sectionHeader"]{justify-content:flex-end;flex-wrap:nowrap;`
  + 'margin-right:calc(2px - var(--dsh-sidebar-inline-padding,12px));'
  + 'padding-right:calc(var(--dsh-sidebar-inline-padding,12px) - var(--dsh-scrollbar-width,5px) - 2px)}'
  + `${DRAWER_HEADER} [class*="_sectionLabel"]{margin-right:auto}`
  + `${DRAWER_HEADER} [class*="_searchSlot"]{margin-left:auto}`
  + `${DRAWER_HEADER} > [class*="_footArea"]{grid-column:1 / -1;grid-row:4}`
  + `${DRAWER_SCROLL_ROOT} > [class*="_footArea"]{position:sticky;bottom:0;z-index:3;margin-top:auto;`
  + 'padding:6px 0 max(32px,env(safe-area-inset-bottom));background:transparent}'
  // Fade above the foot and cover the scrollport's safe-area padding below it without catching taps.
  + `${DRAWER_SCROLL_ROOT} > [class*="_footArea"]::before{content:"";position:absolute;top:-16px;`
  + 'bottom:0;z-index:-1;opacity:.9;'
  + 'left:calc(-1 * var(--dsh-sidebar-inline-padding,12px));right:calc(-1 * var(--dsh-sidebar-inline-padding,12px));'
  + 'background:linear-gradient(to bottom,transparent,var(--dsw-specific-sidebar-fill) 16px);pointer-events:none}'
  + `${DRAWER_SCROLL_ROOT} [class*="_regionArea"] :is([class*="_list"],[class*="_treeBody"])`
  + '{flex:none;overflow:visible;overflow-y:visible;scrollbar-gutter:auto}'
  + `${DRAWER_SCROLL_ROOT} [class*="_regionArea"] [class*="_fade"]{display:none}`
  + `${DRAWER_SCROLL_ROOT} .hp-agents-head,${DRAWER_SCROLL_ROOT} .hp-agents-group h3{display:none}`
  + `${DRAWER_SCROLL_ROOT} .hp-agents-list{max-height:none;overflow:visible}`
  + `${DRAWER_SCROLL_ROOT} .hp-agents-list > *{flex-shrink:0}`
  // Configurable embedded row cap (default 5 rows: N * 48px + 8px padding) with internal scrolling.
  + `${DRAWER_SCROLL_ROOT} .hp-agents-group > div{max-height:calc(var(--dsh-remote-agent-rows,${DEFAULT_AGENT_BOARD_ROWS}) * 48px + 8px);overflow-y:auto}`
  + `${DRAWER_SCROLL_ROOT} [data-hp-agents][${AGENTS_COLLAPSED_ATTRIBUTE}] .hp-agents-list{height:0;max-height:0;margin-top:-6px;opacity:0;overflow:hidden;pointer-events:none;visibility:hidden}`
  + `${DRAWER_SCROLL_ROOT} [data-hp-agents][${AGENTS_COLLAPSED_ATTRIBUTE}] .hp-agents-tile[aria-pressed="true"]{box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l2)}`
  + `${TASKS}{white-space:nowrap}`
  + `${TASKS} :is(h1,h2,h3,button:not([class*="_recommendation"]),[class*="_rowSummary"],[class*="_metadata"],[class*="_nextRun"] p){white-space:nowrap}`
  + `${TASKS} :is([class*="_pageHeading"],[class*="_rowSummary"],[class*="_readonlyName"],[class*="_nextRun"] p,[class*="_empty"]){overflow-x:auto}`
  + `${TASKS} [class*="_pageHeading"] h1{flex:none}`
  + `${TASKS} [class*="_empty"] :is(h2,h3,p){max-width:100%;overflow-x:auto;text-align:left}`
  + '@media (hover: none){'
  // No latched fill behind the finger, on any row of the list.
  + '[class*="_sessionRow"]:hover:not([aria-selected="true"]),'
  + '[class*="_searchResultRow"]:hover:not([aria-selected="true"]),'
  + '[class*="_projectRow"]:hover{background:transparent !important}'
  // No latched layout: session rows always wear their hover shape, search rows their resting one.
  // Project actions include New Session, so keep them visible.
  + '[class*="_sessionRow"] [class*="_rowActions"]{display:inline-flex !important}'
  + '[class*="_sessionRow"] [class*="_time"],[class*="_sessionRow"] [class*="_pinIndicator"]{display:none !important}'
  + '[class*="_searchResultRow"]:hover:not([class*="_menuOpen"]) [class*="_rowActions"]{display:none !important}'
  + '[class*="_projectRow"] [class*="_rowActions"]{display:inline-flex !important}'
  + '[class*="_projectRow"]:hover [class*="_chevron"]{display:none !important}'
  // Preserve the host's flex slot: worktree decorations paint a sized ::before inside it.
  + '[class*="_projectRow"]:hover [class*="_folder"]{display:inline-flex !important}'
  // A Session row is a tap target: no text selection or callout when a finger rests on it.
  + '[class*="_sessionRow"]{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}'
  // With the hover fill gone, the finger needs the answer while it is still down: the pressed fill
  // is what tells a thumb the tap landed, and it is the only feedback a phone row has left.
  + '[class*="_sessionRow"]:active,'
  + '[class*="_searchResultRow"]:active,'
  + '[class*="_projectRow"]:active{background:var(--dsw-alias-interactive-bg-active) !important}'
  + '}'
  // Each top-level Workspace section — its row, Session rows and overflow control — reads as one
  // outlined card. A child Workspace in tree grouping sits inside its parent's section, so it stays
  // an indented row of that card instead of a card within a card.
  + `${CARD}{padding:4px;border-radius:16px;box-shadow:inset 0 0 0 0.5px var(--dsw-alias-border-l3)}`
  + `${CARD} + [class*="_groupSection"]{margin-top:8px !important}`
  + `${CARD} > [class*="_projectRow"] [class*="_title"]{font-weight:600}`
  // dsh-git-sidebar folds Worktree sections under their main checkout; an unfolded main checkout and its
  // Worktrees share one card, closing the 4px gap of that plugin's Worktree list.
  + '[data-git-worktree-open],[data-git-worktree-child]{box-shadow:none !important;'
  + 'border:.5px solid var(--dsw-alias-border-l3);border-bottom:0;box-sizing:border-box}'
  + '[data-git-worktree-open]{border-radius:16px 16px 0 0 !important}'
  // As specific as the card gap above, so they win over it by coming later.
  + `${CARD}[data-git-worktree-child]{margin-top:-4px !important;border-top:0;border-radius:0 !important}`
  + `${CARD}[data-git-worktree-last]{border-bottom:.5px solid var(--dsw-alias-border-l3);border-radius:0 0 16px 16px !important}`
  // At phone width the drawer is the whole screen: rows grow to thumb size, and so does the logo
  // row's collapse control, which is the drawer's only way back there.
  + '@media (max-width: 1023px){' + PHONE_SAFE_AREA_STYLE + PHONE_INSPECTOR_STYLE + PHONE_NATIVE_DRAWER_STYLE + '}'
  + '@media (max-width: 720px){'
  + PHONE_DRAWER_BOTTOM_STYLE
  + PHONE_CONVERSATION_HEADER_STYLE
  + PHONE_HERO_COMPOSER_STYLE
  + PHONE_SETTINGS_STYLE
  + PHONE_PLUGIN_STYLE
  + PHONE_TASK_PAGE_STYLE
  + PHONE_SUPERAGENT_STYLE
  // Client reloads do not replace the proxy HTML; keep live composer layout in this sheet.
  // Installed hosts lack data-composer-dock; the card's dock sibling exists in both versions.
  + '[data-composer-card] ~ [class*="_dock"]{order:-1;padding-top:0 !important;padding-bottom:4px}'
  + '[data-composer-card] ~ [class*="_dock"]:empty{display:none}'
  // The scrollport reserves the shared home-indicator inset.
  + `${DRAWER_SCROLL_ROOT} > [class*="_footArea"]{padding-bottom:0}`
  + `${DRAWER_SCROLL_ROOT} > [class*="_footArea"]::before{bottom:calc(-1 * var(--dsh-remote-bottom-clearance,0px))}`
  // Task modes share one phone layout. A bounded dock leaves room for the draft and transcript
  // when the keyboard opens; full-width model picks cannot push their neighbours off-screen.
  + `${TASK_MODE}{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 8px;align-content:start;`
  + 'padding:8px;font-size:13px;border:.5px solid var(--dsw-alias-border-l2);border-radius:16px;background:var(--dsw-specific-input-major);max-height:min(280px,calc(var(--dsh-remote-keyboard-height,100dvh) * .45));overflow-y:auto;overscroll-behavior-y:contain}'
  + `${TASK_MODE} > strong{grid-column:1 / -1;grid-row:1;display:flex;align-items:center;min-height:36px;padding-right:44px;position:sticky;top:-8px;z-index:1;background:var(--dsw-specific-input-major)}`
  + `${TASK_MODE} > .hp-delegate-exit{grid-column:2;grid-row:1;justify-self:end;margin:0;width:36px;height:36px;position:sticky;top:-8px;z-index:1;background:var(--dsw-specific-input-major)}`
  + `${TASK_MODE} > .hp-delegate-harness,${TASK_MODE} > .hp-anchor{grid-column:1 / -1;min-width:0}`
  + `${TASK_MODE} .hp-delegate-harness button{flex:1;justify-content:center;height:36px;padding:0 6px;white-space:nowrap}`
  + `${TASK_MODE} .hp-chip{width:100%;max-width:100%;height:36px;text-align:left}`
  + `${TASK_MODE} .hp-chip-label{flex:1}`
  + `${TASK_MODE} .hp-chip-effort{flex-shrink:0;max-width:35%}`
  + `${TASK_MODE} .hp-delegate-report{min-width:0;margin-left:0;min-height:44px;padding:0 8px;gap:8px;line-height:18px;font-size:12px;white-space:normal;overflow-wrap:anywhere}`
  + `${TASK_MODE} .hp-delegate-report input{flex:none;width:18px;height:18px}`
  // Fixed menus escape the dock's scroll clip; the client positions them above their own button.
  + `${TASK_MODE} .hp-menu{position:fixed;left:16px;right:16px;`
  + 'bottom:var(--dsh-remote-mode-menu-bottom,50px);'
  + 'background:var(--dsw-alias-bg-layer-2);opacity:1;backdrop-filter:none;-webkit-backdrop-filter:none;'
  + 'border:.5px solid var(--dsw-alias-border-l2);'
  + 'width:auto;min-width:0;max-width:none;max-height:var(--dsh-remote-mode-menu-height,360px) !important}'
  + `${TASK_MODE} .hp-menu > *{flex-shrink:0}`
  + `${TASK_MODE} .hp-menu :is(.hp-option,.hp-cell){min-height:44px}`
  + `${TASK_MODE} .hp-option-hint,${TASK_MODE} .hp-error{overflow-wrap:anywhere}`
  + '[class*="_projectRow"]{height:44px !important}'
  + '[class*="_sessionRow"]{height:40px !important}'
  + '[class*="_sessionOverflowButton"]{height:36px !important}'
  + '[class*="_logoRow"] button[class*="_toggle"]{width:40px !important;height:40px !important}'
  + `${CARD}{padding:2px;border-radius:14px}`
  + `${CARD} + [class*="_groupSection"]{margin-top:6px !important}`
  + `${CARD}[data-git-worktree-child]{margin-top:-2px !important}`
  + '}'

/**
 * Append the drawer selection sheet to the document.
 * @returns a disposer that removes the sheet.
 */
export function applyDrawerSelection(): () => void {
  const viewportMeta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]')
  const originalViewport = viewportMeta?.getAttribute('content')
  const fittedViewport = originalViewport == null ? undefined : phoneViewport(originalViewport)
  if (viewportMeta && fittedViewport !== undefined) viewportMeta.content = fittedViewport
  const style = document.createElement('style')
  style.setAttribute(DRAWER_STYLE_ATTRIBUTE, '')
  style.textContent = DRAWER_SELECTION_STYLE
  document.head.append(style)
  const disposeSettings = followSettingsSheet()
  const disposeHeroSummary = followHeroSummary()
  const selector = `${TASK_MODE} .hp-menu`
  const viewport = window.visualViewport
  let frame = 0
  const position = (): void => {
    frame = 0
    for (const table of document.querySelectorAll<HTMLTableElement>('.dt-page .dt-admission')) {
      const headings = Array.from(table.tHead?.rows[0]?.cells ?? [], cell =>
        Array.from(cell.childNodes, node => node.textContent?.trim()).filter(Boolean).join(' '))
      for (const body of table.tBodies) for (const row of body.rows) {
        for (let index = 1; index < row.cells.length; index++) {
          const label = headings[index]
          if (label) row.cells[index]!.setAttribute('data-dsh-admission-label', label)
        }
      }
    }
    const viewportTop = viewport?.offsetTop ?? 0
    for (const menu of document.querySelectorAll<HTMLElement>(selector)) {
      const button = menu.closest('.hp-anchor')?.querySelector('.hp-chip')
      if (!button) continue
      // Keep an off-screen anchor from carrying the popup out of the visible band during a scroll.
      const top = Math.max(button.getBoundingClientRect().top, viewportTop + 60)
      const height = document.documentElement.clientHeight || window.innerHeight
      menu.style.setProperty('--dsh-remote-mode-menu-bottom', `${height - top + 8}px`)
      menu.style.setProperty('--dsh-remote-mode-menu-height', `${Math.min(360, top - viewportTop - 16)}px`)
    }
  }
  const admissions = document.getElementsByClassName('dt-admission')
  const menus = document.getElementsByClassName('hp-menu')
  const schedule = (): void => {
    if (frame || (admissions.length === 0 && menus.length === 0)) return
    frame = requestAnimationFrame(position)
  }
  const observer = new MutationObserver(schedule)
  observer.observe(document.body, { childList: true, characterData: true, subtree: true })
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
  document.addEventListener('scroll', schedule, { capture: true, passive: true })
  window.addEventListener('resize', schedule)
  viewport?.addEventListener('resize', schedule)
  viewport?.addEventListener('scroll', schedule)
  position()
  return () => {
    disposeSettings()
    disposeHeroSummary()
    if (viewportMeta && originalViewport != null && viewportMeta.content === fittedViewport) viewportMeta.content = originalViewport
    observer.disconnect()
    cancelAnimationFrame(frame)
    document.removeEventListener('scroll', schedule, true)
    window.removeEventListener('resize', schedule)
    viewport?.removeEventListener('resize', schedule)
    viewport?.removeEventListener('scroll', schedule)
    for (const menu of document.querySelectorAll<HTMLElement>(selector)) {
      menu.style.removeProperty('--dsh-remote-mode-menu-bottom')
      menu.style.removeProperty('--dsh-remote-mode-menu-height')
    }
    for (const cell of document.querySelectorAll('[data-dsh-admission-label]')) cell.removeAttribute('data-dsh-admission-label')
    style.remove()
  }
}
