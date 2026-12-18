export const PHONE_HEADER_HEIGHT = '66px'

/** The narrow-screen patch layer the proxy injects into every forwarded DSH document. */

/**
 * The shell frame. Message content carries `_frame` classes of its own — a forced height or column
 * template on one of those distorts the transcript — and the shell frame is the only one holding
 * the sidebar column, hidden or not.
 */
const FRAME = '[class*="_frame"]:has([class*="_sidebarCol"])'

/**
 * A document that IS the DSH shell. The proxy forwards embedded pages too — the Hindsight console
 * arrives as its own same-origin HTML document — and locking their `html,body` would take away the
 * scrolling the embedded app relies on. Every rule that assumes the shell is gated on this.
 */
const SHELL_DOC = 'html:has([class*="_sidebarCol"])'

/** The sidebar column as the phone drawer: always while it is open, and closed too while no right panel holds a track. */
const DRAWER = `${FRAME}[data-rightbar-collapsed] [class*="_sidebarCol"],${FRAME}:not([data-sidebar-collapsed]) [class*="_sidebarCol"]`

export const PHONE_INSPECTOR_STYLE = '[data-slot="shell.overlay"] [data-plugin="@deepseek-ai/dsh-experimental-inspector"] button[class*="_launcher"]{display:none !important}'

const HEADER = `${FRAME} header[data-window-drag]:has([data-conversation-header-leading])`

// Keep the right launcher mounted for sidebar swipes. Only the title row scrolls when tools overflow.
export const PHONE_CONVERSATION_HEADER_STYLE = `${HEADER}{padding-inline:8px}`
  + `${HEADER} [class*="_tabs"]{padding-left:8px}`
  + `${HEADER} :is([data-conversation-header-leading],[data-conversation-header-corner]){display:none}`
  + `${HEADER} [class*="_titleRow"]{padding-inline-start:0;gap:4px;overflow-x:auto;scrollbar-width:none}`
  + `${HEADER} [class*="_titleCluster"]{display:contents}`
  + `${HEADER} [class*="_crumbs"]{flex:1 0 88px}`
  + `${HEADER} :is([class*="_headerActions"],[class*="_headerUtilities"]){gap:4px;margin-left:0}`
  + `${HEADER} [class*="_headerUtilities"]:not(:empty){display:flex !important}`
  + `${HEADER} :is([class*="_headerActions"],[class*="_headerUtilities"]) button{min-width:36px;min-height:36px}`

/** Native drawers added in 0.2.2 bring inline widths and a second mask; keep one mobile drawer owner. */
export const PHONE_NATIVE_DRAWER_STYLE = `${FRAME}[data-sidebar-drawer] [class*="_sidebarCol"]{width:min(84vw,320px) !important}`
  + `${FRAME}[data-sidebar-drawer] [data-sidebar-mask]{display:none !important}`
  + `${FRAME}[data-sidebar-drawer] [data-shell-leading] [data-sidebar-opener]{display:none !important}`
  + `${FRAME}[data-sidebar-drawer]:not([data-sidebar-collapsed]) [data-shell-leading]{display:none !important}`
  + `${FRAME}[data-sidebar-drawer][data-sidebar-collapsed] [data-remote-control-scrim]{pointer-events:none}`
  + `${DRAWER}{contain:layout style}`
  + `${FRAME}[data-remote-control-swiping] [class*="_sidebarCol"] > *{opacity:1 !important;transition:none !important}`
  + `${FRAME}[data-remote-control-swiping] [class*="_sidebarCol"],${FRAME}[data-remote-control-swiping] [data-sidebar-right-panel] :is([data-dockkit-host="dock"],[data-dockkit-empty],[data-dockkit-divider]){will-change:transform}`
  + `${FRAME}[data-remote-control-swiping] [data-remote-control-scrim]{will-change:opacity}`
  + `@media (max-width: 720px){${FRAME}[data-sidebar-drawer] [class*="_sidebarCol"]{width:100vw !important}}`

/** WKWebView can autofocus the native drawer before CSS :focus applies; hide its portalled desktop shortcuts. */
export const PHONE_SIDEBAR_TOOLTIP_STYLE = '[class*="_sidebarCol"] [class*="_logoRow"] [role="tooltip"],'
  + 'body:has([class*="_sidebarCol"] [data-sidebar-toggle][data-modal-autofocus]) > [role="tooltip"][data-has-shortcut]{display:none !important}'

/** Keep the safe area inside the scrollport and the hidden collapse buttons mounted for swipes. */
export const PHONE_DRAWER_STYLE = `${DRAWER}{height:calc(var(--dsh-remote-keyboard-height,100dvh) - var(--dsh-remote-top-clearance)) !important}`
  + `${FRAME}:not([data-sidebar-collapsed]) [class*="_sidebarCol"] [class*="_root"]:has(> [class*="_logoRow"]){width:100% !important;`
  + 'padding-bottom:var(--dsh-remote-bottom-clearance) !important}'
  + `${FRAME} [class*="_sidebarCol"] [class*="_logoRow"] button:is([data-sidebar-toggle],[class*="_toggle"]),`
  + `${FRAME} [data-sidebar-right-panel] [data-sidebar-right-toggle]{display:none !important}`

/** The shell's slow duration and in-out curve, which the right panel slides on. */
export const SLOW = 'var(--ds-transition-duration-slow,.3s)'
export const EASE = 'var(--ds-ease-in-out,cubic-bezier(.4,0,.2,1))'
const SLIDE = `transform ${SLOW} ${EASE}`

export const CHAT_HISTORY = ':is([data-chat-history],[class*="_older"])'
const HISTORY = `[data-chat-flow] > ${CHAT_HISTORY}`

/** The main chat scroller; other views own their composer overlay positioning. */
const CHAT_SCROLL = `${FRAME} [data-phase="active"] > [data-conversation-content] > [data-conversation-scroll]:not(:has([data-conversation-composer-overlay]))`

// The conversation.content factory and hero.frame slot can each add display:contents anchors.
const HERO = `${FRAME} [data-phase="hero"] [data-conversation-content]:not([data-conversation-variant="embedded"])`
const REVIEW_HERO = '[data-forge-review-conversation] [data-content-phase="hero"]'
export const SUMMARY_HERO = `:is(${HERO},${REVIEW_HERO})`

// The summary capsule and settings sheet (client/hero-summary.ts). Every rule hangs on the marks
// that script sets, so without it the row keeps the one-line layout above.
const HERO_ROW = `${SUMMARY_HERO} [class*="_heroWorkspaceRow"][data-remote-control-hero-row]`
const SHEET = `${HERO_ROW}[data-remote-control-hero-open]`
const CAPSULE = `${SUMMARY_HERO} [data-remote-control-hero-summary]`
const SHEET_PROJECT = `${SHEET} > button[class*="_workspace"]`
// The preset seat sits in a display:contents slot anchor, so it is no child of the row.
const SHEET_PRESET = `${SHEET} [class*="_menuAnchor"] > button[class*="_seat"]`
const SHEET_BRANCH = `${SHEET} [data-forge-worktree] :is([data-forge-current-branch],[data-forge-base-branch])`
const SHEET_WORKTREE = `${SHEET} [data-forge-worktree] label[class*="_toggle"]`
const SHEET_ITEMS = [SHEET_PROJECT, SHEET_PRESET, SHEET_BRANCH, SHEET_WORKTREE]
const SHEET_SWITCH = `${SHEET_WORKTREE} input[type="checkbox"]`
// The capsule and the sheet wear the composer card's own surface, radius and stroke.
const CARD_SURFACE = 'border-radius:var(--dsw-radius-panel);background:var(--dsw-specific-input-major);'
  + '--dsw-elevation-stroke-color:var(--dsw-alias-border-l2)'

