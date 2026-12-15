// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { phoneDocument } from '../dist/phone-document.js'
import { applyDrawerSelection } from '../dist/client/drawer-style.js'

it.each(['proxy', 'reload'])('fits the review list and embedded review chat to the phone panel (%s)', source => {
  document.body.innerHTML = '<main class="shell_frame" data-sidebar-drawer><aside class="shell_sidebarCol"></aside>'
    + '<div class="shell_mainPanel" data-global-panel><div data-forge-review-page><div class="forge_page">'
    + '<div data-forge-review-list><div class="forge_listHeader"><h2>代码评审</h2><button>刷新</button><span><button>筛选</button></span></div>'
    + '<div class="forge_search"><span><input></span></div><div class="forge_listBody">'
    + '<section data-forge-review-section><button aria-expanded="true">待我评审</button><button data-forge-review-item>变更</button></section>'
    + '<div role="status" data-forge-review-failure><span>未找到 glab 命令</span><button>前往配置</button></div></div></div>'
    + '<div data-forge-review-detail><header class="forge_detailHeader"><div class="forge_detailBar"><button class="forge_iconButton">代码评审</button></div>'
    + '<div class="forge_tabRow"><button role="tab">对话</button></div></header>'
    + '<div class="forge_chatBar"><span class="forge_chatPrompts"><button>评审这个变更请求</button><button>检出并运行相关测试</button><button>解释失败的检查</button></span>'
    + '<span class="forge_chatActions"><button>新对话</button><button>在主界面打开</button></span></div>'
    + '<div data-forge-review-conversation><div data-content-phase="hero"><div data-conversation-scroll>'
    + '<div class="hero_headline">评审 long-repository-name #3</div>'
    + '<span data-composer-quote><span data-quote-preview-text><span>#3</span> <span class="quote_inlineBody"></span></span></span>'
    + '</div></div></div><button id="unrelated">其他操作</button></div></div></div></div></main>'
  const host = document.createElement('style')
  host.textContent = '.shell_frame[data-sidebar-drawer] .shell_mainPanel[data-global-panel]{padding-top:48px}'
    + '.forge_chatBar,.forge_chatPrompts{display:flex;flex-wrap:wrap}'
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
    expect(style('.forge_iconButton').minWidth).toBe('44px')
    expect(style('[role="tab"]').minHeight).toBe('44px')
    expect(style('.forge_chatBar').flexWrap).toBe('nowrap')
    expect(style('.forge_chatBar').overflowX).toBe('auto')
    for (const group of ['.forge_chatPrompts', '.forge_chatActions']) {
      expect(style(group).flexWrap).toBe('nowrap')
      expect(style(group).flexShrink).toBe('0')
      expect(style(group + ' button').minHeight).toBe('44px')
      expect(style(group + ' button').whiteSpace).toBe('nowrap')
    }
    expect(style('.hero_headline').overflowWrap).toBe('anywhere')
    expect(style('[data-quote-preview-text]').whiteSpace).toBe('pre')
    document.querySelector('.quote_inlineBody')!.textContent = '引用正文'
    expect(style('[data-quote-preview-text]').whiteSpace).not.toBe('pre')
    expect(style('[data-conversation-scroll]').justifyContent).toBe('safe center')
    document.documentElement.setAttribute('data-dsh-remote-keyboard', '')
    expect(style('[data-conversation-scroll]').flexDirection).toBe('column-reverse')
    document.querySelector('[data-content-phase]')!.setAttribute('data-content-phase', 'active')
    expect(style('[data-conversation-scroll]').flexDirection).not.toBe('column-reverse')
    expect(style('#unrelated').height).toBe('28px')
  } finally {
    document.documentElement.removeAttribute('data-dsh-remote-keyboard')
    dispose?.(); phone.remove(); host.remove()
    for (const node of proxy) node.remove()
    document.body.replaceChildren()
  }
})
