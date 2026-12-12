# @zjarlin/runtime-crud-ui

把后端 `runtime_resource(code, definition)` 的 **Avue option 元数据**解释执行成 CRUD 页面：
列、表单字段、字典、校验、行内编辑、子表、分页、排序、搜索全部由后端定义驱动，业务页面零代码。
后端加一条资源 → 前端选到就能增删改查，权限位由后端 `permissions` 下发。

## 组成

| 入口 | 内容 |
| --- | --- |
| `@zjarlin/runtime-crud-ui` | `frontend/RuntimeCrud.vue` 单资源 CRUD：props `resource`（即 `code`）；内部接 `avue-crud` 与 controller。 |
| `./pages` | `pages.ts`：`import.meta.glob('./frontend/views/**/*.vue')`，交给宿主的 page-catalog 插件生成路由。两页：`frontend/views/data/index.vue`（资源选择页，`/infra/data`，组件名 `RuntimeData`）与 `frontend/views/registration/index.vue`（数据表登记，`/infra/registration`，组件名 `RuntimeRegistration`）。 |
| `./install` | `install.ts`：`installRuntimeCrud(app)`，注册 Avue 并注入字典用的 axios 适配器。 |
| `./MetadataForm.vue` | 契约元数据驱动的**独立表单**：props `option` / `modelValue` / `mode`，以及三个逃生口 —— `columnPatch`（按列 `prop` 注入 `dicData` / `multiple` / `disabled` 等）、`hiddenColumns`（整列摘掉，不参与校验）、`#<prop>` 插槽（整列替换成树 / 富文本 / 图标选择器）。暴露 `validate()` / `clearValidate()`；内部用 `form-option.mjs` 把后端投影的 option 收成 Avue `tableOption`（关掉内置按钮，按创建/编辑态启用 `addDisabled` / `editDisabled`），不渲染表格、不碰数据提交。 |
| `./MetaTable.vue` | 标准 CRUD 页的**二次封装**：props `code`（`runtime_resource.code`）/ `selection` / `tree` / `treeParentKey` / `pageSize` / `columnPatch` / `hiddenColumns` / `filter` / `actions`；内部复用 `RuntimeCrud`，补上标准页展示口径（隐藏主键/更新时间、状态标签、创建时间只进表格），并通过 `#toolbar`（搜索条件 / 原文搜索 / 勾选行 / reload）、`#menu-before`（行内动作）与 `#<prop>`（整格替换）留出页面扩展点。 |
| `frontend/controller.mjs` | 纯逻辑：`initialState`、`cleanRow`、`treeRowsOf`（扁平行 → 树）、`writeValuesOf`（提交前清空主键/审计/引用空值）、`createController(request, state, messages, { pageSize })`；`.mjs` + `controller.d.mts` 供 TS 使用。 |
| `frontend/write-path.mjs` | 纯逻辑：登记 `option.writePath` 的归一化与 `{id}` 替换。控制器在声明了写路径时改走业务端点，未声明才回落 `runtime-crud` 通用写入。 |
| `frontend/split-search.mjs` | 纯逻辑：左树搜索的取数与合并（`splitSearchOf`、`searchTree`、`expandedKeysOf`、`childLabelOf`）；`.mjs` + `split-search.d.mts`。 |
| `frontend/registration-controller.mjs` | 登记页的纯逻辑：`submitBlockerOf`、`definitionOf`、`codeProblemOf`、`createRegistrationController`；`.mjs` + `registration-controller.d.mts`。 |
| `shared/index.ts` 的 `RuntimeRegistrationService` | 登记三步的契约（`listTables` / `draft` / `register` / `unregister`）。与 `RuntimeCrudService` **分开**：登记端点不需要任何资源先存在，而 CRUD 每条都要。 |
| `frontend/messages.ts` | `zh-CN` / `en-US` 本地词条（`resource`/`choose`/`empty`/`denied`/`failed`/`invalid`/`missingId`/`remove`/`confirm`/`cancel`/`retry`，以及登记页那一组）。 |

## 安装