const HERO_SUMMARY_STYLE = `${HERO_ROW}:not([data-remote-control-hero-open]){display:none}`
  // One 22px line in a 48px bar; the pads put the folder over the attach circle and the chevron
  // disc over the send circle.
  + `${CAPSULE}{all:unset;box-sizing:border-box;display:flex;flex:none;align-items:center;gap:6px;align-self:stretch;height:48px;`
  // The card's 28px radius would round a 48px bar into a pill; 16px keeps its straight sides.
  + `margin:4px var(--dsh-composer-side-clearance) 0;padding:0 8px 0 14px;${CARD_SURFACE};border-radius:16px;box-shadow:var(--dsw-elevation-soft);`
  + 'color:var(--dsw-alias-label-primary);font-size:15px;line-height:22px;white-space:nowrap;cursor:pointer;-webkit-tap-highlight-color:transparent}'
  + `${CAPSULE}:focus-visible{outline:2px solid currentColor;outline-offset:2px}`
  + `${CAPSULE} > svg{flex:none}`
  // Short branch and preset names stay readable; a long branch still leaves room for the project.
  + `${CAPSULE} [data-part="name"]{min-width:0;overflow:hidden;text-overflow:ellipsis;font-weight:500}`
  + `${CAPSULE} [data-part="rest"]{flex:none;max-width:55%;overflow:hidden;text-overflow:ellipsis;color:var(--dsw-alias-label-secondary)}`
  + `${CAPSULE} [data-part="disc"]{flex:none;display:flex;align-items:center;justify-content:center;width:34px;height:34px;margin-left:auto;`
  + 'border-radius:17px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}'
  + `${CAPSULE}[aria-expanded="true"] [data-part="disc"] svg{transform:rotate(180deg)}`
  // The host's positioned conversation body anchors the sheet. Keep the centered stack static.
  + `${CAPSULE}[aria-expanded="true"]::before{content:"";position:fixed;inset:0;z-index:19;pointer-events:none;background:rgba(0,0,0,.45)}`
  + `${SHEET}{position:absolute;left:var(--dsh-composer-side-clearance);right:var(--dsh-composer-side-clearance);bottom:0;z-index:20;`
  + 'max-height:100%;overflow-y:auto;overscroll-behavior:contain;'
  + `display:flex;flex-direction:column;align-items:stretch;flex-wrap:nowrap;gap:0;margin:0;padding:8px 14px;box-sizing:border-box;${CARD_SURFACE};`
  + 'box-shadow:var(--dsw-elevation-soft);color:var(--dsw-alias-label-primary);font-size:15px;line-height:22px}'
  + `${SHEET}::before{content:"";order:-2;flex:none;align-self:center;width:36px;height:5px;margin-bottom:10px;border-radius:3px;background:var(--dsw-alias-border-l3)}`
  + `${SHEET}::after{content:"新会话设置";order:-1;padding:4px 4px 8px;font-size:16px;font-weight:600}`
  + `${SHEET} [class*="_heroOptions"],${SHEET} [data-forge-worktree]{display:contents}`
  + `${SHEET} [class*="_menuAnchor"],${SHEET} [data-forge-worktree] > :has([data-forge-base-branch]){display:block;width:100%}`
  + `${SHEET_ITEMS.join(',')}{display:flex;flex:none;align-items:center;gap:12px;box-sizing:border-box;width:100%;max-width:none;min-height:50px;height:auto;`
  + 'margin:0;padding:6px 4px;border:0;border-radius:0;background:none;color:var(--dsw-alias-label-primary);font-size:15px;line-height:22px;text-align:left}'
  + `${[SHEET_PRESET, SHEET_BRANCH, SHEET_WORKTREE].join(',')}{border-top:1px solid var(--dsw-alias-border-l1)}`
  + `${SHEET_ITEMS.map(item => `${item}::before`).join(',')}{flex:none;width:76px;color:var(--dsw-alias-label-secondary);font-size:14px}`
  + `${SHEET_PROJECT}::before{content:"项目"}${SHEET_PRESET}::before{content:"Agent 预设"}`
  + `${SHEET_BRANCH}::before{content:"分支"}${SHEET_WORKTREE}::before{content:"工作树"}`
  + `${SHEET_PROJECT} [class*="_folder"],${SHEET_PRESET} [class*="_seatIcon"],${SHEET_BRANCH} > svg:first-child{display:none}`
  + `${SHEET_ITEMS.slice(0, 3).map(item => `${item} > span`).join(',')}{flex:1 1 auto;min-width:0;padding:0;white-space:normal;overflow-wrap:anywhere}`
  // Rows that open a host picker point right; the plain current-branch tip has no chevron.
  + `${SHEET_ITEMS.slice(0, 3).map(item => `${item} [class*="_chevron"]`).join(',')}{flex:none;width:14px;height:14px;margin-left:auto;`
  + 'transform:rotate(-90deg);color:var(--dsw-alias-label-tertiary)}'
  + `${SHEET_WORKTREE}[data-disabled]{opacity:.5}`
  + `${SHEET_SWITCH}{order:2;appearance:none;-webkit-appearance:none;position:relative;flex:none;width:44px;height:26px;margin:0 0 0 auto;`
  + 'border:0;border-radius:13px;background:var(--dsw-alias-border-l3);cursor:pointer;transition:background .2s}'
  + `${SHEET_SWITCH}::after{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:10px;background:#fff;`
  + 'box-shadow:0 1px 2px rgba(0,0,0,.25);transition:transform .2s}'
  + `${SHEET_SWITCH}:checked{background:#4D6BFE}${SHEET_SWITCH}:checked::after{transform:translateX(18px)}`

/** Keep the stack scrollable from the top when it outgrows the visible area. */
export const PHONE_HERO_COMPOSER_STYLE = `${HERO} [data-conversation-scroll]{justify-content:safe center}`
  + `html[data-dsh-remote-keyboard] ${HERO} [data-conversation-scroll]{justify-content:safe flex-end}`
  + `html[data-dsh-remote-keyboard] ${HERO} [class*="_composerHero"]{padding-bottom:0}`
  // The New Session row keeps one line on a phone: ui-forge stacks its branch chip over the
  // worktree checkbox below 600px, and that pair plus the two leading chips overruns the row.
  // Undo the stack, then buy the ~45px it needs from the row's own padding and the chips' inner
  // spacing rather than from the labels. The leading chips already ellipsize, so a screen narrow
  // enough to exhaust that room still loses text instead of clipping or wrapping.
  + `${HERO} [class*="_heroWorkspaceRow"]{flex-wrap:nowrap;padding:0 10px;gap:2px}`
  + `${HERO} [class*="_heroWorkspaceRow"] :is([class*="_workspace"],[class*="_seat"],[class*="_menuAnchor"]){min-width:0}`
  + `${HERO} [class*="_heroWorkspaceRow"] :is([class*="_workspace"],[class*="_seat"]){padding:0 5px;gap:3px}`
  + `${HERO} [data-forge-worktree]{flex-direction:row !important;align-items:center !important;gap:0 !important}`
  + `${HERO} [data-forge-worktree] > *{padding:0 4px;gap:4px}`
  + `${HERO} [data-composer-input]{min-height:36px !important}`
  + `${HERO} [data-composer-card] [class*="_placeholder"]{display:block;white-space:nowrap}`
  + HERO_SUMMARY_STYLE

/**
 * The composer's button row while it carries a live composer. A running voice activity replaces
 * both host groups (`hidden`) with an expanded panel that owns the row, and none of the strip
 * rules below may touch that state.
 */
const COMPOSER_ROW = '[data-composer-card] > [class*="_row"]:has(> [class*="_tools"]:not([hidden]))'

// List slots add a second display:contents wrapper. Size and move the actual chip in both layouts.
export const COMPOSER_SLOT_CONTENT = ':is([data-slot],[data-slot-item]) > :not([data-slot-item])'

const MODAL = 'body > [role="presentation"]:has(> [role="dialog"])'

const SETTINGS = '[data-shortcut-modal="settings"]'
const SETTINGS_OVERLAY = `:is(body,body > [data-document-portal]) > [role="presentation"]:has(> ${SETTINGS})`
const SETTING_CHOICE = `${SETTINGS} [data-slot="settings.general.item"] [class*="_row"]:has(> [class*="_rowText"] [class*="_desc"]):has([class*="_selector"])`

const PLUGINS = '[data-plugin-panel]'
const PLUGIN_TOOLBAR = `${PLUGINS} [class*="_pageHead"]:not([class*="_pageHeading"]) > [class*="_toolbar"]`
// Install, recovery and uninstall dialogs have no shortcut scope; settings keeps its own sheet.
const PLUGIN_MODAL = `body:has(${PLUGINS}) > [role="presentation"]:has(> [role="dialog"]:not([data-shortcut-modal]))`
const PLUGIN_DIALOG = `${PLUGIN_MODAL} > [role="dialog"]`
const PLUGIN_REGISTRY = 'body:has([data-plugin-panel]) [class*="_registry"]:has(> [class*="_registryOption"])'

