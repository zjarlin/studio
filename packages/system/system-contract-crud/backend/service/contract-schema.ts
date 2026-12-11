/**
 * 运行期**表结构内省**：一张表到底有哪些列、每一列是什么类型、有没有库侧默认值。
 *
 * ## 为什么必须问库，而不能从契约推
 *
 * 契约的 `properties` 里混着三种东西：
 *
 * 1. **真列**（`name` → `name`、`receiveTypes` → `receive_types jsonb`）；
 * 2. **关联**（`device` / `processor` / `account` / `thingModel` / `protocol`）——
 *    库里**没有**这一列，值要从另一张表取；
 * 3. **计算值**（`storedFile.url` = `/infra/file/content/<id>`）。
 *
 * 三者里只有第一类能进 SQL 的投影与 `INSERT` 的列集合。而契约里能区分它们的信息
 * **不存在**：`type: object` 的 `updater` 是 `bigint` 列，`type: object` 的 `device`
 * 不是列 —— 按 `type` 判会把前者漏掉（`updater` 就不写了）、或者把后者拼进 SQL
 * （`column "device" does not exist`）。
 *
 * 所以判据只能是「这个名字在表里有没有」。这跟本仓其它 129 张静态表的做法不同：
 * 那些表有手写的列声明，这 17 张没有（它们的存在意义就是「不写代码」）。
 *
 * ## 为什么还要 `dataType` 与 `default`
 *
 * | 用途 | 需要的位 |
 * | --- | --- |
 * | 读侧按类型序列化（`bigint` → 字符串、`timestamp` → `yyyy-MM-dd HH:mm:ss`） | `dataType` |
 * | 描述符的列类型映射（`jsonb` 落 `varchar`、`timestamp` 落 `varchar`） | `dataType` |
 * | 写侧「必填但有默认值 ⇒ 不校验」（Kotlin `hasDefaultValue`） | `default` |
 * | 写侧「没提交也要出现在响应里」（`modifiedEntity` 的默认值属性） | `default` |
 *
 * 后两条是**契约里根本没有**的信息：`LowcodeSchemaProperty` 的 19 个字段里没有
 * `default`。它只存在于实体声明，而这几张表没有实体声明 —— 于是唯一来源就是
 * `information_schema.columns.column_default`。
 *
 * ## 两个方言各一条语句，方言判定只在这里
 *
 * | 方言 | 语句 |
 * | --- | --- |
 * | `postgres` | `select column_name, data_type, is_nullable, column_default from information_schema.columns where table_schema = current_schema() and table_name = $1` |
 * | `sqlite` | `pragma table_info("t")` |
 *
 * 这是本包**唯一**一处按方言分支的地方，而且它只回答「有哪些列、什么类型」——
 * 不拼条件、不选函数、不碰引号（那些全在 `tgm-ext` 里）。理由：内省语句本身没有
 * 可移植写法（`pragma` 不是 SQL 标准的一部分，PG 也没有 `pragma`），而它又与业务
 * 语义无关；下沉到 `tgm-ext` 会让那个包多一个「表结构」概念，那是 129 张静态表
 * 根本用不到的东西。
 *
 * 语句本身仍走 {@link DbConnection.query}（参数化），表名由 `tableNameOf()` 给
 * （纯函数 + 契约常量，不是用户输入），并且再包一层连接的 `quoteIdentifier` ——
 * `pragma` 那条没法参数化，这是唯一一处拼表名。
 */

import type { DbConnection } from '@zjarlin/tgm-ext/contract'

/**
 * 表结构内省**已下沉到 `@zjarlin/tgm-ext`**（2026-12 本轮）。
 *
 * 这个文件只留一个转出 —— 不再是实现。原因写在 `tgm-ext/backend/introspect.ts`
 * 的文件头：运行期 CRUD 的「零代码登记」入口也需要同一份内省，而两处各写一份
 * 的代价不是「多几个文件」，是 `information_schema` 与 `pragma` 的类型词表
 * 归一化分叉（症状：同一张表在契约读侧与运行期 CRUD 上类型不同）。
 *
 * | 之前 | 现在 |
 * | --- | --- |
 * | 本文件 145 行：两条方言语句 + `normalizeSqliteType()` | `tgm-ext` 的 `introspect.ts`，本文件三行转出 |
 * | `TableColumn` 只有 `name` / `dataType` / `nullable` / `default` | 多了 `primary` / `generated` / `generatedAlways` 与 `TableSchema` / `tableNamesOf()` |
 *
 * 多出来的三位对契约读侧**没有**行为变化：`contract-catalog.ts` 只读前四位。
 * 它们属于运行期 CRUD 的登记入口（`storage.create` / `storage.generate` 的唯一
 * 正确来源）。合在一份内省里是因为「另一处再内省一遍」迟早与这一份对不上。
 */
export { normalizeSqliteType, tableColumnsOf } from '@zjarlin/tgm-ext/backend'
export type { TableColumn } from '@zjarlin/tgm-ext/backend'
