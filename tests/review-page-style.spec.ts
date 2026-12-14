// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { phoneDocument } from '../dist/phone-document.js'
import { applyDrawerSelection } from '../dist/client/drawer-style.js'

it.each(['proxy', 'reload'])('fits the review list to the phone panel without restyling detail controls (%s)', source => {
  document.body.innerHTML = '<main class="shell_frame" data-sidebar-drawer><aside class="shell_sidebarCol"></aside>'
    + '<div class="shell_mainPanel" data-global-panel><div data-forge-review-page><div class="forge_page">'
    + '<div data-forge-review-list><div class="forge_listHeader"><h2>代码评审</h2><button>刷新</button><span><button>筛选</button></span></div>'
    + '<div class="forge_search"><span><input></span></div><div class="forge_listBody">'
    + '<section data-forge-review-section><button aria-expanded="true">待我评审</button><button data-forge-review-item>变更</button></section>'
    + '<div role="status" data-forge-review-failure><span>未找到 glab 命令</span><button>前往配置</button></div></div></div>'
    + '<div class="forge_detail"><button>返回</button></div></div></div></div></main>'
  const host = document.createElement('style')
  host.textContent = '.shell_frame[data-sidebar-drawer] .shell_mainPanel[data-global-panel]{padding-top:48px}'
    + '.forge_listHeader{padding:14px 12px 8px 16px}.forge_search > span{height:32px}button{height:28px}'
  const proxy = source === 'proxy'
    ? [...new DOMParser().parseFromString(phoneDocument('<head></head>'), 'text/html').querySelectorAll('style')] : []
  document.head.append(...proxy)
  const dispose = source === 'reload' ? applyDrawerSelection() : undefined
  const phone = document.createElement('style')
  phone.textContent = [...document.styleSheets].flatMap(sheet => [...sheet.cssRules])
    .filter((rule): rule is CSSMediaRule => rule instanceof CSSMediaRule && rule.conditionText === '(max-width: 720px)')
    .flatMap(rule => [...rule.cssRules].map(child => child.cssText)).join('')
  document.head.append(host)
  const style = (selector: string) => getComputedStyle(document.querySelector(selector)!)
  try {
    expect(style('[data-global-panel]').paddingTop).toBe('48px')
    document.head.prepend(phone)
    expect(style('[data-global-panel]').paddingTop).toBe('0px')
    expect(style('.forge_listHeader').height).toBe('66px')
    expect(style('.forge_listHeader h2').fontSize).toBe('17px')
    expect(style('.forge_listHeader span button').width).toBe('44px')
    expect(style('.forge_search').paddingLeft).toBe('16px')
    expect(style('.forge_search > span').height).toBe('44px')
    for (const control of ['[aria-expanded]', '[data-forge-review-item]', '[data-forge-review-failure] button']) {
      expect(style(control).minHeight, control).toBe('44px')
    }
    expect(style('.forge_detail button').height).toBe('28px')
  } finally {
    dispose?.(); phone.remove(); host.remove()
    for (const node of proxy) node.remove()
    document.body.replaceChildren()
  }
})