/** Shared by fresh proxy documents and client reloads; every rule lives inside the phone query. */
export const PHONE_PLUGIN_STYLE = `html ${PLUGINS}{--plugin-page-inset:12px !important;min-width:0;padding:0 12px 24px;display:grid;grid-template-columns:minmax(0,1fr) auto;align-content:start;align-items:start;gap:16px 8px;scroll-padding-top:${PHONE_HEADER_HEIGHT};overflow-y:auto;scrollbar-width:none;scrollbar-gutter:auto;overscroll-behavior-y:contain}`
  + `${FRAME}[data-sidebar-drawer] [class*="_mainPanel"][data-global-panel]:has(${PLUGINS}){padding-top:0 !important}`
  + `html ${PLUGINS}:has([data-plugin-body]){display:flex;align-items:stretch;gap:16px;padding-bottom:0;overflow-x:clip;overflow-y:clip !important}`
  + `${PLUGINS} > *{min-width:0;flex-shrink:0;grid-column:1 / -1}`
  + `${PLUGINS} [class*="_pageHead"]:not([class*="_pageHeading"]){display:contents}`
  + `${PLUGINS} [class*="_pageHeading"]{display:contents !important}`
  + `${PLUGINS} [class*="_pageTitle"]{position:sticky !important;top:0;z-index:3;grid-column:1;grid-row:1;height:${PHONE_HEADER_HEIGHT} !important;min-height:0 !important;max-height:${PHONE_HEADER_HEIGHT};box-sizing:border-box;overflow:hidden;background:var(--dsw-alias-bg-base);box-shadow:12px 0 0 var(--dsw-alias-bg-base),-12px 0 0 var(--dsw-alias-bg-base);display:flex;align-items:center;margin:0;font-size:17px;line-height:24px}`
  + `${PLUGINS} [class*="_pageIntro"]{grid-column:1;grid-row:2;margin:0;min-width:0;align-self:center;align-items:center;white-space:normal;overflow-wrap:anywhere}`
  + `${PLUGINS} :is([class*="_pageHead"]:not([class*="_pageHeading"]),[class*="_detailTop"],[class*="_moreHead"]){padding-top:0 !important}`
  // Keep a real scroll box for the host lifecycle; only dissolve the header wrappers.
  + `${PLUGINS} [data-plugin-body]{display:grid !important;grid-template-columns:minmax(0,1fr) auto;align-content:start;align-items:start;flex:1 !important;min-height:0;width:100% !important;max-width:none;margin:0 !important;padding:0 0 24px !important;overflow-y:auto !important;scrollbar-width:none;scrollbar-gutter:auto;gap:16px 8px;scroll-padding-top:${PHONE_HEADER_HEIGHT}}`
  + `html ${PLUGINS}::-webkit-scrollbar,${PLUGINS} [data-plugin-body]::-webkit-scrollbar{display:none;width:0;height:0}`
  + `${PLUGINS} [data-plugin-body]:has(> [data-plugin-bar]){grid-template-rows:${PHONE_HEADER_HEIGHT} auto}`
  + `${PLUGINS} [data-plugin-body]:has(> [data-plugin-bar])::before{content:"";grid-column:1 / -1;grid-row:1;height:${PHONE_HEADER_HEIGHT};pointer-events:none}`
  + `${PLUGINS} [data-plugin-body] > :not([data-plugin-bar]):not([class*="_pageTabs"]){grid-column:1 / -1}`
  + `${PLUGINS} [data-plugin-bar]:not([data-measuring]){display:contents !important}`
  + `${PLUGINS} [data-plugin-bar][data-natural] > header{height:auto !important;clip-path:none !important}`
  + `${PLUGINS} [data-plugin-bar][data-natural] [class*="_pageHeading"]{display:contents !important}`
  + `${PLUGINS} [data-plugin-bar][data-natural] [data-plugin-header-part]{inset:auto !important;top:0 !important;width:auto !important;translate:none !important;clip-path:none !important}`
  + `${PLUGINS} [data-plugin-header-part]:not([data-plugin-header-part="title"]):not([data-plugin-header-part="toolbar"]){position:static !important}`
  + `${PLUGINS} [data-plugin-bar][data-natural]::before,${PLUGINS} [data-plugin-bar][data-natural]::after{display:none !important}`
  + `${PLUGINS} [class*="_toolbar"]:not([class*="_toolbarLabel"]):not([hidden]){position:sticky !important;top:0;z-index:4;box-sizing:border-box;height:${PHONE_HEADER_HEIGHT} !important;min-height:0 !important;max-height:${PHONE_HEADER_HEIGHT};background:var(--dsw-alias-bg-base);box-shadow:12px 0 0 var(--dsw-alias-bg-base),-8px 0 0 var(--dsw-alias-bg-base);padding:11px 0;grid-column:2;grid-row:1;flex-wrap:nowrap;flex-basis:auto;align-self:start;gap:8px}`
  // WebKit can lose sticky descendants through contents wrappers; reserve the row and pin only the real header parts.
  + `${PLUGINS} [data-plugin-body] [data-plugin-header-part]:is([data-plugin-header-part="title"],[data-plugin-header-part="toolbar"]){position:fixed !important;top:calc(var(--dsh-remote-top-clearance,0px) + var(--dsh-remote-keyboard-shift,0px)) !important;left:12px !important;right:12px !important}`
  + `${PLUGINS} [data-plugin-body] [data-plugin-header-part="toolbar"][data-plugin-header-part]{left:auto !important}`
  + `${PLUGINS} [class*="_pageTabs"]{position:static;grid-column:2;grid-row:2;justify-self:end;align-self:center;width:auto;margin-top:0;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:none}`
  + `${PLUGINS} [class*="_pageTabList"]{min-width:0;flex-shrink:0;padding:4px;border:0;border-radius:22px;box-shadow:none;background:color-mix(in srgb,var(--dsw-alias-label-primary) 4%,var(--dsw-alias-bg-base))}`
  + `${PLUGINS} [role="tab"]{position:relative;height:36px;min-height:36px;min-width:64px;padding:0 12px;font-size:13px;line-height:20px;white-space:nowrap}`
  + `${PLUGINS} [class*="_pageTabList"] > [class*="_indicator"][aria-hidden="true"]{border:0;border-radius:18px;box-shadow:none;background:color-mix(in srgb,var(--dsw-alias-label-primary) 12%,var(--dsw-alias-bg-base))}`
  + `${PLUGINS} [role="tab"]{border:0;border-radius:18px;box-shadow:none;background:transparent;font-weight:400;color:var(--dsw-alias-label-secondary)}`
  + `${PLUGINS} [role="tab"][aria-selected="true"]{font-weight:600;color:var(--dsw-alias-label-primary)}`
  // Compact controls retain a 44px hit area inside the unchanged 66px header and padded tab list.
  + `${PLUGIN_TOOLBAR} button{position:relative;box-sizing:border-box;width:auto;min-width:36px;height:36px;min-height:36px;padding:0 10px;gap:6px;font-size:13px;line-height:20px}`
  + `${PLUGIN_TOOLBAR} [class*="_addMore"]{width:36px;padding:0}`
  + `${PLUGIN_TOOLBAR} [class*="_addGroup"]{overflow:visible}`
  + `${PLUGIN_TOOLBAR} svg{width:16px;height:16px;flex:none}`
  + `${PLUGIN_TOOLBAR} button::after{content:"";position:absolute;inset:-4px}`
  + `${PLUGINS} [role="tab"]::after{content:"";position:absolute;inset:-4px 0}`
  + `${PLUGINS} [class*="_installedPanel"]{gap:24px}`
  + `${PLUGINS} [class*="_cards"]{gap:8px}`
  + `${PLUGINS} [class*="_cards"] > [class*="_card"]{margin:0;box-shadow:inset 0 0 0 .5px var(--dsw-alias-border-l3)}`
  + `${PLUGINS} [class*="_cardHead"]{gap:10px;padding:12px 8px;align-items:flex-start}`
  + `${PLUGINS} [class*="_cardEnd"]{min-height:48px}`
  + `${PLUGINS} :is([class*="_cardTitle"],[class*="_detailTitle"]){white-space:normal;overflow-wrap:anywhere;overflow:visible}`
  + `${PLUGINS} [class*="_cardDesc"]{display:block;overflow:visible;overflow-wrap:anywhere;-webkit-line-clamp:unset;line-height:20px}`
  + `${PLUGINS} :is([class*="_iconButton"],[class*="_infoButton"],[class*="_moreBack"],[class*="_deleteButton"],[class*="_addMore"]){width:44px;height:44px}`
  + `${PLUGINS} :is([class*="_addPrimary"],[class*="_addButton"],[class*="_groupMore"],[class*="_crumb"],[class*="_rowOpen"]){min-height:44px}`
  // Expand only the hit area: the shared switch's track and thumb retain their native geometry.
  + `${PLUGINS} [role="switch"]::after{content:"";position:absolute;inset:-12px -4px}`
  + `${PLUGINS} [class*="_detailHead"]{margin-top:16px;flex-wrap:wrap}`
  + `${PLUGINS} [class*="_detailActions"]{min-width:0;max-width:100%;flex-wrap:wrap;gap:8px}`
  + `${PLUGINS} [class*="_detailActions"] button:not([role="switch"]){min-height:44px}`
  + `${PLUGINS} [class*="_sectionHead"]{flex-wrap:wrap;gap:4px 8px}`
  + `${PLUGINS} [class*="_partsFilter"]{box-sizing:border-box;width:100%;min-height:44px}`
  + `${PLUGINS} [class*="_rowLine"]{display:grid;grid-template-columns:40px minmax(0,1fr) auto;gap:4px 10px}`
  + `${PLUGINS} [class*="_rowIcon"]{grid-column:1;grid-row:1 / span 2}`
  + `${PLUGINS} [class*="_rowMain"]{grid-column:2;grid-row:1}`
  + `${PLUGINS} [class*="_rowState"]{grid-column:2;grid-row:2;white-space:normal;overflow-wrap:anywhere}`
  + `${PLUGINS} [class*="_rowLine"] > [role="switch"]{grid-column:3;grid-row:1 / span 2}`
  + `${PLUGINS} [class*="_rowFailure"]{margin-left:50px}`
  + `${PLUGIN_MODAL}{align-items:flex-end;padding: max(8px,var(--dsh-remote-top-clearance)) 8px 0 !important}`
  + `${PLUGIN_DIALOG}{width:100%;max-width:none;max-height:100%;gap:12px;padding-bottom:16px;border-radius:20px}`
  + `${PLUGIN_DIALOG} > [class*="_content"]{min-height:0;overflow-y:auto;overscroll-behavior-y:contain}`
  + `${PLUGIN_DIALOG} [class*="_header"]{padding:8px 8px 8px 16px}`
  + `${PLUGIN_DIALOG} :is([class*="_body"],[class*="_description"]){padding-inline:16px;overflow-wrap:anywhere}`
  + `${PLUGIN_DIALOG} [class*="_title"]{overflow-wrap:anywhere}`
  + `${PLUGIN_DIALOG} > [class*="_footer"]{flex-shrink:0;flex-wrap:wrap;padding-inline:16px}`
  + `${PLUGIN_DIALOG} button{min-height:44px}`
  + `${PLUGIN_DIALOG} :is([class*="_close"],[class*="_wizardClose"]){width:44px;height:44px;flex-shrink:0}`
  + `${PLUGIN_DIALOG} input{min-width:0;min-height:44px;box-sizing:border-box}`
  + `${PLUGIN_DIALOG} [class*="_installFooter"]{gap:12px}`
  + `${PLUGIN_DIALOG} [class*="_wizard"]{padding:8px 16px 0}`
  + `${PLUGIN_DIALOG} [class*="_wizardScroll"]{min-height:0;overflow-y:auto;overscroll-behavior-y:contain}`
  + `${PLUGIN_DIALOG} [class*="_wizardFoot"]{flex-direction:column;align-items:stretch}`
  + `${PLUGIN_DIALOG} [class*="_wizardActions"]{flex-wrap:wrap;justify-content:flex-end}`
  + `${PLUGIN_DIALOG} [class*="_registryToggle"]{max-width:100%;height:auto;white-space:normal;overflow-wrap:anywhere}`
  // The host clamps to innerHeight, which stays tall behind the iOS keyboard.
  + `${PLUGIN_REGISTRY}{top:auto !important;left:12px !important;right:12px;width:auto;`
  + 'bottom:calc(100dvh - var(--dsh-remote-keyboard-height,100dvh) - var(--dsh-remote-keyboard-shift,0px) + var(--dsh-remote-bottom-clearance,8px) + 8px);'
  + 'max-height:min(400px,calc(var(--dsh-remote-keyboard-height,100dvh) - var(--dsh-remote-top-clearance,0px) - var(--dsh-remote-bottom-clearance,8px) - 24px));overflow-y:auto;overscroll-behavior-y:contain}'
  + `${PLUGIN_REGISTRY} [class*="_registryOption"]{box-sizing:border-box;min-height:44px}`
  + `${PLUGIN_REGISTRY} [class*="_registryCustomField"]{min-width:0;min-height:44px;box-sizing:border-box;font-size:16px}`

