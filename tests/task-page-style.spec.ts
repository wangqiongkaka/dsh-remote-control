// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { phoneDocument } from '../dist/phone-document.js'
import { applyDrawerSelection } from '../dist/client/drawer-style.js'

it.each(['proxy', 'reload'])('compacts the phone automation catalog without changing details (%s)', source => {
  document.body.innerHTML = '<main class="shell_frame" data-sidebar-drawer><aside class="shell_sidebarCol"></aside>'
    + '<div class="shell_mainPanel" data-global-panel><section data-testid="task-manager-page"><div class="tasks_pageContent">'
    + '<div class="tasks_pageHeading"><h1>自动化任务</h1><div class="tasks_creationActions"><button class="tasks_newButton">新建</button><button class="tasks_menuButton" aria-haspopup="menu" aria-label="更多创建方式">更多</button></div></div>'
    + '<div class="tasks_filters"><div class="tasks_filterTabs"><button class="tasks_filterTab">已开启</button></div></div>'
    + '<div class="tasks_searchTools"><div class="tasks_searchField"><input type="search"></div><button class="tasks_catalogMore">更多</button></div>'
    + '<div class="tasks_list tasks_listWithRecommendations"><div class="tasks_empty"><svg class="tasks_emptyIllustration"></svg>'
    + '<h2>没有已开启的自动化任务</h2><button class="tasks_emptyAction">新建自动化任务</button></div>'
    + '<section data-testid="schedule-recommendations"><h2>推荐</h2><ul class="tasks_recommendationGrid"><li>'
    + '<button class="tasks_recommendation"><span class="tasks_tile"></span><span class="tasks_recommendationContent">'
    + '<span class="tasks_recommendationTitle">每周回顾</span><span class="tasks_recommendationDetails">'
    + '<span class="tasks_recommendationDescription">回顾自己这周在工作区做的事，列出没收尾的事和下周先做什么。</span>'
    + '<span class="tasks_recommendationWhen">周五 16:00</span></span></span></button></li></ul></section></div>'
    + '</div><div class="tasks_detail"><h2>详情</h2></div></section></div></main>'
  const host = document.createElement('style')
  host.textContent = '.shell_frame[data-sidebar-drawer] .shell_mainPanel[data-global-panel]{padding-top:48px}'
    + '[data-platform] .tasks_pageHeading{padding-top:76px}.tasks_pageContent{padding:0 24px 48px}'
    + '.tasks_filterTab{height:28px}.tasks_searchField{height:36px}.tasks_detail{padding:20px}'
    + '.tasks_emptyIllustration{width:110px}.tasks_recommendation{white-space:nowrap}'
    + '.tasks_recommendationContent,.tasks_recommendationDetails{display:flex;flex-direction:column}'
  document.documentElement.setAttribute('data-platform', 'darwin')
  const proxy = source === 'proxy'
    ? [...new DOMParser().parseFromString(phoneDocument('<head></head>'), 'text/html').querySelectorAll('style')] : []
  document.head.append(...proxy)
  const dispose = source === 'reload' ? applyDrawerSelection() : () => {}
  const phone = document.createElement('style')
  phone.textContent = [...document.styleSheets].flatMap(sheet => [...sheet.cssRules])
    .filter((rule): rule is CSSMediaRule => rule instanceof CSSMediaRule && rule.conditionText === '(max-width: 720px)')
    .flatMap(rule => [...rule.cssRules].map(child => child.cssText)).join('')
  document.head.append(phone, host)
  const style = (selector: string) => getComputedStyle(document.querySelector(selector)!)
  try {
    expect(style('[data-global-panel]').paddingTop).toBe('0px')
    expect(style('.tasks_pageHeading').paddingTop).toBe('11px')
    expect(style('.tasks_pageContent').paddingTop).toBe('0px')
    expect(style('.tasks_pageHeading').height).toBe('66px')
    expect(style('.tasks_pageHeading').position).toBe('sticky')
    expect.soft(style('.tasks_pageHeading').overflowX).toBe('visible')
    expect(style('.tasks_pageHeading').top).toBe('0px')
    expect(style('.tasks_pageContent').paddingLeft).toBe('16px')
    expect(style('.tasks_filterTab').height).toBe('44px')
    expect(style('.tasks_searchField').height).toBe('44px')
    expect(style('.tasks_newButton').height).toBe('36px')
    expect(style('.tasks_newButton').minHeight).toBe('36px')
    expect(style('.tasks_newButton').fontSize).toBe('13px')
    expect(style('.tasks_menuButton').minHeight).toBe('36px')
    expect(style('.tasks_menuButton').minWidth).toBe('36px')
    expect(style('.tasks_menuButton').width).toBe('36px')
    expect(style('.tasks_emptyAction').minHeight).toBe('44px')
    expect.soft(style('.tasks_emptyIllustration').width).toBe('64px')
    expect.soft(style('.tasks_searchField').marginBottom).toBe('0px')
    expect.soft(style('.tasks_recommendation').whiteSpace).toBe('normal')
    expect.soft(style('.tasks_recommendation').overflowWrap).toBe('anywhere')
    expect.soft(style('.tasks_recommendationContent').flexWrap).toBe('wrap')
    expect.soft(style('.tasks_recommendationDetails').display).toBe('contents')
    expect.soft(style('.tasks_recommendationDescription').flexBasis).toBe('100%')
    expect(style('.tasks_detail').paddingTop).toBe('20px')
  } finally {
    dispose(); phone.remove(); host.remove()
    for (const node of proxy) node.remove()
    document.documentElement.removeAttribute('data-platform')
    document.body.replaceChildren()
  }
})