Studio 宿主通过 `./cordis-plugin` 自动注册异步 CRUD 组件，第一次打开有读取权限的数据页时，
才加载 Avue 和样式。没有 Cordis 插件发现的宿主可手动安装：

```ts
// ui/src/main.ts —— createApp 之后、mount 之前
import { installRuntimeCrud } from '@zjarlin/runtime-crud-ui/install'
installRuntimeCrud(app)
```

`install.ts` 用 `axios.create({ adapter })` 只提供 Avue 需要的调用形状，adapter 把字典请求转给
`HOST_REQUEST_CLIENT`（`@zjarlin/http/contract` 的端口；水处理是 fetch，其它宿主可以是 axios）。注释明确：
**「字典仍走宿主传输层；Axios 只提供 Avue 所需的调用形状，不建立第二套会话」**——不另建 token、
不另建 baseURL、不产生第二个拦截器链。adapter 只允许 `get/post/put/delete`，其它方法直接抛错；
字符串 `data` 会先 `JSON.parse` 再交给 `request`。同时 `Object.assign(window, { Sortable })` 并
`app.use(Avue, { axios: client })`，样式来自 `@smallwei/avue/dist/index.css`。

依赖包的 `pages.ts` 由 page-catalog 插件收集成路由。
组态侧另有 `studio/packages/biz/scada-runtime/frontend/project-assets/ResourceBindingEditor.vue` 复用同一批
`/runtime-crud/*` 接口做数据绑定选源。

## 零代码登记（`/infra/registration`）

**一张还没登记的表，怎么变成一个有增删改查的页面**——三步全在界面上，不需要写代码、不需要 psql：

| 步骤 | 调用的端点 | 页面做什么 |
| --- | --- | --- |
| 选表 | `GET /runtime-crud/tables` | 列出库里全部表，标出「已登记 / 可登记 / 不能登记」；不能登记的给出原因原文 |
| 看草案 | `GET /runtime-crud/registration/draft?table=<表名>` | 按表结构算出 `definition`（列、类型、必填、租户列），并把这份登记的问题一次列全 |
| 落库 | `POST /runtime-crud/runtime_resource/create` | 提交 `{code, definition}`；登记表就是一张普通资源，权限位与校验没有第二份实现 |
| 撤销 | `DELETE /runtime-crud/runtime_resource/delete?id=<code>` | 删登记，不删数据；清单立刻变回「可登记」 |

三个设计要点，都是被真实缺陷逼出来的：

1. **清单与草案共用一份判据。** `/tables` 的 `registrable` **就是**草案里有没有 `error`（连 `reason`
   都是那条 error 的原文）。曾经 `/tables` 自己写了一句 `schema.primaryKey !== undefined`，
   于是 `iot_scada_state` 在清单里说「能」，点进去的草案提交必然 400。
2. **草案只给「起点」，不给业务决定。** `menu` / 搜索列故意留空；但
   「哪一列不填就会失败」会写成 `rules:[{required:true}]` —— 否则用户在表单上分不出必填与可空。
   `permissions` 例外：它给的是 `<code>:<动作>` 四条**占位**，不是空串 —— 空串在
   `allowed()` 里恒假（连超管都不放行），照草案登记会得到一张谁也访问不了的表。
   占位不像「随便猜一个业务权限」那样有害：权限点要经角色配置才落到人身上，
   而「改了编码要跟着改前缀」这一条由 `renameCode()` 兜住。
3. **撤销必须是一等能力。** `code` 是全局键，占住了就没有界面上的办法让出来。验收一条能力时
   先问「怎么撤销」。

`submitBlockerOf` / `definitionOf` / `codeProblemOf` 住在 `frontend/registration-controller.mjs`
（纯 `.mjs`，可被 `node --test` 直测）；页面只负责画。缩进与错误文案的判据都在控制器里，
所以「页面上显示的定义」与「真提交的定义」是**同一个函数**的输出，不可能分叉。

## 元数据与接口契约