const REVIEW_LIST = '[data-forge-review-list]'
const REVIEW_DETAIL = '[data-forge-review-page] [data-forge-review-detail]'

/** The host scrolls only the list body, so the title and search already stay in view. */
export const PHONE_REVIEW_PAGE_STYLE = `${FRAME}[data-sidebar-drawer] [class*="_mainPanel"][data-global-panel]:has([data-forge-review-page]){padding-top:0 !important}`
  + `[data-forge-review-page] ${REVIEW_LIST}{padding-top:0 !important}`
  + `${REVIEW_LIST} > [class*="_listHeader"]{box-sizing:border-box;flex:none;height:${PHONE_HEADER_HEIGHT};padding:0 16px;gap:4px}`
  + `${REVIEW_LIST} [class*="_listHeader"] h2{font-size:17px;line-height:24px}`
  + `${REVIEW_LIST} [class*="_listHeader"] button{width:44px;height:44px;border-radius:50%}`
  + `${REVIEW_LIST} > [class*="_search"]{padding:0 16px 12px}`
  + `${REVIEW_LIST} > [class*="_search"] > span{height:44px;padding-inline:12px;gap:8px}`
  + `${REVIEW_LIST} > [class*="_search"] input:placeholder-shown{text-overflow:ellipsis}`
  + `${REVIEW_LIST} > [class*="_listBody"]{padding-bottom:24px;scrollbar-width:none;scrollbar-gutter:auto;overscroll-behavior-y:contain}`
  + `${REVIEW_LIST} [data-forge-review-section] > button{font-size:15px;min-height:44px}`
  + `${REVIEW_LIST} [data-forge-review-section] > p{font-size:14px;line-height:21px}`
  + `${REVIEW_LIST} :is([data-forge-review-item],[class*="_openUrl"]){box-sizing:border-box;min-height:44px;font-size:14px}`
  + `${REVIEW_LIST} [data-forge-review-failure]{margin-inline:8px;padding:12px;gap:8px;overflow-wrap:anywhere;font-size:14px;line-height:21px}`
  + `${REVIEW_LIST} [role="status"] button{min-height:44px;font-size:14px}`
  + `${REVIEW_DETAIL} > [class*="_detailHeader"]{padding:4px 8px 0}`
  + `${REVIEW_DETAIL} [class*="_detailBar"]{gap:6px}`
  + `${REVIEW_DETAIL} [class*="_headerActions"]{gap:0}`
  + `${REVIEW_DETAIL} [data-folded] a[class*="_repository"]{flex-basis:44px}`
  + `${REVIEW_DETAIL} [class*="_labelsSlot"]:empty{display:none}`
  + `${REVIEW_DETAIL} [class*="_detailBar"] [class*="_iconButton"],${REVIEW_DETAIL} [data-forge-review-status-toggle]{min-width:44px;min-height:44px}`
  + `${REVIEW_DETAIL} [data-forge-review-status-toggle]{border:0}`
  + `${REVIEW_DETAIL} [class*="_tabRow"]{margin-top:0;padding-left:4px}`
  + `${REVIEW_DETAIL} [class*="_tabRow"] [role="tab"]{flex:none;min-height:44px;padding-inline:5px;gap:4px;white-space:nowrap}`
  + `${REVIEW_DETAIL} [class*="_chat"]:has(> [class*="_chatBar"]){overflow-y:auto}`
  + `${REVIEW_DETAIL} [data-forge-review-conversation]{min-height:148px}`
  + `${REVIEW_DETAIL} [class*="_chatBar"]{flex:none;flex-wrap:nowrap;padding:8px 16px;gap:12px;`
  + 'overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:none;scroll-padding-inline:16px;scroll-snap-type:x proximity;'
  + 'mask-image:linear-gradient(to right,transparent,#000 12px,#000 calc(100% - 12px),transparent)}'
  + `${REVIEW_DETAIL} :is([class*="_chatPrompts"],[class*="_chatActions"]){flex:none;flex-wrap:nowrap}`
  + `${REVIEW_DETAIL} [class*="_chatActions"]{margin-left:auto}`
  + `${REVIEW_DETAIL} [class*="_chatBar"] button{flex:none;min-height:44px;padding-inline:8px;border-radius:var(--dsw-radius-md);font-size:13px;white-space:nowrap;scroll-snap-align:start}`
  // WebKit otherwise counts the space before an empty quote body as overflow and ellipsizes the PR number.
  + '[data-forge-review-conversation] [data-composer-quote] [data-quote-preview-text]:has(> [class*="_inlineBody"]:empty){white-space:pre}'
  + `${REVIEW_HERO} [data-conversation-scroll]{justify-content:safe center}`
  // The empty chat has only the composer seat. Start at its bottom and let tall greetings scroll up.
  + `html[data-dsh-remote-keyboard] ${REVIEW_HERO} [data-conversation-scroll]{flex-direction:column-reverse;justify-content:flex-start}`
  + `${REVIEW_HERO} [class*="_composerHero"]{padding-bottom:0}`
  // The embedded card's width cap adds another 8px to the host's 8px side padding.
  + `${REVIEW_HERO} :is([data-remote-control-hero-summary],[data-remote-control-hero-row]){--dsh-composer-side-clearance:16px}`
  + `${REVIEW_HERO} [class*="_headline"]{font-size:20px;line-height:26px;row-gap:6px;text-align:center;overflow-wrap:anywhere;text-wrap:balance}`

const TASK_PAGE = '[data-testid="task-manager-page"]'
const RECOMMENDATIONS = `${TASK_PAGE} [data-testid="schedule-recommendations"]`

/** Compact only the automation catalog; its editor and run details keep their own layout. */
export const PHONE_TASK_PAGE_STYLE = `${FRAME}[data-sidebar-drawer] [class*="_mainPanel"][data-global-panel]:has(${TASK_PAGE}){padding-top:0 !important}`
  + `${TASK_PAGE} [class*="_pageScroll"]{scroll-padding-top:${PHONE_HEADER_HEIGHT};scrollbar-gutter:auto;overscroll-behavior-y:contain}`
  + `${TASK_PAGE} [class*="_pageContent"]{padding:0 16px 72px}`
  + `${TASK_PAGE} [class*="_pageContent"] [class*="_pageHeading"]{position:sticky;top:0;z-index:3;box-sizing:border-box;height:${PHONE_HEADER_HEIGHT};min-height:min-content;padding:11px 0 !important;margin-bottom:4px;gap:8px;align-items:center;flex-wrap:nowrap;overflow-x:visible;background:var(--dsw-alias-bg-base);box-shadow:16px 0 0 var(--dsw-alias-bg-base),-16px 0 0 var(--dsw-alias-bg-base)}`
  + `${TASK_PAGE} [class*="_pageHeading"] h1{flex:0 1 auto;white-space:normal;overflow-wrap:anywhere;font-size:17px;line-height:24px}`
  + `${TASK_PAGE} [class*="_creationActions"]{gap:8px}`
  + `${TASK_PAGE} [class*="_emptyAction"]{min-width:44px;min-height:44px}`
  + `${TASK_PAGE} [class*="_creationActions"] button{position:relative;box-sizing:border-box;min-width:36px;height:36px;min-height:36px;padding:0 10px;gap:6px;font-size:13px;line-height:20px}`
  + `${TASK_PAGE} [class*="_creationActions"] button[aria-haspopup="menu"]{width:36px;padding:0}`
  + `${TASK_PAGE} [class*="_creationActions"] [class*="_createGroup"]{overflow:visible}`
  + `${TASK_PAGE} [class*="_creationActions"] svg{width:16px;height:16px;flex:none}`
  + `${TASK_PAGE} [class*="_creationActions"] button::after{content:"";position:absolute;inset:-4px 0}`
  + `${TASK_PAGE} [class*="_creationActions"] button[aria-haspopup="menu"]::after{right:-8px}`
  + `${TASK_PAGE} [class*="_filters"]{margin-bottom:12px}`
  + `${TASK_PAGE} [class*="_filterTabs"]{max-width:100%;flex-wrap:nowrap;gap:4px;overflow-x:auto;overscroll-behavior-x:contain}`
  + `${TASK_PAGE} button[class*="_filterTab"]{height:44px;padding-inline:12px;border-radius:22px}`
  + `${TASK_PAGE} [class*="_searchTools"]{--task-search-height:44px;margin-bottom:12px}`
  + `${TASK_PAGE} [class*="_searchField"]{box-sizing:border-box;height:44px;margin-bottom:0}`
  + `${TASK_PAGE} [class*="_searchClear"]{width:44px;height:44px}`
  + `${TASK_PAGE} [class*="_list"] > [class*="_empty"]{padding:24px 0}`
  + `${TASK_PAGE} [class*="_list"] > [class*="_empty"] h2{margin:0;white-space:normal;overflow-wrap:anywhere;text-align:center}`
  + `${TASK_PAGE} [class*="_listWithRecommendations"] > [class*="_empty"]{padding:12px 0 16px}`
  + `${TASK_PAGE} [class*="_listWithRecommendations"] [class*="_emptyIllustration"]{width:64px;margin-bottom:6px}`
  + `${TASK_PAGE} [class*="_listWithRecommendations"] [class*="_emptyAction"]{margin-top:12px}`
  + `${RECOMMENDATIONS} h2{padding:0 4px;font-size:15px;line-height:22px;color:var(--dsw-alias-label-primary)}`
  + `${RECOMMENDATIONS} button{box-sizing:border-box;white-space:normal;overflow-wrap:anywhere;padding:12px 4px;gap:12px}`
  + `${RECOMMENDATIONS} button:active{background:var(--dsw-alias-interactive-bg-active)}`
  // Fit the time beside the title when possible, then give the description a full line.
  + `${RECOMMENDATIONS} [class*="_recommendationContent"]{flex-direction:row;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 8px}`
  + `${RECOMMENDATIONS} [class*="_recommendationDetails"]{display:contents}`
  + `${RECOMMENDATIONS} [class*="_recommendationTitle"]{font-size:15px}`
  + `${RECOMMENDATIONS} [class*="_recommendationWhen"]{margin:0;gap:4px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}`
  + `${RECOMMENDATIONS} [class*="_recommendationDescription"]{order:1;flex-basis:100%;margin:0;font-size:14px;line-height:21px}`

