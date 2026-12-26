# 读侧契约：部门 / 菜单的三份形状与角色 / 部门的条件与排序

> 从包根 `AGENTS.md` 的「维护规则」迁出：182 实测的逐行对照（三份 `parent` 形状、三份菜单形状、
> `leafFlag` 与 `parent` 判据、键序、角色两条条件路径、三处排序、`menus` 堆顺序、
> `dataScopeDeptIds` 集合相等、`page` 四个分支、两条条件路径、编号列 `CAST` 与十进制字符串）。
> `AGENTS.md` 只留判据，改这里的任何一条都要同步那边的一行。

- **部门读侧有三份 `parent` 形状，比菜单更绕，更不要「顺手统一」。** 同一个
  `parent_id` 在三条序列化路径上给出三种结果，全部 182 实测：
  | 端点 | `parent` | `parentId`（`parent_id = 0` 那行） |
  | --- | --- | --- |
  | 六个别名 / `page` / `get` / `POST lbc` | **内联对象**（标量 + `status_dictText`） | `null`，且 `parent` 键**缺失** |
  | `tree` / `breadcrumb` | **裸 id 字符串**（`"0"` 原样） | `"0"` |
  根因是两条序列化路径：`buildResponseFetcher` 把 `fetchPaths` 的 `parentId` 规范化成
  `parent.id` 但父级同时带 `allScalarFields()`，于是 `parent` 是对象；`tree` 走
  `findAllBlocking()` + `withChildren`（`Internal.produce` **重建**实体），父级退化成
  只剩外键值，于是 `parent` 直出字符串。`parentId` / `personInChargeId` 两个 id 视图
  **恒在**（值可为 `null`），这是 `AssociationIdPropertyWriter` 总写；其余可空列是
  `NON_NULL` 语义、`null` 时整个键不出现。两套规则并存，别把 `<name>Id` 也判成「null 即缺键」。
- **`tree` / `breadcrumb` 的 `leafFlag` 是算出来的。** `withChildren` 会把它覆写成
  `children.isEmpty()`，不再读库里那一列。所以 `breadcrumb` 的每个节点都是 `true`
  （`children` 清空），`tree?keyword=` 剪枝后链上节点反映的是**剪枝后**有没有子节点。
  用库里那一列会让「加了下级但没人回写 `leaf_flag`」的部门在树上画成叶子、再也展不开。
- **角色读侧有两条互不相同的条件路径，同一个参数名在两个入口上的语义相反。**
  `RoleServiceImpl.findPage` 只认 `name` / `code`(**ilike**) / `status` / `createTime` 四组，
  契约 `queryFields` 里的 `dataScope` / `remark` / `sort` / `type` 在 `page` 上**完全被忽略**；
  而六个别名走 `buildParameterCondition`，七个条件全生效、`code` 是 **EQ**。
  182 实测：`/list?code=super` 回 `[]`，`/page?code=super` 回 `['1']`；
  `/list?dataScope=1` 回 `['1','3']`，`/page?dataScope=1` 回全 4 行。
  写成「page 少写了几行」去补全，两侧会一起错。
- **角色 `page` 的排序是 `sort ASC, id ASC`**，与部门的 `id DESC` 相反；
  `POST list-by-condition` **仍是** `id DESC`（那条走通用实现）；`simple-list` 一族**没有
  `ORDER BY`**。三处分页/排序列各不同，其中只有 `simple-list` 的行序不是契约（见下）。
- **`menus` 的数组顺序是物理堆顺序，不是契约也不是授权顺序。** 实现照抄 Jimmer：
  一条 `IN` 查 `role_menu_mapping`、一条 `IN` 查 `system_menu`（**不带 `ORDER BY`**），
  然后按**菜单查询返回的顺序**过滤每个角色的子集。182 上 PG 堆顺序与 `ctid` 逐行相同，
  SQLite 上是 rowid 序（`id INTEGER PRIMARY KEY` 是 rowid 别名），两者不同但各自稳定。
  所以测试的期望值要取「同一条 SELECT 在这个连接上的输出」，**不能写死数组**；
  加 `ORDER BY` 会让「与 JVM 逐字节相同」在别的库上立刻不成立。
