/**
 * 驾驶舱的**呈现器**贡献点。
 *
 * 一个呈现器 = 「知道怎么把某类画面渲染成一整屏」的实现。组态包的发布页、编排大屏、
 * 三维场景、视频墙都可以各注册一个；宿主与首屏面板只按 `useAll()` 的 `order` 取，
 * 不认识任何一个具体实现。
 *
 * ## 为什么不把「渲染」做成 props 上的回调
 *
 * 装卸语义：呈现器由插件（插件市场条目或 `./di`）注册，卸载后 `useAll()` 少一条，
 * 面板自动回落到下一个实现。写成 props 上的函数就没有「谁提供它」这件事，
 * 插件卸载之后首屏仍会调用一个已经消失的实现。
 */
import type { Component } from 'vue'
import { Contribution } from '@zjarlin/cordis-ext/frontend'
import type { CockpitOption, CockpitSelection } from '../../shared/contracts.ts'

export abstract class CockpitCanvasContribution extends Contribution {
  /** 呈现器名称（设置面板与诊断输出用）。 */
  abstract readonly title: string
  /** 一句话说明「这个呈现器能画什么」；缺省不显示。 */
  readonly description?: string

  /**
   * 渲染一份画面的组件。
   *
   * 只收一个 `code` prop：呈现器自己负责按 `code` 取数、订阅、清理。
   * 面板不向它传第二个参数 —— 一旦传「整屏容器」之类的上下文，呈现器就会开始
   * 依赖面板的 DOM 结构，两个包再也拆不开。
   */
  abstract readonly component: Component

  /**
   * 未选择驾驶舱时的回落画面。
   *
   * 省略 = 这个呈现器没有默认值，面板显示「尚未选择驾驶舱」。
   * 有默认值的呈现器通常就是「进系统先看到什么」的那个（组态的发布首页）。
   */
  readonly defaultSelection?: CockpitSelection

  /**
   * 可选项列表，供设置面板挑选。
   *
   * 允许失败：呈现器背后的列表接口可能无权访问或未部署，面板据此显示原因，
   * 而不是让整个设置页挂掉。
   */
  abstract options(): Promise<readonly CockpitOption[]>
}
