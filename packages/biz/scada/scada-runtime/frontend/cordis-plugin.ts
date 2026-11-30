import { createPluginMarketRegistration } from '@zjarlin/plugin-market'
import type { Plugin } from '@deepseek-ai/cordis'
import { CockpitCanvasContribution } from '@zjarlin/large-screen-cockpit'
import { PublishedPageContribution } from './cockpit/contributions.ts'
import { LiveScreenContribution } from './cockpit/live-screen.ts'

/**
 * 组态提供给「驾驶舱」槽位的两个呈现器，各自一条市场条目。
 *
 * ## 为什么分两条而不是一条
 *
 * 「装一个插件就能换大屏」的前提是**两个实现各自能装能卸**。合成一条的话，插件市场里
 * 只有一个开关：要么两个都在，要么都没了 —— 用户想换成工作台画面，只能先失去发布页画面。
 * 分成两条之后，市场里的操作与界面上看到的东西一一对应：卸掉「组态发布画面」，
 * 首屏就回落到「画面工作台画面」；两个都卸掉则显示空态并提示回市场安装。
 *
 * ## 为什么在 apply 里 `ctx.plugin()` 而不是直接 `ctx.di.contribute()`
 *
 * `createPluginMarketRegistration()` 返回的是一个**会自己向市场注册清单**的 Cordis 插件，
 * 清单的 owner 是装载它的那个 Fiber。所以这里要的是「建两个子 Fiber」：
 * 每个子条目有自己的清单与生命周期，卸载其中一个不影响另一个。
 * 直接把两个 `contribute()` 写在同一个 apply 里，市场只会看到一条记录，
 * 而两个呈现器却一起消失 —— 那正是上面要避免的形态。
 *
 * `inject: ['plugin-market']` 由 `createPluginMarketRegistration` 自带，无需在这里重复；
 * 本包装插件本身不碰 di，所以不需要 `inject: ['di']` —— 注意这**不是**因为「`ctx.di`
 * 到处都能读」：只有声明了 `'di'` 的 Fiber 才能读 `ctx.di`，否则 Cordis 会抛
 * `cannot get property "di" without inject`（而且这条错误不冒泡到组合根，症状是功能静默缺席）。
 */
const publishedCanvas = createPluginMarketRegistration({
  id: 'scada/cockpit-canvas',
  name: '组态发布画面',
  description: '把组态的已发布画面渲染成驾驶舱（首屏大屏），支持图纸跳转与实时数据。',
  category: 'business',
  publisher: '组态装配',
  // 构建期就装上（首屏默认画面），但**能卸** —— 卸掉才谈得上「换一家实现」。
  defaultEnabled: true,
  builtIn: false,
  plugin: {
    name: 'scada/cockpit-canvas',
    inject: ['di'],
    apply(ctx) {
      ctx.di.contribute(CockpitCanvasContribution, new PublishedPageContribution())
    }
  }
})

const liveCanvas = createPluginMarketRegistration({
  id: 'scada/cockpit-live-screen',
  name: '画面工作台画面',
  description: '直接把画面工作台里正在编辑的那一张画面渲染成驾驶舱，不需要先发布。',
  category: 'business',
  publisher: '组态装配',
  // 构建期就装上（画面工作台的「设为驾驶舱」直接可用），但**能卸**。
  // 它没有 `defaultSelection`，所以装上了也不会顶掉首屏默认画面 —— 「在场」与「被选中」
  // 是两件事，见 `resolveCockpitView` 的规则。
  defaultEnabled: true,
  builtIn: false,
  plugin: {
    name: 'scada/cockpit-live-screen',
    inject: ['di'],
    apply(ctx) {
      ctx.di.contribute(CockpitCanvasContribution, new LiveScreenContribution())
    }
  }
})

/**
 * 本包的市场入口：把上面两个子条目装进各自的 Fiber。
 *
 * `apply` 必须 `await` 每个子 Fiber：`installBuiltIns()` 在本包装完之后**同步**按市场记录
 * 逐个安装 `defaultEnabled` 的条目。子 Fiber 只是被创建、还没跑完 `apply` 时，
 * 它那条市场记录尚不存在 —— 症状是「首屏默认画面时有时无」，取决于 Cordis 的调度。
 * 逐个 await 之后，「本包装好」= 「两条记录都已登记」，后面那句同步安装才是确定的。
 */
const definition: Plugin = {
  name: 'scada/cockpit-canvases',
  inject: ['plugin-market'],
  async apply(ctx) {
    await ctx.plugin(publishedCanvas)
    await ctx.plugin(liveCanvas)
  }
}

export default definition
