/**
 * 「插件条目被改了」的**唯一**报告形状。
 *
 * ## 为什么形状要单独成一个类型，而不是各自回传一个对象
 *
 * 运行期插件有两条写入方：前端市场（`PluginMarket.install/uninstall`）与后端
 * `runtime_plugin` 行。如果两边各自定义「改了什么」，后端只能按字段逐个猜，
 * 而「猜漏一个字段」不会报错 —— 症状是「界面上已经点过安装了，刷新后又变回未安装」。
 *
 * 这份形状借用 Cordis loader 的 `EntryChange`（`config/tree.ts`）：
 * 一次变更**只有三种**可能，用「哪个字段在」就能唯一判出来，不需要 `type` 判别式，
 * 也不会出现「type 说 create，但 options 也在」这种自相矛盾的行。
 *
 * ## 三种变更
 *
 * | `legacy` | `options` | 含义 |
 * | --- | --- | --- |
 * | 无 | 有 | 新建：条目从无到有 |
 * | 有 | 无 | 删除：条目从有到无 |
 * | 有 | 有 | 更新：条目仍在，但选项变了（`from` 给出「换了哪个分组」） |
 *
 * 「跨分组转移」在同一个父级里是**一次 update**（带 `from`）；跨到另一个父级是
 * 「源侧删除 + 目标侧新建」两条 —— 因为接收方（后端行、持久化文件）是两份独立的表/文件，
 * 合并成一条 update 一定有一侧看不懂。
 */
export interface EntryChange<TEntry extends EntryShape = EntryShape> {
  /** 稳定标识；同一个 id 在同一份清单里只能有一条。 */
  readonly id: string
  /** 变更后条目所在的分组（`undefined` 表示顶层）。 */
  readonly group?: string
  /** 更新时条目**原来**所在的分组；不跨分组时省略。 */
  readonly from?: string
  /** 变更后的条目；省略表示这次是删除。 */
  readonly options?: TEntry
  /** 变更前的条目；省略表示这次是新建。 */
  readonly legacy?: TEntry
}

/**
 * 条目里**参与持久化**的那部分。
 *
 * `config` 用 `unknown` 而不是泛型参数：调用方（后端行、`localStorage`）拿到的
 * 是已经 `JSON.parse` 过的普通对象，泛型只会让「谁负责序列化」这条约定变成类型体操。
 * 需要强类型的调用点在自己的边上收窄。
 */
export interface EntryShape {
  /** 插件实现名。与 `id` 分开：同一个实现可以挂两份不同配置的条目。 */
  readonly name: string
  readonly config?: unknown
  /** 是否启用；省略等价于 `true`（与 Cordis `disabled` 反相，避免「undefined 到底是真是假」）。 */
  readonly enabled?: boolean
  /** 同一分组内的展示顺序；省略等价于「末尾」。 */
  readonly sort?: number
}

/** 这次变更是新建、删除还是更新。判据只看哪个字段在，见文件头表格。 */
export type EntryChangeKind = "create" | "remove" | "update"

export function entryChangeKind(change: EntryChange): EntryChangeKind {
  if (change.options === undefined) return "remove"
  if (change.legacy === undefined) return "create"
  return "update"
}

/**
 * 把一次变更压成「要不要写库」的一行。
 *
 * `remove` 只带 `id`：删除时不需要（也不该）重放旧选项 —— 把旧值写回去等于
 * 「删了又建」，而后端如果有默认值补齐，结果就是那条行永远删不掉。
 */
export function entryChangeRow(change: EntryChange): {
  readonly id: string
  readonly kind: EntryChangeKind
  readonly group: string | undefined
  readonly options: EntryShape | undefined
} {
  return {
    id: change.id,
    kind: entryChangeKind(change),
    group: change.group,
    options: change.options,
  }
}