固定前缀 `/runtime-crud`（`controller.mjs` 的 `endpoint(code, action)`，`code` 走 `encodeURIComponent`）：

| 方法 + 路径 | 用途 |
| --- | --- |
| `GET /runtime-crud/resources` | 资源菜单与选择页取 `{ code, label, menu, metadataEditable }[]`；宿主会把 `menu` 遍历成侧边菜单。**上级是 `menu.parentPath`**（目录的绝对路径，如 `/infra`）—— 不是目录中文名：按名字匹配会让「改一次目录名」把所有资源甩回顶层。 |
| `GET /runtime-crud/{code}/metadata` | 取 `{ code, menu, option, metadataEditable, permissions }`；`code` 必须回显同一值，缺 `option`/`permissions` 视为无效元数据。 |
| `GET /runtime-crud/{code}/page` | 列表：`params = { ...search, orderBy, orderDirection, pageNo, pageSize }`，返回 `{ list, total }`。排序字段是 `orderBy` + `orderDirection`（`asc`/`desc`）。 |
| `POST /runtime-crud/{code}/create` | 新增，body 为整行（`cleanRow` 后）。 |
| `PUT /runtime-crud/{code}/update` | 修改，body 同上；主键取 `option.rowKey ?? 'id'`。 |
| `DELETE /runtime-crud/{code}/delete?id=…` | 删除，主键走 query。 |

- `cleanRow` 递归剥掉 Avue 注入的 `$` 开头字段（`$index`、`$cellEdit`、`$id` …）与
  `__proto__`/`constructor`/`prototype`，不修改原表单引用——写接口不会收到内部字段。
- 权限映射（`RuntimeCrud.vue` 的 `option` computed）：`permissions.create → addBtn`、
  `update → editBtn`、`delete → delBtn`、`read → viewBtn`；`read` 为假时连 `avue-crud` 都不渲染（显示 `denied` 空态）。
- 写操作前再判一次 `permissions[action]`，无权限直接报 `denied` 且**不发请求**。
- 并发安全：`resourceRevision` + `queryRevision` 双代数，旧资源/旧查询的响应一律丢弃（不做乐观覆盖）；
  删除当前页最后一条且 `currentPage > 1` 时自动回退一页；组件 `onBeforeUnmount` 调 `dispose()`。
- `initialState()` 给出完整状态：`code`、`metadata`、`rows`、`loading`、`error`、`page{currentPage,pageSize,total}`、
  `search`、`sort`、`base`、`scope`、`pick`。
- 三份过滤各有语义，刻意不合成一个：`base` 是元数据里声明的页面事实、`scope` 是左树选中的范围、
  `pick` 是「只看这一行」的临时视图。前两份进 `page` 与 `create`，`pick` **只**进 `page`
  —— 带进 `create` 会让新行被钉上别人的主键。

资源列表返回的 `menu` 会被宿主登录装配遍历成侧边菜单，菜单页仍复用本包的 `RuntimeData`。
`menu.parentPath` 缺省（或空串）= 侧栏顶层；路径上没有对应目录时宿主会按路径**逐段**补占位目录并在控制台
告警，所以「挂到 `/ops/monitor`」不会因为 `/ops` 还没建就整支消失。
其中 `runtime_resource` 是内置的“元数据管理”资源，编辑它的 `definition` 就能注册新资源；保存时
后端会先校验 JSON、资源编码、表名、字段和权限，避免写入无法被运行时解释的登记。

资源页面右上角的“元数据”按钮只对拥有 `runtime_resource:update`（或超管通配权限）的用户显示，
它直接编辑当前资源的 `definition`；“基础设施 → 元数据管理”是总入口，列出全部资源登记。

### 结构化元数据编辑器（基础信息 / 字段定义 / 高级 JSON 页签）

`definition` 在后端仍然是一段 JSON 原文（接口契约不变），但页面不再让人直接面对 16 行 JSON
文本框。两处入口共用 `frontend/MetadataEditor.vue`：