// dsh-superagent appends its sheet after the proxy's at runtime: the `html` prefix out-specifies
// its single-class rules whichever order they land in.
const SA = 'html .dt-page'
const SA_ADMISSION = `${SA} .dt-admission:has([data-dsh-admission-label])`
const SA_MODAL = 'html body > .dt-modal-root[role="presentation"]'

/** dsh-superagent's panel, dialogs and toast; shared by fresh proxy documents and client reloads. */
export const PHONE_SUPERAGENT_STYLE = `${SA}{padding:0 16px;scroll-padding:calc(${PHONE_HEADER_HEIGHT} + 44px) 0 72px;scrollbar-width:none;scrollbar-gutter:auto;overscroll-behavior-y:contain;-webkit-tap-highlight-color:transparent}`
  + `${SA}::-webkit-scrollbar{display:none;width:0;height:0}`
  // Drawer hosts reserve window controls outside global panels; the phone frame already owns its safe area.
  + `${FRAME}[data-sidebar-drawer] [class*="_mainPanel"][data-global-panel]:has(.dt-page){padding-top:0 !important}`
  + `${SA} > .dt-column{display:grid;grid-template-columns:minmax(0,1fr) repeat(3,auto);gap:16px 4px;padding-bottom:24px}`
  + `${SA} > .dt-column > :not(.dt-head){grid-column:1 / -1}`
  // A phone title bar: the page title, then its actions as icon buttons (their text stays the accessible
  // name), and the search on the row below; no desktop window strip to clear.
  + `${SA} .dt-head{display:contents;align-items:center;gap:8px 4px;padding-top:0 !important}`
  + `${SA} .dt-toolbar{display:contents}`
  + `${SA} .dt-head-title{position:sticky;top:0;z-index:3;grid-column:1;grid-row:1;height:${PHONE_HEADER_HEIGHT};display:flex;align-items:center;min-width:0}`
  + `${SA} .dt-head-title::before{content:"";position:absolute;inset:0 auto 0 -16px;width:100vw;background:var(--dsw-alias-bg-base);z-index:-1}`
  + `${SA} .dt-title{font-size:17px;line-height:24px;color:var(--dsw-alias-label-primary)}`
  + `${SA} .dt-head .dt-search{grid-column:1 / -1;grid-row:2;order:0;flex:1 1 100%;width:100%}`
  + `${SA} .dt-head > .dt-toolbar > .dt-btn{position:sticky;top:11px;z-index:4;grid-row:1;align-self:center;flex:none;width:44px;height:44px;min-height:44px;padding:0;gap:0;border:0;border-radius:22px;font-size:0}`
  + `${SA} .dt-head > .dt-toolbar > .dt-btn :is(.dt-btn-icon,svg){width:20px;height:20px}`
  // Stack the two navigation levels below the title; the search still scrolls with the content.
  + `${SA} .dt-tabs{position:sticky;top:${PHONE_HEADER_HEIGHT};height:44px;box-sizing:border-box;z-index:2;margin-inline:-16px;padding-inline:16px !important;`
  + 'background:var(--dsw-alias-bg-base);overscroll-behavior-x:contain;scrollbar-width:none}'
  + `${SA} .dt-tab{height:44px}`
  + `${SA}:has(.dt-settings-nav){scroll-padding-top:calc(${PHONE_HEADER_HEIGHT} + 88px)}`
  + `${SA} .dt-settings{display:block}`
  + `${SA} .dt-settings-nav{position:sticky;top:calc(${PHONE_HEADER_HEIGHT} + 44px);z-index:1;display:flex;flex-direction:row;flex-wrap:nowrap;height:44px;box-sizing:border-box;margin-inline:-16px;padding-inline:16px;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:none;background:var(--dsw-alias-bg-base)}`
  + `${SA} .dt-settings-link{flex:none;white-space:nowrap}`
  + `${SA} .dt-settings-body{margin-top:12px}`
  // Filters slide as one strip instead of wrapping into a second row of pills.
  + `${SA} .dt-filters:not(:has(.dt-search)){flex-wrap:nowrap;overflow-x:auto;margin-inline:-16px;padding-inline:16px;`
  + 'overscroll-behavior-x:contain;scrollbar-width:none}'
  + `${SA} .dt-filters:not(:has(.dt-search)) > *{flex:none}`
  // A ticket's note is what a phone glance is for: let it wrap below the chips instead of ending in an ellipsis.
  + `${SA} .dt-ticket-meta{flex-wrap:wrap;white-space:normal;overflow:visible}`
  + `${SA} .dt-ticket-note{flex:1 1 100%;white-space:normal;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}`
  + `${SA} .dt-row-quote:empty{display:none}`
  // The selected settings tab already names the group.
  + `${SA} .dt-settings-title{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}`
  // Keep each source's conditions together; labels come from the live localized table headings.
  + `${SA_ADMISSION}{display:block}`
  + `${SA_ADMISSION} thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}`
  + `${SA_ADMISSION} tbody{display:block}`
  + `${SA_ADMISSION} tbody tr{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;padding:16px 0;border-top:.5px solid var(--dsw-alias-border-l3)}`
  + `${SA_ADMISSION} td{display:block;min-width:0;padding:0;border:0}`
  + `${SA_ADMISSION} .dt-admission-scope{font-weight:500;overflow-wrap:anywhere}`
  + `${SA_ADMISSION} .dt-admission-scope small{font-weight:400;margin-top:4px}`
  + `${SA_ADMISSION} [data-dsh-admission-label]::before{content:attr(data-dsh-admission-label);display:block;margin-bottom:6px;color:var(--dsw-alias-label-secondary)}`
  + `${SA} .dt-rows-item:not(.dt-rows-expanded):has(> :nth-child(3)){grid-template-columns:minmax(0,1fr) auto;row-gap:8px;padding-block:8px}`
  + `${SA} .dt-rows-item:not(.dt-rows-expanded):has(> :nth-child(3)) > :first-child{grid-column:1 / -1}`
  + `${SA} .dt-rows-item:not(.dt-rows-expanded):has(> :nth-child(3)) > :last-child{grid-column:2;grid-row:2;min-width:44px;min-height:44px}`
  + `${SA} .dt-rows-item > .dt-row-label{white-space:normal;overflow-wrap:anywhere}`
  + `${SA} .dt-rule .dt-disclosure-row{flex-wrap:wrap}`
  + `${SA} .dt-rule .dt-disclosure-title{flex:1;white-space:normal;overflow-wrap:anywhere}`
  + `${SA} .dt-rule-preview{flex:1 1 100%;margin-left:28px;white-space:normal;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}`
  // The prompt list scrolls in its own box so the editor stays near the first screen.
  + `${SA} .dt-prompt-nav{max-height:min(320px,45dvh);overflow-y:auto;overscroll-behavior-y:contain;padding:4px;`
  + 'border:.5px solid var(--dsw-alias-border-l3);border-radius:12px}'
  + `${SA} .dt-prompt-nav .dt-nav-item{justify-content:center}`
  // Touch has no hover: pressed rows and buttons answer with the active fill.
  + `${SA} .dt-row.dt-link:active,html :is(.dt-page,.dt-modal-root) :is(.dt-btn-outline,.dt-btn-ghost,.dt-pill,.dt-nav-item,.dt-settings-link):active:not(:disabled){`
  + 'background:var(--dsw-alias-interactive-bg-active,var(--dsw-alias-interactive-bg-hover))}'
  + 'html :is(.dt-page,.dt-embedded,.dt-modal-root) .dt-btn{min-height:36px;border-radius:18px}'
  + `${SA} .dt-segment{height:38px}`
  + `${SA} .dt-pill{height:36px;padding:0 12px;border-radius:18px}`
  + `${SA} :is(.dt-subtab,.dt-settings-link,.dt-nav-item,.dt-disclosure-row,.dt-more-link){min-height:44px}`
  + `${SA} .dt-settings-link{padding:0 12px}`
  + 'html :is(.dt-page,.dt-embedded) :is(.dt-input,.dt-select){height:44px}'
  // Expand only the hit areas: the switch track and help glyphs keep their own geometry.
  // The prompt list pins its team help glyph absolutely; that one already anchors its hit area.
  + 'html :is(.dt-page,.dt-embedded) :is(.dt-switch,:not(.dt-prompt-team-item) > .dt-info){position:relative}'
  + 'html :is(.dt-page,.dt-embedded) .dt-switch::after{content:"";position:absolute;inset:-12px -4px}'
  + 'html :is(.dt-page,.dt-embedded) .dt-info::after{content:"";position:absolute;inset:-14px}'
  // Dialogs rise from the bottom like the plugin manager's, over a mask that also covers the home-indicator band.
  + `${SA_MODAL}{align-items:flex-end;padding:max(8px,var(--dsh-remote-top-clearance)) 8px 0 !important}`
  + `${SA_MODAL} > .dt-modal-mask{bottom:calc(0px - var(--dsh-remote-bottom-clearance,0px))}`
  + `${SA_MODAL} > .dt-modal{box-sizing:border-box;width:100%;max-width:none;gap:12px;padding-bottom:16px;border-radius:20px}`
  + `${SA_MODAL} .dt-modal-header{padding:8px 8px 0 16px}`
  + `${SA_MODAL} .dt-modal-close{width:44px;height:44px;flex:none}`
  + `${SA_MODAL} :is(.dt-modal-description,.dt-modal-body,.dt-modal-footer){padding-inline:16px;overflow-wrap:anywhere}`
  + `${SA_MODAL} .dt-modal-description{margin-top:-4px}`
  + `${SA_MODAL} .dt-modal-body{overscroll-behavior-y:contain}`
  + `${SA_MODAL} .dt-modal-footer{flex-wrap:wrap}`
  // The glossary's three columns become a term line with the meaning beneath it.
  + 'html .dt-glossary tr{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));column-gap:8px;border-bottom:.5px solid var(--dsw-alias-border-l2)}'
  + 'html .dt-glossary :is(th,td){border-bottom:0;white-space:normal !important;overflow-wrap:anywhere}'
  + 'html .dt-glossary td:nth-child(3){grid-column:1 / -1;padding-top:0;color:var(--dsw-alias-label-secondary)}'
  + 'html .dt-glossary th.dt-glossary-group{grid-column:1 / -1}'
  + 'html .dt-glossary thead th:nth-child(3){display:none}'
  + 'html .dt-toast{top:calc(var(--dsh-remote-top-clearance,0px) + 8px);max-width:calc(100vw - 32px)}'

