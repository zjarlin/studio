/**
 * `iot_node` 的两条公共可见性判据，三个服务共用。
 *
 * ## 为什么单独一个文件
 *
 * 装配域里「这行还在不在图上」的判据只由 `iot_node` 的两列决定：
 * `archived`（逻辑删除）与 `tenant_id`（NULL = 共享、否则是所属租户）。改造前
 * 每个服务各自在 QueryBuilder 里抄一遍 `n.archived = :notArchived AND (n.tenantId
 * IS NULL OR n.tenantId = :tenantId)`，抄错一个字（`IS NULL` 写成 `= NULL`、
 * 少一层括号）的症状是**静默 0 行**而不是报错 —— 页面空着，代码看起来是对的。
 *
 * 收成两个返回 {@link QueryPredicateBuilder} 的函数之后，判据只有一处，而且
 * 「租户为 null = 不过滤」这条 Kotlin 语义也被固定在一处。
 *
 * ## 为什么走 `where` 构造器而不是 `FieldFilter`
 *
 * 租户那一条是 OR（`tenant_id IS NULL OR tenant_id = ?`），判据层表达不了；
 * 而 `equals: null` 会渲染成 `= NULL`（两种方言上恒为 NULL，命中 0 行）。
 * 与 `system-tenant` 的 `resolve()`、`system-message` 的 `readStatus` 同一处置 ——
 * 本仓把「拼谓词」收在 `tgm-ext` 一处，业务包只写属性名。
 */
import { dsl } from '@ts-grm/core'
import type { QueryPredicateBuilder } from '@zjarlin/tgm-ext/backend'

/**
 * `where` 构造器里用到的那两列。
 *
 * 结构化收窄、不 import `@ts-grm/core` 的表达式类型：功能包一旦直接依赖上游 DSL 的
 * 类型，「怎么拼谓词」就漏到了业务层（与 `system-message` 的 `MessageTableLike` 同）。
 */
interface NodeTableLike {
  readonly archived: { eq(value: unknown): unknown }
  readonly tenantId: { isNull(): unknown; eq(value: unknown): unknown }
}

/**
 * 判据里的租户：请求上下文给 number，采集/写指令运行时给十进制文本。
 *
 * 文本形态不能在这里转回 number —— 19 位租户会先舍入；两种方言都把字符串参数
 * 与整型列直接比较（`tgm-ext` 的 `equals` 也按同一口径传递）。
 */
export type TenantIdLike = number | string | null

/**
 * 未归档，且（租户为 `NULL` 或等于当前租户）。
 *
 * `tenantId === null` 时**不加租户条件**：Kotlin 的可空 `tenantId` 在那一侧表示
 * 「不过滤」，退化成 `IS NULL` 会让平台级节点整批消失。
 */
export function nodeVisible(tenantId: TenantIdLike): QueryPredicateBuilder {
  return (table) => {
    const typed = table as unknown as NodeTableLike
    if (tenantId === null) return typed.archived.eq(false) as never
    return dsl.and(
      typed.archived.eq(false) as never,
      dsl.or(typed.tenantId.isNull() as never, typed.tenantId.eq(tenantId) as never) as never,
    ) as never
  }
}

/**
 * 只要「未归档」，不看租户。
 *
 * 装配视图里对**组件实例与交互实例**的 `innerJoin iot_node` 就是这一条：它们自己
 * 没有租户列，归属由装配的 owner 决定，而 owner 已经在入口校验过。多判一次租户只会
 * 让共享装配下的组件整批消失。
 */
export function nodeNotArchived(): QueryPredicateBuilder {
  return (table) => (table as unknown as NodeTableLike).archived.eq(false) as never
}

/**
 * 未归档，且**严格等于**该租户（`tenantId === null` 表示「共享那一批」）。
 *
 * 与 {@link nodeVisible} 的差别只有一格，但那一格是语义而不是排版：
 *
 * | 判据 | 回答的问题 |
 * | --- | --- |
 * | `nodeVisible(t)` | 「这个租户**能看到**哪些节点」——共享的也算 |
 * | `nodeOfTenant(t)` | 「这批节点**属于谁**」——共享的只属于共享那一批 |
 *
 * 唯一的使用者是模型版本号：`ComponentCatalogService.publishModel()` 按
 * `(model_key, 租户)` 取 `MAX(version) + 1`。这里必须用「属于」的口径 ——
 * 用「能看到」会让租户 7 发布的新版本号接着**共享**模型的版本往上加，
 * 于是同一 `model_key` 在两个 scope 里出现两组互相跳号的版本（Kotlin 原文就是
 * `tenant_id IS NOT DISTINCT FROM ?`，而 `?` 为 null 时它等价于 `IS NULL`）。
 */
export function nodeOfTenant(tenantId: TenantIdLike): QueryPredicateBuilder {
  return (table) => {
    const typed = table as unknown as NodeTableLike
    if (tenantId === null) {
      return dsl.and(
        typed.archived.eq(false) as never,
        typed.tenantId.isNull() as never,
      ) as never
    }
    return dsl.and(
      typed.archived.eq(false) as never,
      typed.tenantId.eq(tenantId) as never,
    ) as never
  }
}