| 入口 | 位置 | 编辑对象 |
| --- | --- | --- |
| 元数据管理 | 基础设施 → 元数据管理（`/infra/runtime-resource`）→ 新增 / 编辑 | 该行的 `definition` |
| 页面元数据 | 任意运行时数据页右上角“元数据”（需 `runtime_resource:update`） | 当前资源（`resource`）的 `definition` |

编辑弹窗分三个页签，页签头固定在内容上方：

1. **基础信息**：资源编码（锁定，必须与登记编码一致）、表名、页面标题、主键、租户列；菜单
   （名称 / 路由 / 上级目录 `parentPath` / 图标 / 排序 / 显示）与四个权限点。
2. **字段定义**：页签标题带当前字段数；表格一行一列，直接编辑 `prop` / 显示名称 / 渲染类型 /
   数据库列 / 存储类型 / 必填 / 可查询 / 列表显示，支持上下移与删除；选中行后在下方编辑必填提示、
   查询方式、宽度、栅格、新增/编辑时显示，以及该列的完整 JSON（`dicData` / `children` / `format`
   等低频键都在这里）。切走再切回会恢复选中行。
3. **高级 JSON**：原文兜底；语法错误只提示、不写回表单，只有合法 JSON 对象才替换表单内容。
   切到该页签时用当前表单内容覆盖原文（「用表单内容覆盖」按钮）。查看态不显示该页签。

保存前检查（`frontend/metadata-editor.mjs` 的 `definitionProblems()`）与后端
`registrationProblemsOf()` 的 error 级判据对齐：编码 / 表名 / 字段 prop 与列名、主键存在与类型、
租户列、`menu.parentPath`、`storage.type` / `storage.defaultFrom` 等。有问题时编辑器底部一次
列出全部，弹窗保存按钮与列表提交都不会把必然 400 的定义交出去。`menu.parent`（按目录中文名匹配）
已退役：`parentPath` 缺省时编辑器会提示改写成绝对路径；`parentPath: null` 是「显式顶层」，不报退役。

**未知键原样保留**：编辑器解析原文后只改表单覆盖到的键，`split` / `base` / `children` / `testSend` /
`dicUrl` / 列上的其它校验规则都不动；打开登记后只看不改再保存，不会凭空补空标量。唯一的归一化是
「容器缺失补成对象」与「`tenantColumn` 为 `null` / 空串时删键」（后端 `parseResource` 同样按未登记
处理，语义等价）—— 所以「看一遍再保存」最多让原文少掉一个显式 `null`，不会改变实际行为。
列表里的 `definition` 单元格显示「表名 · N 个字段」，坏定义显示「定义无效」而不是整格空白。

组件契约：入参 `modelValue` 是 definition 原文，`update:modelValue` 写回原文，`invalid` 报告
「有没写回表单的坏 JSON」。Avue 的自定义表单槽只有 value、没有 setter，所以 `RuntimeCrud` 用
`definitionDraft` 接住原文，`row-save` / `row-update` 前再校验并写回提交体；提交成功才清草稿，
取消/关闭弹窗时由表单重置清空。纯逻辑在 `frontend/metadata-editor.mjs`，可以直接 `node --test`
回放（见「验证」）。
查询条件配置在 `option.column` 的字段上，例如 `{"prop":"status","search":true}`；
Avue 会据此生成查询栏，排序仍使用 `orderBy` / `orderDirection`。

### 布局：静态过滤与左树右表

两件事同样只写在 `option` 里，页面里没有「字典」「设备」这类业务词：

```json
{
  "option": {
    "base": { "deleted": 0 },
    "split": {
      "resource": "dict_type", "labelProp": "name", "valueProp": "type",
      "filterProp": "dictType", "title": "字典类型", "query": { "deleted": 0 },
      "search": { "parent": ["name"], "child": ["label"], "minLength": 1, "limit": 50 }
    }
  }
}
```