/** Share the compact settings layout with already-open pages when the client reloads. */
export const PHONE_SETTINGS_STYLE = `${SETTINGS_OVERLAY}{top:var(--dsh-remote-keyboard-shift,0px) !important;height:var(--dsh-remote-keyboard-height,100dvh) !important;bottom:auto !important;align-items:flex-end;box-sizing:border-box;position:fixed !important;background:transparent !important;`
  + 'padding:max(8px,var(--dsh-remote-top-clearance)) 0 0 !important}'
  + `${SETTINGS_OVERLAY} > [class*="_mask"]{bottom:0}`
  + `${SETTINGS_OVERLAY} > ${SETTINGS}{box-sizing:border-box;display:flex !important;flex-direction:column !important;width:100% !important;max-width:none !important;`
  + `height:min(calc(var(--dsh-settings-ratio,.5) * var(--dsh-remote-keyboard-height,100dvh)),100%) !important;padding-bottom:var(--dsh-remote-bottom-clearance);border-radius:24px 24px 0 0;animation:dsh-remote-settings-in ${SLOW} ${EASE}}`
  + `${SETTINGS} > [data-dsh-settings-resize]{display:flex;align-items:center;justify-content:center;flex:none;width:100%;height:44px;padding:0;border:0;background:none;`
  + 'color:var(--dsw-alias-label-tertiary);cursor:ns-resize;touch-action:none;user-select:none}'
  + `${SETTINGS} > [data-dsh-settings-resize]::before{content:"";width:36px;height:4px;border-radius:999px;background:currentColor}`
  + `${SETTINGS}[data-dsh-settings-sheet] [class*="_header"]:has([class*="_close"]){top:44px}`
  + `${SETTINGS} > nav{flex:none;width:auto !important;min-width:0;padding:0 12px 8px !important;gap:8px !important;border-bottom:.5px solid var(--dsw-alias-border-l2)}`
  + `${SETTINGS} [class*="_navTitle"]{box-sizing:border-box;flex:none;min-height:44px;padding:8px 52px 8px 4px !important;font-size:20px;line-height:28px;font-weight:600}`
  + `${SETTINGS} > [class*="_navTitle"]{width:100%;padding-left:16px !important}`
  // The section row is wider than a phone, so it scrolls; fade its edges so a tab resting half
  // outside the viewport reads as "scroll for more" instead of a clipped label. The fade zone is
  // the scroller's own 12px padding (cancelled out of the nav's) — at either end the first and
  // last tabs stop short of it, so only a tab mid-scroll fades.
  + `${SETTINGS} [class*="_navList"]{flex-direction:row !important;flex:none;gap:4px;margin-inline:-12px;padding:0 12px !important;overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;scrollbar-width:none;`
  + 'scroll-snap-type:x proximity;scroll-padding-inline:12px;'
  + 'mask-image:linear-gradient(to right,transparent,#000 12px,#000 calc(100% - 12px),transparent);'
  + '-webkit-mask-image:linear-gradient(to right,transparent,#000 12px,#000 calc(100% - 12px),transparent)}'
  + `${SETTINGS} [class*="_navList"]::-webkit-scrollbar{display:none}`
  + `${SETTINGS} [class*="_navCell"]{flex:none;min-height:44px;height:44px !important;padding:0 10px !important;gap:6px;scroll-snap-align:start}`
  + `${SETTINGS} > [class*="_content"],${SETTINGS} > [class*="_options"]{flex:1;min-width:0;min-height:0}`
  + `${SETTINGS} > [class*="_content"]{overflow:hidden !important;padding-bottom:0}`
  + `${SETTINGS} [class*="_header"]:has([class*="_close"]){position:absolute;top:8px;right:8px;height:44px !important;padding:0 !important;align-items:center;z-index:2}`
  + `${SETTINGS} [class*="_header"] > [class*="_close"]{width:44px;height:44px}`
  + `${SETTINGS} [class*="_options"]{padding:0 16px 16px !important;overscroll-behavior-y:contain;mask-image:none}`
  + `${SETTINGS} [class*="_themeCube"]{flex:1 1 0;min-width:0;padding:12px 4px}`
  + `${SETTINGS} [class*="_rowText"],${SETTINGS} [class*="_settingText"]{padding-right:0 !important;overflow-wrap:anywhere}`
  + `${SETTINGS} button[class*="_selector"],${SETTINGS} button[class*="_button"]{min-height:44px}`
  + `${SETTING_CHOICE}{flex-direction:column;align-items:stretch;gap:10px}`
  + `${SETTING_CHOICE} [class*="_rowText"]{flex:none}`
  + `${SETTING_CHOICE} button[class*="_selector"]{width:100%;justify-content:space-between}`
  + `${SETTINGS} [class*="_setting"]:has(> [class*="_settingText"]){flex-direction:column;align-items:stretch;gap:10px}`
  + `${SETTINGS} [class*="_setting"]:has(> [class*="_settingText"]) button{width:100%;max-width:none}`
  + `${SETTINGS} [class*="_row"]:has(> [class*="_control"] > [class*="_stepper"]){flex-wrap:wrap}`
  + `${SETTINGS} [class*="_row"]:has(> [class*="_control"] > [class*="_stepper"]) > [class*="_rowText"]{flex:1 1 140px}`
  + `${SETTINGS} [class*="_control"]:has(> [class*="_stepper"]){flex:none;margin-left:auto}`
  + `${SETTINGS} [class*="_stepper"]{display:grid;grid-template-columns:44px minmax(28px,1fr) 44px;min-width:116px;height:44px}`
  + `${SETTINGS} [class*="_stepper"] > [class*="_value"]{grid-column:2;grid-row:1}`
  + `${SETTINGS} [class*="_arrows"]{display:contents;position:static;opacity:1}`
  + `${SETTINGS} button[class*="_arrow"]{grid-row:1;width:44px;height:44px;background:transparent}`
  + `${SETTINGS} button[class*="_arrow"]:first-child{grid-column:3}`
  + `${SETTINGS} button[class*="_arrow"]:last-child{grid-column:1}`
  + `${SETTINGS} button[class*="_arrow"] svg{width:14px;height:14px}`
  + `${SETTINGS} button[class*="_expander"]{width:44px;height:44px}`
  + '@keyframes dsh-remote-settings-in{from{transform:translateY(100%)}to{transform:translateY(0)}}'
  + `@media (prefers-reduced-motion: reduce){${SETTINGS}{animation:none !important}}`

