/**
 * 组态作为「驾驶舱呈现器」的注册。
 *
 * 它把本包最强的能力（已发布画面的运行器）暴露成一个可装卸的呈现器：
 * 首屏默认画 `home_overview`，设置中心可以换成任意一份已发布画面。
 *
 * ## 为什么默认画面写死 `home_overview` 而不是「第一份发布页」
 *
 * 「第一份」取决于发布顺序，会随运维操作漂移 —— 用户第二天进系统看到的首页
 * 换了一张图，而没有任何人改过配置。`home_overview` 是首页多文件源码图元
 * （`V20261115_030000__seed_home_overview_page.sql`）固定发布的 code，稳定。
 *
 * 它不在时可选项列表里也就没有它，此时首屏显示「尚未选择驾驶舱」，
 * 而不是随便挑一份画面顶上 —— 挑错比空着更难发现。
 */
import { defineAsyncComponent } from 'vue'
import { HOME_OVERVIEW_CODE, publishedPageOptions } from './options.ts'
import type { CockpitOption, CockpitSelection } from '@zjarlin/large-screen-cockpit/shared'
import { CockpitCanvasContribution } from '@zjarlin/large-screen-cockpit'

const PublishedPageCanvas = defineAsyncComponent(() => import('./PublishedPageCanvas.vue'))

export class PublishedPageContribution extends CockpitCanvasContribution {
  readonly id = 'scada/published-page'
  readonly title = '组态发布画面'
  readonly description = '用组态运行器渲染一份已发布画面，支持图纸跳转、表单提交与实时数据。'
  readonly component = PublishedPageCanvas
  readonly defaultSelection: CockpitSelection = {
    kind: this.id,
    code: HOME_OVERVIEW_CODE,
    title: '首页概览'
  }

  options(): Promise<readonly CockpitOption[]> {
    return publishedPageOptions()
  }
}