| 键 | 作用 | 进哪些请求 |
| --- | --- | --- |
| `option.base` | 本资源**永远**成立的过滤（通常是逻辑删除位 `{"deleted":0}`） | `page`、`create` |
| `option.split` | 声明左树右表：`resource` 取父表，`labelProp` 显示、`valueProp` 取值、`filterProp` 是右表的过滤字段、`query` 是父表自己的过滤（如 `{"deleted":0}`）、`title` 是左树标题、`search` 声明左树搜索 | 只影响页面布局与 `setBase` / `focus` |
| `option.split.search` | `parent` / `child` 是两侧按 `__like` 搜的字段清单，`minLength`（默认 1）是「几个字符才搜」，`limit`（默认 50）是每侧每个字段取几行；不写这个键 = 这张表的左树不画搜索框 | 搜索时的两次 `page`（父表、子表） |

- `base` 只在 `create` 时并入请求体（新行必须落在同一个范围里）；`update` / `delete` 不带它，
  否则「当前过滤范围」会被写进别人那一行。
- 左树默认选中第一项；未选中时「新增」按钮不出现（子行需要归属）。点树节点走
  `controller.setBase({ [filterProp]: 值 })`，切范围回第一页；父表取不到时只弹提示，右表保持整表可用。
- 父表分页上限 200 条：超过这个量的「树」需要懒加载，是另一套需求，不在本组件里假装支持。
- 与 `defaultSort` 一样，`option` 里没登记的能力组件不会自作主张 —— 后端排序仍由 `orderBy` /
  `orderDirection` 决定。

### 左树搜索

`option.split.search` 声明的搜索框在左树标题下（与刷新按钮同一行区）。同一个框既搜父表的
字段（`parent`，如字典类型名），也搜子表的字段（`child`，如字典项 `label`）：

- **两次请求，不是一次 `OR`。** 后端 `page()` 的多个 `prop__like` 之间是 **AND**（每个参数一条判据），
  所以「父表命中或子表命中」只能按侧各发一次再在**前端**合并。字段清单是个位数，请求量可控；
  拼一个大 `OR` 要动后端的查询语言，是另一个量级的改动。
- **命中子项要挂到它所属的父节点下。** 搜的是字典项的 `label`，用户要看的是
  「IoT 告警处理状态 › 未处理」。父表那一次 `like` 没命中的父节点用**一次** `valueProp__in` 补拉
  名称 —— 否则这些子项会挂到一个只剩编码当名的空壳节点下。
- **点子节点 = 换范围 + 只看这一行。** 走 `controller.focus()`（一次请求），不是连着调
  `setBase()` 再 `pick()`：后者会让右表先出「该父下的整页」再被替换成一行，肉眼看到闪一下。
- **关键词清空 = 回整树。** 同时松开「只看这一行」；范围与高亮都保持不变（高亮跟随范围，不跟随搜索）。
- **没有关键词就不发请求。** `minLength` 是判据本身（`isSearchKeyword`），空白也只当没搜。
- 命中行所属的父行若已被逻辑删除（`split.query` 挡掉），父节点仍会出现、用编码当名并标
  「所属分类已不可用」——「搜得到却整支消失」比「搜不到」更难查。

解析与合并都在 `frontend/split-search.mjs`（纯 `.mjs`），页面只负责画：所以「搜索发哪些请求、
怎么挂父节点」可以 `node --test` 直测，不用起浏览器。

### 查询操作符

Avue 的 `search-change` 只给出 `{ name: '泵' }`，它不知道这一列该等值还是模糊。
在列上声明 `searchOperator` 即可，控制器按元数据把键改写成 `name__like`：

```json
{ "prop": "name",       "search": true, "searchOperator": "like" }
{ "prop": "createTime", "search": true, "searchOperator": "gte"  }
{ "prop": "status",     "search": true, "searchOperator": "in"   }
```

| 操作符 | 语义 | 允许的列类型 |
| --- | --- | --- |
| （不写） | `=` 精确匹配 | 全部 |
| `like` | `%值%` 包含匹配 | `string` / `datetime` |
| `gte` / `lte` | `>=` / `<=` 闭区间 | 除 `json` / `boolean` 外 |
| `in` | 逗号分隔集合 | 全部 |

