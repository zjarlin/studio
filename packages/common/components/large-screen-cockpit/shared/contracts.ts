/**
 * 驾驶舱（首屏大屏）的对外契约。
 *
 * 这个包只回答三件事，不碰任何业务数据：
 *   1. 「当前驾驶舱是哪一份」长什么样（`CockpitSelection`）；
 *   2. 谁来读写这个选择（`CockpitSelectionPort`，抽象类即 token）；
 *   3. 谁来把它画出来（呈现器是贡献点，见 `../frontend/contributions.ts`）。
 *
 * ## 为什么「选择」与「渲染」拆成两个契约
 *
 * **能画大屏的实现天然属于业务包**：组态知道发布页怎么取数、视频墙知道流地址怎么来、
 * 三维场景知道模型从哪加载。而「进系统先看哪一份」是应用级偏好。
 *
 * 混进一个包，换呈现器就得改偏好存储；拆开之后，卸载一个呈现器插件只影响
 * `useAll()` 的结果 —— 偏好仍然可读，界面回落到「尚未选择驾驶舱」而不是白屏。
 */

/**
 * 一份被选作驾驶舱的画面。
 *
 * `kind` 是**呈现器**的稳定标识（等于 `CockpitCanvasContribution.id`），不是画面类型：
 * 同一个 `code` 在「组态发布页」和「编排大屏」两个呈现器里含义不同，选中项必须
 * 记住它属于哪一个，否则换个呈现器就渲染成别人的页面。
 */
export interface CockpitSelection {
  /** 呈现器标识，等于该呈现器的 `id`。 */
  readonly kind: string
  /** 画面稳定标识，由呈现器解释（发布页 code、大屏 code…）。 */
  readonly code: string
  /** 展示名称；只用于设置面板与提示，不参与取数。 */
  readonly title: string
}

/**
 * 偏好里存的形状：三个字段都可选，坏数据一律归一化成空偏好。
 *
 * 索引签名不是为了「随便塞字段」：配置中心的 `CustomConfig<T>` 约束是
 * `T extends Record<string, unknown>`（偏好是 JSON 对象，不是任意类型）。
 * 有了它，这个接口既能直接当 `CustomConfig` 的参数，三个具名字段也仍然带类型。
 */
export interface CockpitConfig {
  readonly kind?: string
  readonly code?: string
  readonly title?: string
  readonly [key: string]: unknown
}

/** 一个可选项：呈现器自报的「能当驾驶舱的画面」。 */
export interface CockpitOption {
  readonly code: string
  readonly title: string
}

/**
 * 下拉里的一个候选项 = 一份可选项 + 它来自哪个呈现器。
 *
 * 只用 `CockpitOption` 不够：多个呈现器常常报出同名画面（都叫「首页」），
 * 光看 `code` 与 `title` 分不出是谁的，选中后也无从知道该交给谁渲染。
 * `key` 由两者拼成，只用于下拉的去重与选中标识，不落偏好 ——
 * 偏好里存的是分开的 `kind` + `code`（见 `CockpitSelection`）。
 */
export interface CockpitChoice extends CockpitOption {
  /** 呈现器标识，等于该呈现器的 `id`。 */
  readonly kind: string
  /** `${kind}:${code}`，仅用于下拉项标识。 */
  readonly key: string
}

/** 偏好命名空间：配置中心偏好里 `custom.cockpit` 那一段。 */
export const COCKPIT_CONFIG_ID = 'cockpit'

/**
 * 驾驶舱选择的读写端口。
 *
 * `value` 必须是**响应式**的（实现方通常直接暴露配置中心句柄的 `value`）：
 * 设置面板或画面工作台改完，首屏当帧就要跟着换，不能要求刷新页面。
 */
export abstract class CockpitSelectionPort {
  /** 当前选择；`code` 缺失 = 未设置，由呈现器决定回落内容。 */
  abstract readonly value: Readonly<CockpitConfig>

  /** 选一份画面作为驾驶舱。 */
  abstract select(selection: CockpitSelection): void

  /** 恢复默认（回到呈现器声明的回落画面）。 */
  abstract reset(): void
}
