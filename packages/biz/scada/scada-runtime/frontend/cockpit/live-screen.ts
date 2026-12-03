/**
 * 「画面工作台里的画面」作为驾驶舱呈现器。
 *
 * 与 `contributions.ts`（发布页呈现器）的分工：
 *   - 发布页读发布快照，必须先发布；适合已经上线、需要版本回滚的画面；
 *   - 这里读正在编辑的图纸，调完分区就能上首屏；适合现场边调边看的大屏。
 *
 * 故意**不给** `defaultSelection`：它不该在没被选中的情况下顶掉首页默认画面。
 * 没有默认值 = 只有用户显式选它才会生效（`resolveCockpitView` 的规则，有用例守着）。
 */
import { defineAsyncComponent } from 'vue'
import { scadaClient } from '@scada-host/workspace/desktop.ts'
import { CockpitCanvasContribution } from '@zjarlin/large-screen-cockpit'
import type { CockpitOption } from '@zjarlin/large-screen-cockpit/shared'

const LiveScreenCanvas = defineAsyncComponent(() => import('./LiveScreenCanvas.vue'))

export class LiveScreenContribution extends CockpitCanvasContribution {
  readonly id = 'scada/live-screen'
  readonly title = '画面工作台画面'
  readonly description = '直接渲染画面工作台里正在编辑的那一张画面，不需要先发布。'
  readonly component = LiveScreenCanvas
  /** 比发布页靠后：两者都能用时，设置中心的列表把「已发布」排在前面。 */
  override readonly order = 10

  async options(): Promise<readonly CockpitOption[]> {
    const state = await scadaClient.scadaViews({ action: 'list' })
    // 只列能画的（`editor === 'drawing'`）：旧大屏资产打开是空白，选进首屏等于把首页弄坏。
    return state.views
      .filter((view) => view.editor === 'drawing')
      .map((view) => ({ code: view.id, title: view.name }))
  }
}
