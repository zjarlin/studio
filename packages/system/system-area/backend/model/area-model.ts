/**
 * 地区的**模型层**：行形状与命令形状。
 *
 * 与 Kotlin `generated/entity/Area.kt` + `generated/dto/*Command.kt` 同位置、同职责 ——
 * 只有「数据长什么样」，没有一句业务判断、没有一次库访问。`service/` 与
 * `controller/` 都从这里取类型，于是「协议里少一个键」「命令里多一个字段」
 * 在编译期现形。
 *
 * ## 三份形状，各对应一段真实协议
 *
 * | 形状 | 出处 | 特征 |
 * | --- | --- | --- |
 * | {@link AreaNode} | `tree` / `breadcrumb` 的响应元素 | `id` / `parentId` 是**十进制字符串**，叶子带 `children: []` |
 * | {@link AreaBreadcrumb} | `GET /breadcrumb` | 三个键，`breadcrumbText` 用 `" / "` 连接，空链是**空串** |
 * | {@link AreaChangeParentCommand} / {@link AreaMoveCommand} | 两个 `PUT` 的请求体 | 编号进请求时数字与字符串都收 |
 *
 * 本文件**不 import ORM**：连接表面（`AreaDbConnection` / `AreaDbSession`）与
 * `AreaApi` 住在 `service/area-service.ts` —— 它们描述「实现要什么」，不是
 * 「数据长什么样」。这条切法与 Kotlin 一致：`generated/entity` 不 import `KSqlClient`。
 *
 * 模型层不手写 SQL 也不需要：地区只有四个列，TypeORM 生成的
 * `SELECT ... FROM "system_area" "Area" WHERE ...` 已经够了。
 */
/**
 * 树节点。
 *
 * `id` / `parentId` 是**十进制字符串**：Kotlin `BaseSnowflakeId` 与平台 Jackson
 * 都给 `Long` 装了 `ToStringSerializer`，同一个 id 在协议里从来不是 number。
 * 前端 `el-table-v2` 的 `expand-column-key="id"` 也按值比较，字符串与数字混用会让
 * 展开状态错位。
 */
export interface AreaNode {
  readonly id: string
  readonly name: string
  readonly type: number
  readonly parentId: string | null
  /** 是否叶子节点；与 Kotlin `@Formula(dependencies = ["children"])` 同义。 */
  readonly leafFlag: boolean
  readonly children: readonly AreaNode[]
}

/** 面包屑响应；字段与 Kotlin `get("/breadcrumb")` 的 `mapOf` 逐字对齐。 */
export interface AreaBreadcrumb {
  readonly nodeId: string
  readonly nodes: readonly AreaNode[]
  readonly breadcrumbText: string
}

/** `PUT /change-parent` 的入参。 */
export interface AreaChangeParentCommand {
  readonly nodeId: string
  readonly parentId: string | null
}

/** `PUT /move` 的入参。 */
export interface AreaMoveCommand {
  readonly sourceId: string
  readonly targetId: string
  readonly dropType: string
}