- **`dataScopeDeptIds` 的相等判定是集合相等**（`@zjarlin/system-api/backend` 的 `legacy-conditions.ts` 里的
  `canonicalLongSet`：元素截断 → 去重 → 升序 → 逗号连接）。182 实测换序、带重复、
  字符串元素、`112.9` 都命中；多一个 / 少一个 / 空数组都是 0 行。用 PG 原生的
  `jsonb =` 或 `@>` + `<@` 互含都会给出不同结论。
- **`page` 的四个分支顺序就是契约。** `pageSize ∈ {-1, 0, 2147483647}` → `pageNo < 1`
  → `pageSize < -1` → offset 越界。换顺序就换结果：`pageSize=0&pageNo=-5` 回 12 行
  （先命中 1），`pageSize=-2&pageNo=0` 回 `{list:[],total:"0"}` 不报错（先命中 2），
  `pageSize=-2&pageNo=1` 才是 400。`2147483647` 单独一支是因为 Jimmer 拿 `Int.MAX_VALUE`
  表示「不限」——`2147483646` 就是正常分页，差一就不同。
- **`POST list-by-condition` 与参数条件走的是两条不同路径。** `buildCondition`（实体当条件）
  里字符串属性一律 `ilike '%v%'`、`parentId` / `personInChargeId` 被
  `supportsEntityCondition()` 跳过（**给了也不过滤**，实测 `{"parentId":101}` 回全表）；
  `buildParameterCondition`（按 `queryFields`）里 `email` / `phone` 是 `EQ`、`parentId`
  真的过滤、报错名是 `id` 而不是参数名。两套语义写在一份实现里必然有一半对不上。
- **菜单读侧有三份形状，不要「顺手统一」。** 这是 182 真库上逐行数出来的：
  `list` 是**纯标量**（没有 `children` / `childrenIds`）；`tree` / `breadcrumb` 的节点
  两者都有、空也算 `[]`（`childrenIds` 是 `children` 的 id 视图，前端按需加载读它）；
  `simple-list` 只有 `id/name/parent/parentId`。原型差别来自 Kotlin 的 fetcher
  （`findList` 只 fetch `allScalarFields() + parent`，只有 `buildMenuTree` 走 `withChildren`）。
- **`parent` 的判据是「外键列有没有值」，不是「父级行在不在表里」。** 真库里 12 行
  `parent_id = 0` 全都回 `"parent": "0"`，而库里**没有 id = 0 的行**；`parent_id IS NULL`
  的 24 行则整个键缺失（1292 = 1268 + 24 逐行对得上）。要求父级真实存在会少回这 12 行，
  而它们正是「挂到 0 号根」的老菜单。
- **节点的键序要照抄，不能「在末尾补两个键」。** JVM 的树节点是
  `…, visible, [parent,] children, parentId, childrenIds` —— `children` / `parentId` /
  `childrenIds` 夹在标量之间（`status_dictText` 曾排在最后，随 `system_menu.status`
  一起消失，见迁移 `20261124.120000`）。`JSON.stringify` 保序，按字节比的对拍会因此分叉。
  `withChildrenIds` 是**重建**对象，不是展开追加。
- **`visited` 不能写成 `while (x && visited.add(id))`。** `Set.add` 返回 Set 本身（恒真），
  那个循环条件等于没有防护：历史数据带环时会**死循环**，表现为接口挂住、前端一直转圈。
  必须先 `has` 再 `add`。这条是被真红过的用例抓出来的（当时整个包的测试卡到超时）。
- **编号列在 SQL 里就 `CAST(id AS TEXT)`，排序子句写表限定列名。** 前者避免 sql.js 把
  int8 交成 JS number（越过 2^53 就永久丢精度）；后者避免 `ORDER BY id` 解析到
  `CAST(...) AS id` 这个**文本别名**、把数值序变成字典序（`'9…'` 排到 `'101…'` 后面）。
  两条都照抄 `system-foundation` 的读侧，那里已经在真库上踩过。
- **菜单编号对外一律十进制字符串。** 主键是 BIGINT（真库里有 `9000000000021`），
  JSON number 在 2^53 以上丢精度，而 `el-tree` 的 `node-key` 拿它做等值比较。
  `id` 上限是 `Number.MAX_SAFE_INTEGER`，不是 int32。