**没声明 `searchOperator` 的列一律保持等值**，老登记不需要任何改动，升级不会悄悄改变已登记资源的查询结果。

三个必须知道的边界：

- `like` 不给 `long` / `decimal` 用。把数字列文本化后 `10` 会命中 `100`，也走不了索引，所以直接回 400。
- 用户输入里的 `%` 与 `_` 会被转义并显式 `ESCAPE`。不转义时搜 `50%` 会命中全表，搜 `水泵_` 会命中所有「水泵X」。
- 两个方言的 `LIKE` 大小写行为不同（PostgreSQL 区分、SQLite 对 ASCII 不区分）。运行时在 PostgreSQL 上用 `ILIKE`，保证同一份登记在两种库上搜出同一批行。

日期区间用 `searchRange: true`：Avue 的区间数组被改写成 `createTime__gte` / `createTime__lte` 两个键。
`#toolbar` 同时给出 `search`（已翻译，例如 `username__like`）与 `rawSearch`（逐字原文）——
列表查询用前者，导出端点认业务参数名的用后者。

### 关系过滤与页面级条件

列都在主表上时，搜索栏就够了。用户页的部门不在 `system_users` 上，而在多对多边表
`system_user_dept` 里；登记用 `option.relationFilters` 把这条关系说出来：

```json
{
  "option": {
    "relationFilters": {
      "deptId": {
        "type": "long",
        "table": "system_user_dept",
        "column": "dept_id",
        "target": "user_id",
        "tree": { "table": "system_dept", "id": "id", "parent": "parent_id" }
      }
    }
  }
}
```

`?deptId=101` 会先展开 `system_dept` 的整棵子树，再渲染成
`exists (select 1 from system_user_dept where user_id = 主表.id and dept_id in (…))`。
页面的部门树只把选中值通过 `MetaTable` 的 `filter` 传给控制器；这个条件只进列表查询，
**不进新增体**（新建用户属于哪个部门由表单自己的 `deptIds` 决定）。

页面自带表单时，用 `option.actions` 关掉 Avue 的增/改/删/查看按钮（例如
`{"create":false,"update":false,"delete":false,"view":false}`），行内动作仍可走
`#menu-before`；`option.menuType: "text"` 让操作列只渲染这些自定义按钮，不出现空的下拉「更多」。
表格单元格也可以用与列 `prop` 同名的插槽整格替换（用户页的 `#status` 就是就地开关）；
没提供插槽时，声明了 `tag` 的列按元数据渲染成只读标签。

资源定义会在进程内缓存。通过运行时 CRUD 修改 `runtime_resource.definition` 时，事务提交后会立即推送新定义，
不会继续使用旧字段；宿主若直接执行 SQL 修改登记表，提交后调用 `RuntimeCrud.clearCache(code)`（或清空全部缓存）。

## 验证

```bash
node --test studio/packages/common/infra/runtime-crud/tests/*.test.mjs   # 仓库根执行，81 条
cd ui && bun run test:runtime-crud                                       # 同一条用例的宿主入口
cd ui && bun run test:runtime-crud:browser                               # Playwright 夹具，拦截 /admin-api/** 出截图
```

单测（实测 58 条全绿：含 `option.base` 合并时机、`setBase` 换范围回第一页、过滤保留 `0`/`false`、
新增时隐藏列的空串不覆盖左树范围、`focus` 只发一次请求、左树搜索的两侧取数与子项挂父节点）
与类型检查（`cd ui && bun run typecheck`）本地可跑，生产打包在 182 TeamCity 执行。

## 多文件源码图元的固定接口适配

`frontend/source-assets.mjs` 提供 `RUNTIME_CRUD_SOURCE_APIS` 和 `createRuntimeCrudSourceRequest(invokeApi)`。
五个资产标识固定为 `runtime_crud_metadata/page/create/update/delete`，对应上表五个资源操作；
URL 模板使用 `/runtime-crud/{{resource}}/<action>`，由宿主再次编码单一路径参数。请求适配器只识别
原控制器生成的编码路径、正确方法、`params/data/mode/signal`，不接收任意 URL、认证配置或第二套客户端。