/** Fresh proxy documents and client reloads share one safe visible band for every page. */
export const PHONE_SAFE_AREA_STYLE = 'html{--dsh-remote-bottom-clearance:max(8px,env(safe-area-inset-bottom,0px));'
  + '--dsh-remote-top-clearance:env(safe-area-inset-top,0px)}'
  + 'html[data-dsh-remote-keyboard]{--dsh-remote-bottom-clearance:4px}'
  + `${FRAME}{box-sizing:border-box;height:var(--dsh-remote-keyboard-height,100dvh) !important;`
  + 'padding-top:var(--dsh-remote-top-clearance) !important;padding-bottom:var(--dsh-remote-bottom-clearance) !important;'
  + 'padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px)}'
  // The trajectory ledger paints its own surface rather than the page's: while it is all the screen
  // shows, the frame's bottom inset takes that surface too. An open drawer or right panel ends on
  // the same inset in the page's surface, so the inset stays the page's under those.
  + `${FRAME}[data-sidebar-collapsed][data-rightbar-collapsed]:not([data-rightbar-fullscreen]):has([data-conversation-composer-overlay]){`
  + 'background-image:linear-gradient(to top,var(--dsw-alias-bg-layer-1) var(--dsh-remote-bottom-clearance),transparent 0) !important}'
  + `html[data-dsh-remote-keyboard] ${FRAME}{margin-top:var(--dsh-remote-keyboard-shift,0px) !important}`
  + `${FRAME} [data-sidebar-right-panel="fullscreen"]{width:calc(100vw - env(safe-area-inset-left,0px) - env(safe-area-inset-right,0px)) !important}`
  + `${DRAWER},[data-remote-control-scrim]{box-sizing:border-box;top:calc(var(--dsh-remote-keyboard-shift,0px) + var(--dsh-remote-top-clearance)) !important;`
  + 'bottom:auto !important;height:calc(var(--dsh-remote-keyboard-height,100dvh) - var(--dsh-remote-top-clearance) - var(--dsh-remote-bottom-clearance)) !important;'
  + 'padding-left:env(safe-area-inset-left,0px);padding-right:env(safe-area-inset-right,0px)}'
  + '[class*="_root"]:not([class*="_hero"]):has(> [data-composer-card]):has(> [class*="_dock"]){padding-bottom:0 !important}'
  + `${MODAL}{box-sizing:border-box;top:var(--dsh-remote-keyboard-shift,0px) !important;bottom:var(--dsh-remote-bottom-clearance) !important;`
  + 'height:calc(var(--dsh-remote-keyboard-height,100dvh) - var(--dsh-remote-bottom-clearance)) !important;'
  + 'padding-top:max(24px,var(--dsh-remote-top-clearance)) !important;'
  + 'padding-left:max(24px,env(safe-area-inset-left,0px));padding-right:max(24px,env(safe-area-inset-right,0px))}'
  + `${MODAL} > [class*="_mask"]{bottom:calc(0px - var(--dsh-remote-bottom-clearance,0px))}`
  + `${MODAL} > [role="dialog"]{max-height:100%}`
  + `${MODAL} > [role="dialog"] > [class*="_content"]{min-height:0;overflow-y:auto}`
  // Harness approvals put the entire command in the non-shrinking question header.
  + '[data-question-key] > section{max-height:min(520px,calc(var(--dsh-remote-keyboard-height,100dvh) * .6))}'
  + '[data-question-key] > section > header > [class*="_headingBlock"]{'
  + 'max-height:min(160px,calc(var(--dsh-remote-keyboard-height,100dvh) * .25));'
  + 'overflow-y:auto;overflow-wrap:anywhere;overscroll-behavior-y:contain}'
  + '[data-question-key] > section > footer{flex-wrap:wrap}'

