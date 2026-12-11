/**
 * 编号列的方言安全投影（**SQL 片段**，不是 TypeORM 的 QueryBuilder）。
 *
 * ## 为什么必须 cast 到 text
 *
 * 本仓的编号是雪花值（19 位，越过 `Number.MAX_SAFE_INTEGER`）。两种方言都在
 * 值离开数据库时就已经丢精度了，而且各有各的原因：
 *
 * | 方言 | 丢在哪 | 裸 `select id` 读到 |
 * | --- | --- | --- |
 * | sql.js | `sql.js` 自己把整数 parse 成 JS `number`（double），**在交给驱动之前**就已经舍入 | `2080523674778288000` |
 * | PostgreSQL | `pg` 把 `int8` 交给驱动时是字符串，但「按整数解析」那一步会过 `parseInt` | `2080523674778288000` |
 *
 * 两种方言上**都验证过**（2026-11-24，`pg` 15.19 + `sql.js` 1.16）：一旦值经过 JS
 * `number`，任何后置转换都补不回来。所以在 SQL 侧 `cast(… as text)`，让两种方言在
 * **同一条路径**上交出精确原文。
 *
 * ## 现在谁在用
 *
 * 功能包不再自己拼这段 SQL —— `tgm-ext` 的 `queries()` / `selects()` / `view()` 都按
 * 描述符里的列类型自动加 `cast(… as text)`（见 `tgm-ext/backend/text.ts` 与
 * `query.ts` 的 `projectionOf()`）。本文件留下的是**那条规则的原文**与
 * 「哪些列算编号列」的判据，供诊断、迁移对拍与 `tgm-ext` 的用例引用同一份常量。
 *
 * `CAST(别名.属性名 AS TEXT)` 曾经依赖 TypeORM 的 `replacePropertyNames` 把属性名翻成
 * 列名；换成 ts-grm 之后列名由命名策略在投影时给，所以这里的函数收**列名**。
 */

/** `cast(<expr> as text)`：两种方言同一份写法。 */
export function castText(expression: string): string {
  return `CAST(${expression} AS TEXT)`
}

/**
 * 「哪些列算编号列」。
 *
 * 为什么按**列类型**而不是按「叫 id 的都算」：`system_dept.leader_user_id`
 * 是 `bigint` 外键、`system_menu.parent_id` 也是，它们与主键一样会越过 2^53；
 * 而 `sort` / `status` 是 `integer`，走 CAST 只会让前端拿到字符串再做一次
 * `Number()` —— 那是把「精确」换成「多余的一跳」。
 *
 * `primary` 也算：本仓有两张表的主键不是 `bigint`（`Area.id` 是 `integer`、
 * `MenuMetadata.id` / `RuntimeResource.code` 是 `varchar`），它们走 CAST 也不会错
 * —— 而「主键漏了」的后果是它永远查不回刚写的那一行。
 */
export function isIdentifierColumn(column: { readonly primary?: boolean; readonly type: string }): boolean {
  return column.primary === true || column.type === "bigint"
}