源码包保留原 `RuntimeCrud.vue`、`controller.mjs`、`messages.ts`、`install.ts` 业务逻辑，
只把包内的传输层取用（`./transport.ts` 的 `HOST_REQUEST_CLIENT`）接到以下能力适配：

```js
import { createRuntimeCrudSourceRequest } from './source-assets.mjs'
export default createRuntimeCrudSourceRequest((code, variables) => scada.invokeApi(code, variables))
```

宿主必须导入五个 API 声明，并以 `config.componentProps.resource` 为图元提供必填资源。
bootstrap 使用真实 `installRuntimeCrud`，保留 Avue、axios adapter、Sortable 和完整样式；依赖精确版本来自
宿主已有声明，通过生产 npm resolver 的 `deps` 规则统一进入传递图，不能用只对测试生效的解析器覆盖。

当前 `dicData` 原样保留；存在非空 `dicUrl` 的元数据明确报“动态字典尚未登记API映射”，不得静默清空、
伪造字典或允许作者传入任意 URL。动态字典需要后续显式登记能力映射后单独验收。

构建与浏览器夹具在 `ui/scripts/runtime-crud-symbol/`，真实原组件在 `DrawingCanvas` 中执行，
通过同源 HTTP 夹具与真实接口库桥请求。`prepare.mjs` 输出源码包、来源 SHA256、完整 npm 锁与
`{version:1,assets:[5 API, SYMBOL, SCREEN]}` 数据库导入包；原文件和包内导入重写后的 SHA256 分别记录。
182 独立目录为 `/opt/runtime-crud-symbol-20261114`。模型/编译证据不能替代未完成的浏览器交互验收。


2026-11-14验收：182模型21/21（npm18、适配3），目标`vue-tsc --noEmit -p scripts/runtime-crud-symbol/tsconfig.json`通过。
最终导入包直接装入DrawingCanvas，真实输入验收6/6：metadata权限、列表/搜索/分页、新增/编辑/删除、
资源切换丢弃晚响应、403/未登记dicUrl显式拒绝、卸载取消。原RuntimeCrud/controller/install未修改；
iframe显示宽度与clientWidth不同，夹具将内部DOM坐标按iframe外框比例换算后用真实鼠标点击，非合成事件。
断开实际request adapter的负样本在第1项失败，页面显示`adapter disconnected`。没有页面异常或外网请求。

最终`assets.json` SHA256为`08cfaaabac5b84d2dde20509b5dcf2160f47fa5df7f0309a0cab0852a9910104`；
`browser-proof.json`同时包含`completed:true`、`expectedChecks:6`、同一hash及`symbolCode`。
本机取回证据`/tmp/runtime-crud-evidence/`；原182产物在独立目录的`ui/artifacts/runtime-crud-symbol/`。
SCREEN是明确标注的验收示例，`设备 空间`仅为同源HTTP夹具资源；部署实际业务时必须配置
`config.componentProps.resource`，不能把该测试输入当成真实业务资源。该切片覆盖原组件来源
`source-77a0bc20dd1b74e84080`（2026-11-18 源码目录由 `frontend/` 迁到 `frontend/` 后按新路径重算；旧值
`source-98381098b48e67dc8a14` 对应迁移前路径，已不在当前产物中），不凭独立示例code额外计算原页面数量。

```sh
# 182隔离仓库根执行
node --test studio/packages/common/infra/runtime-crud/tests/source-assets.test.mjs studio/packages/biz/scada-symbols/tests/npm.test.mjs
cd ui
node node_modules/vue-tsc/bin/vue-tsc.js --noEmit -p scripts/runtime-crud-symbol/tsconfig.json
node scripts/runtime-crud-symbol/prepare.mjs
CHROME_EXECUTABLE=... node scripts/verify-runtime-crud-symbol.mjs
RUNTIME_CRUD_NEGATIVE=adapter CHROME_EXECUTABLE=... node scripts/verify-runtime-crud-symbol.mjs
```