/** The DSH shell has no narrow-screen layout, so the proxy lends phones a small patch layer. */
export const NARROW_SCREEN_STYLE = '<style data-dsh-remote-control>'
  + '@media (max-width: 720px){'
  + PHONE_SIDEBAR_TOOLTIP_STYLE
  + PHONE_CONVERSATION_HEADER_STYLE
  + PHONE_HERO_COMPOSER_STYLE
  + PHONE_SETTINGS_STYLE
  + PHONE_PLUGIN_STYLE
  + PHONE_REVIEW_PAGE_STYLE
  + PHONE_TASK_PAGE_STYLE
  + PHONE_SUPERAGENT_STYLE
  // Only the conversation scrollport moves. At its ends, stop a pull from panning the page and
  // carrying the composer and its context meter with the whole shell.
  + `${SHELL_DOC}{overflow:hidden;overscroll-behavior-y:none}`
  + `${SHELL_DOC} body{overflow:hidden;overscroll-behavior-y:none}`
  // The page and browser theme-color share the safe-area surface in both palettes.
  + `${SHELL_DOC} body{--dsw-alias-bg-base:var(--dsw-specific-sidebar-fill) !important;background:var(--dsw-alias-bg-base) !important}`
  // iOS zooms the whole page when a focused field is under 16px.
  + 'input,textarea,select,[contenteditable="true"]{font-size:16px !important}'
  // The placeholder is not an editable element, so it keeps the 15px chat size beside a 16px
  // draft; match them so the hint reads at the size of the text that replaces it.
  + '[data-composer-card] [class*="_placeholder"]{font-size:16px !important}'
  // Column resize handles are pointer affordances a phone cannot use, and their strips sit on
  // content at the frame edges. Class modules ship as `<package hash>_handle`.
  + '[class*="_handle"]{display:none !important}'
  // One button row, and the whole row is the strip that gives way: the round controls at either
  // end (attach, microphone, send) hold still while every chip between them slides. Clip its
  // opaque pinned ends to the card's bottom corners instead of leaving square patches there. The host
  // splits those chips over two groups, so both dissolve into the row and their chips share the
  // one strip — kept as boxes, the model chip would sit fixed beside the send circle and leave
  // the mode and harness chips a fraction of the row. No overscroll either: WebKit's rubber-band
  // translates the whole strip, sticky ends included, so the pinned buttons would slide at its edges.
  + '[data-composer-card] > [class*="_row"]{flex-wrap:nowrap !important;gap:4px !important;'
  + 'border-radius:0 0 var(--dsw-radius-panel) var(--dsw-radius-panel);'
  + 'overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:none;scrollbar-width:none}'
  + '[data-composer-card] > [class*="_row"]::-webkit-scrollbar{display:none}'
  + `${COMPOSER_ROW} > [class*="_tools"],${COMPOSER_ROW} > [class*="_trailing"]{display:contents}`
  // The host spaces row items apart, but its nested mode and model groups keep their own 4px
  // gaps. Dissolve those boxes too so every visible control shares the row's spacing.
  + `${COMPOSER_ROW} > [class*="_tools"] > [class*="_modes"],`
  + `${COMPOSER_ROW} > [class*="_trailing"] > [class*="_standardControls"]{display:contents}`
  // Let the strip scroll before the quota ring can shrink into the adjacent model label.
  + `${COMPOSER_ROW} > [class*="_tools"] > *:not([data-slot]),${COMPOSER_ROW} > [class*="_trailing"] > *:not([data-slot]),`
  + `${COMPOSER_ROW} ${COMPOSER_SLOT_CONTENT}{flex:none}`
  // The left end. The attach button is a 28px circle inside a 28px box, so a chip sliding under it
  // still shows in the four corners the circle leaves clear and in the row's own left pad. The row
  // hands its 8px pads to the two end controls instead: the attach button becomes a 36px box that
  // starts at the card's edge, filled square with the card's own colour, with the host's circle
  // redrawn inside it — a sticky box cannot sit outside its container, so the pad has to come from
  // the button. Handing the pads over also puts the strip's edges exactly under those controls,
  // which is what keeps a sliding glyph out of the pad a scroller would otherwise paint it in.
  + `${COMPOSER_ROW}{padding-left:0 !important;padding-right:0 !important}`
  + `${COMPOSER_ROW} > [class*="_tools"] > [class*="_add"]{position:sticky;left:0;z-index:2;`
  // The host leaves the button's UA side padding in place; zero it so the glyph centres in the circle.
  + 'width:36px;padding:0 0 0 8px;border-radius:0;background:var(--dsw-specific-input-major)}'
  + `${COMPOSER_ROW} > [class*="_tools"] > [class*="_add"]::before{content:"";position:absolute;z-index:-1;`
  + 'inset:0 0 0 8px;border-radius:999px;corner-shape:round;background:var(--dsw-specific-selector)}'
  + `${COMPOSER_ROW} > [class*="_tools"] > [class*="_add"]:hover:not(:disabled)::before{background:var(--dsw-alias-interactive-bg-hover-solid)}`
  // The right end: the microphone and the 34px send circle, each 4px apart, which is what places
  // the pinned tail. A turn in flight adds its own stop circle ahead of the send one.
  + `${COMPOSER_ROW} > [class*="_trailing"] > [class*="_primary"]{position:sticky;right:8px;z-index:2}`
  + `${COMPOSER_ROW} > [class*="_trailing"] > [class*="_primary"]:not(:last-child){right:46px}`
  + `${COMPOSER_ROW} > [class*="_trailing"] > [class*="_activity"]{position:sticky;right:46px;z-index:2}`
  + `${COMPOSER_ROW} > [class*="_trailing"] > [class*="_activity"]:has(~ [class*="_primary"] ~ [class*="_primary"]){right:84px}`
  // That end needs an opaque floor of its own: the send circle dims to `opacity:.4` whenever the
  // draft is empty and the microphone is a bare icon, so neither can hide a chip sliding under it.
  // The cover and its 4px gap must leave 8px in the scroll range for the send button's right
  // inset, or the cover clips the last chip even when the strip is scrolled all the way.
  + `${COMPOSER_ROW}::after{content:"";position:sticky;right:0;z-index:1;align-self:stretch;flex:none;`
  + 'width:74px;margin-left:-70px;background:var(--dsw-specific-input-major)}'
  // A turn in flight widens the tail by one 34px circle and its gap; the floor follows it.
  + `${COMPOSER_ROW}:has(> [class*="_trailing"] > [class*="_primary"] ~ [class*="_primary"])::after{`
  + 'width:112px;margin-left:-108px}'
  // An empty activity slot needs no cover for the 28px microphone and its 4px gap.
  + `${COMPOSER_ROW}:not(:has(> [class*="_trailing"] > [class*="_activity"] button))::after{clip-path:inset(0 0 0 32px)}`
  // The strip scrolls, so every chip shows its whole label: lift harness-provider's own 220px cap,
  // which would otherwise ellipsize a long harness or model name.
  + `${COMPOSER_ROW} [class*="hp-chip"]{max-width:none}`
  // The row is a scroll container, which clips in BOTH axes — and the harness chips' menus and the
  // quota panel pop absolutely-positioned ABOVE the row from inside it, so the clip would swallow
  // them whole. While one is open its anchor stops being the positioning context: the popup then
  // hangs off the card, which the row cannot clip (an absolutely positioned box whose containing
  // block is outside a scroller escapes that scroller's clip), 8px above the row — 50px above the
  // card's bottom, that being the row's own 42px, its 6px bottom pad and the 8px gap. Keeping the
  // row a scroll container also keeps the pinned ends and the strip's position while it is open.
  + `${COMPOSER_ROW}:has([class*="hp-menu"]) [class*="hp-anchor"],`
  + `${COMPOSER_ROW}:has([class*="hp-panel"]) [class*="hp-anchor"]{position:static}`
  + `${COMPOSER_ROW} [class*="hp-menu"],${COMPOSER_ROW} [class*="hp-panel"]{bottom:50px !important}`
  // A plugin seat that groups its own chips (the harness selector with its quota chip) spaces them
  // 12px apart; they share the row's 4px spacing too.
  + '[data-composer-card] > [class*="_row"] [class*="_modes"],[data-composer-card] > [class*="_row"] [class*="_standardControls"],'
  + '[data-composer-card] > [class*="_row"] [class*="hp-root"]{gap:4px !important}'
  // Overlay cards clamp their height against the layout viewport, which stays taller than the
  // visible area while a phone's browser chrome is drawn over it: size them by the dynamic
  // viewport so the tail of a menu is not parked under the toolbar.
  + '[class*="hp-menu"]{max-height:min(360px,calc(100dvh - 180px)) !important}'
  + '[class*="hp-panel"]{max-height:calc(100dvh - 180px) !important;overflow-y:auto}'
  // Host menus (workspace, Agent preset) keep the same 360px cap as the harness menus and scroll
  // past it; their window margin also clears the status bar the page is drawn under.
  + '[class*="_portal"]{--dsh-menu-window-top:max(12px,calc(var(--dsh-remote-top-clearance,0px) + 8px)) !important;'
  + 'max-height:min(360px,calc(100dvh - 24px - var(--dsh-remote-top-clearance,0px))) !important}'
  // Pin the active chat composer to the non-scrolling body and reserve its measured height in
  // the transcript, so scrolling messages never moves the input card or hides the last message.
  // The room is a trailing spacer rather than the scroller's bottom padding: WebKit leaves that
  // padding out of the scroll range while the transcript still fits the scroller, so a short chat
  // (taller than the room above the composer, not yet than the scroller) kept its last lines under it.
  + `${CHAT_SCROLL}{overscroll-behavior-y:none;scrollbar-width:none;scrollbar-gutter:auto}`
  + `${CHAT_SCROLL}::-webkit-scrollbar{display:none}`
  + `${CHAT_SCROLL}::after{content:"";flex:none;height:var(--dsh-composer-height,0px)}`
  + `${HISTORY} > button{position:relative;min-height:44px;align-items:center;border-block:6px solid transparent;background-clip:padding-box;`
  + 'border-radius:var(--dsw-radius-sm,8px) / calc(var(--dsw-radius-sm,8px) + 6px)}'
  + `${HISTORY} > button:enabled::before{content:"";position:absolute;inset-inline-start:-22px;top:calc(50% - 7px);width:14px;height:14px;border-radius:50%;`
  + 'background:conic-gradient(currentColor calc(var(--dsh-pull-progress,0)*1turn),transparent 0);mask:radial-gradient(circle,transparent 4px,#000 5px)}'
  + `${HISTORY}[data-chat-history="loading"] > button::before{--dsh-pull-progress:.75}`
  + '@keyframes dsh-history-spin{to{transform:rotate(1turn)}}'
  + `@media (prefers-reduced-motion:no-preference){${HISTORY}[data-chat-history="loading"] > button::before{animation:dsh-history-spin .8s linear infinite}}`
  // The host insets the transcript 16px inside the composer's own 16px clearance, which leaves a
  // phone's text barely 84% of the screen: line it up with the input card instead. The turn rail
  // lives in that inset and would sit over the text's line ends, so a phone goes without it.
  + `${FRAME} [class*="_scroll"]:has(> [class*="_column"][data-chat-flow]){padding-left:16px !important;padding-right:16px !important}`
  + `${FRAME} [class*="_slot"]:has(+ [class*="_root"] > [class*="_scroll"] > [data-chat-flow]){display:none !important}`
  + `${CHAT_SCROLL} > [data-composer-seat]{position:absolute !important;inset:auto 0 0}`
  // The shell's sticky jump-to-latest control rides the scroller's bottom edge, which the pinned
  // composer covers: lift it by the composer's measured height plus an 8px gap.
  + `${CHAT_SCROLL} [class*="_toBottomSlot"]{bottom:calc(var(--dsh-composer-height,0px) + 8px) !important}`
  // A view that floats the composer over its own content (the trajectory ledger) is one a phone
  // only reads, and the card would cover a third of it: the seat goes, and the view's bottom
  // clearance follows the seat's measured height down to zero.
  + `${FRAME} [data-conversation-scroll]:has([data-conversation-composer-overlay]) > [data-composer-seat]{display:none !important}`
  // Keyboard up (the client patch publishes the visual viewport height): the shell shrinks to it,
  // the clearance the phone's bottom edge needed now belongs to the keyboard, and every overlay
  // card is bounded by the space actually visible above it. The shift is the pan the browser
  // applied to reveal the focused field, which the shell follows to stay inside the visible band.
  + '[data-dsh-remote-keyboard] [class*="hp-menu"],[data-dsh-remote-keyboard] [class*="hp-panel"],'
  + '[data-dsh-remote-keyboard] [class*="_portal"]{max-height:min(360px,calc(var(--dsh-remote-keyboard-height,100dvh) - 140px)) !important}'
  // Harness settings keep the shell's type scale on phones. Layout (switch rows, unit boxes, wrapping
  // Harness choices) comes from dsh-harness-provider itself; overriding it here breaks its full-width lists.
  + '[data-shortcut-modal="settings"] .hp-set{gap:10px}'
  + '[data-shortcut-modal="settings"] .hp-set-page{font-size:20px;line-height:28px}'
  + '[data-shortcut-modal="settings"] .hp-set-intro{font-size:14px;line-height:21px}'
  + '[data-shortcut-modal="settings"] .hp-set-group{margin-top:12px}'
  + '[data-shortcut-modal="settings"] .hp-set-head{margin-bottom:4px;font-size:14px;line-height:20px;letter-spacing:0;color:var(--dsw-alias-label-secondary)}'
  + '[data-shortcut-modal="settings"] .hp-set-row{gap:12px;padding:16px 0}'
  + '[data-shortcut-modal="settings"] .hp-set-title{font-size:16px;line-height:24px;font-weight:500;flex-wrap:wrap}'
  + '[data-shortcut-modal="settings"] .hp-set-hint{font-size:14px;line-height:21px}'
  + '}'
  + '@media (max-width: 1023px){' + PHONE_SAFE_AREA_STYLE + PHONE_INSPECTOR_STYLE + '}</style>'
  // The shell keeps a 56px icon rail whenever it is not a desktop window (AppFrame's collapsedWidth),
  // which a phone cannot spare. Keep the shell's three-track geometry while the right panel is open.
  + '<style data-dsh-remote-control-drawer>'
  + '@media (max-width: 1023px){'
  + PHONE_NATIVE_DRAWER_STYLE
  + `${FRAME}[data-rightbar-collapsed]{grid-template-columns:0 minmax(0,1fr) 0 !important}`
  // The shell auto-places its three columns in order. A fixed drawer leaves that flow, and the
  // conversation would then take the zero-width first track and vanish: pin both to their own.
  + `${FRAME} > [class*="_centerCol"]{grid-column:2;grid-row:1}`
  + `${FRAME} > [data-rightbar-col]{grid-column:3;grid-row:1}`
  // The drawer slides in from the left edge and back out on the right panel's own slide (the shell's
  // slow duration and in-out curve); closed, it parks off-screen and goes hidden once the slide ends,
  // so it takes no taps or tab stops. A frame whose right panel holds a track keeps the shell's own
  // geometry for a closed drawer.
  + `${DRAWER}{position:fixed;top:0;bottom:0;left:0;width:min(84vw,320px);z-index:30}`
  + `${FRAME}[data-rightbar-collapsed][data-sidebar-collapsed] [class*="_sidebarCol"]{transform:translateX(-100%);`
  + `visibility:hidden;transition:${SLIDE},visibility 0s linear ${SLOW}}`
  // The shell swaps the closing sidebar's content for its rail partway through: fade it out with
  // the shell's own 150ms content fade instead of showing rail icons in the sliding panel.
  + `${FRAME}[data-rightbar-collapsed][data-sidebar-collapsed] [class*="_sidebarCol"] > *{opacity:0;transition:opacity .15s}`
  + `${FRAME}:not([data-sidebar-collapsed]) [class*="_sidebarCol"]{transform:none;visibility:visible;transition:${SLIDE}}`
  // The dismissal scrim fills the frame beside the drawer and dims it, fading with the slide; it only
  // takes taps while the drawer is expanded (the client's SidebarDismiss owns the element and its toggle).
  + `[data-remote-control-scrim]{position:fixed;inset:0;z-index:25;background:rgb(0 0 0/.4);opacity:0;pointer-events:none;`
  + `transition:opacity ${SLOW} ${EASE}}`
  + `${FRAME}:not([data-sidebar-collapsed]) [data-remote-control-scrim]{opacity:1;pointer-events:auto}`
  + '@media (prefers-reduced-motion: reduce){'
  + `${FRAME} [class*="_sidebarCol"],${FRAME} [class*="_sidebarCol"] > *,[data-remote-control-scrim]{transition:none !important}`
  + '}'
  + '}'
  // A phone has no room to keep beside the drawer: there the open sidebar takes the whole screen,
  // and the collapse control in the sidebar's own logo row is the way back. The shell sizes the
  // sidebar content inline at the column's track width, which the full column overrides.
  + '@media (max-width: 720px){'
  + `${DRAWER}{width:100vw}`
  + PHONE_DRAWER_STYLE
  + '}</style>'
