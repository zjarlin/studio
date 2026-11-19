# 系统基础页面包

包名 `@zjarlin/system-foundation-ui`：参数配置、字典（类型 + 数据）、岗位三个基础域页面。

## 页面

列表页 / 表单页 / 详情页分组：

| 页面 | 组件路径 | 后端 component |
| --- | --- | --- |
| 参数配置（列表页） | [frontend/views/infra/config/index.vue](frontend/views/infra/config/index.vue) | `infra/config/index` |
| 参数配置表单（新增/编辑） | [frontend/views/infra/config/ConfigForm.vue](frontend/views/infra/config/ConfigForm.vue) | 无（列表页弹窗） |
| 字典管理（列表页） | [frontend/views/system/dict/index.vue](frontend/views/system/dict/index.vue) | `system/dict/index` |
| 字典类型表单 | [frontend/views/system/dict/DictTypeForm.vue](frontend/views/system/dict/DictTypeForm.vue) | 无（列表页弹窗） |
| 字典数据（列表页，按类型下钻） | [frontend/views/system/dict/data/index.vue](frontend/views/system/dict/data/index.vue) | 无独立菜单（`hidden`，路径 `/dict/type/data/:dictType`） |
| 字典数据表单 | [frontend/views/system/dict/data/DictDataForm.vue](frontend/views/system/dict/data/DictDataForm.vue) | 无（列表页弹窗） |
| 岗位管理（列表页） | [frontend/views/system/post/index.vue](frontend/views/system/post/index.vue) | `system/post/index` |
| 岗位表单 | [frontend/views/system/post/PostForm.vue](frontend/views/system/post/PostForm.vue) | 无（列表页弹窗） |

- 字典是「类型 → 数据」两级：`system/dict/index.vue` 的路由记录名是 `SystemDictType`（取同文件 `defineOptions({ name })`，不用写进 `v-meta`），
  行操作跳到隐藏页 `SystemDictData`（`/dict/type/data/:dictType`），两页共用同一个 `dict.type` 接口取类型。
- 参数配置页的 `InfraConfig` 同时提供 `getValueByKey(key)`，是宿主读系统参数的官方入口。
- 四个列表页都用 Element Plus 原生 `el-form` + `ContentWrap` 写法，没有走 `runtime-crud`。

## 入口与依赖

[pages.ts](pages.ts)：

```ts
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
```

`peerDependencies`：`vue@^3.5`、`element-plus@^2.9`、`@zjarlin/system-api`、`@zjarlin/ui-kit`
（页面用到 `@ui-kit/host`、`@ui-kit/utils/{constants,download,format-time}`）。

接口子路径：`@zjarlin/system-api/infra/config`、`@zjarlin/system-api/system/dict/dict.type`、
`@zjarlin/system-api/system/dict/dict.data`、`@zjarlin/system-api/system/post`。
后端 `studio/lib/system/foundation` 的 `routeKey` 分别是 `/infra/config`、`/system/dict-type`、
`/system/dict-data`、`/system/post`。

## 装配方式

由后端菜单 `component`（`infra/config/index`、`system/dict/index`、`system/post/index`）解析到本包页面；
宿主导入 `@zjarlin/system-foundation-ui` 即得到页面表，不需要第二份路由配置。
字典数据页是唯一「有页面、无菜单」的入口：`v-meta` 只写 `name`，`hidden: true` 与带参数的 `path`
（`/dict/type/data/:dictType`）写在包根 `pages.config.json` 的 `pages`，于是它可路由但不出现在导航里。

## 验证

```bash
cd ui && npm run typecheck
```

本仓构建与测试在 182 TeamCity 执行，本机不做构建。

## 后端半边（字典与系统参数的读侧）

`backend/` 迁入 Kotlin `studio/lib/system/foundation` 的**读**端点，挂在旧 `/admin-api/**`
适配器的 `LegacyRouteModule` 上（`routeKey` 与 Kotlin `Controller.routeKey` 逐字一致）：

| routeKey | 端点 | service 方法 |
| --- | --- | --- |
| `/system/dict-data` | 六个 `SIMPLE_LIST` 别名（`simple-list` / `list` / `list-all` / `list-simple` / `list-all-simple` / `list-by-condition` 的 `GET`） | `dictDataSimpleList` |
| | `GET /page` | `dictDataPage` |
| | `GET /type?type=` | `dictDataByType` |
| | `GET /get?id=` | `dictDataGet` |
| | `POST /list-by-condition` | `dictDataListByCondition` |
| `/system/dict-type` | 六个 `SIMPLE_LIST` 别名 | `dictTypeSimpleList` |
| | `GET /page`、`GET /get?id=`、`POST /list-by-condition` | `dictTypePage` / `dictTypeGet` / `dictTypeListByCondition` |
| | `GET /jdbc2enum-options` | `dictJdbc2EnumOptions` |
| `/infra/config` | 六个 `SIMPLE_LIST` 别名 | `configSimpleList` |
| | `GET /page`、`GET /get?id=`、`POST /list-by-condition` | `configPage` / `configGet` / `configListByCondition` |
| | `GET /get-value-by-key?key=` | `configValuesByKey` |

写侧（`create` / `update` / `delete` / `delete-list` / `upsert` / `export-excel`）与 `/system/post`
**未迁移**，打过来是 404 `请求地址不存在`，与迁移前一致。

| 文件 | 职责 |
| --- | --- |
| [backend/contract.ts](backend/contract.ts) | 结构类型 DB 契约、行类型、五个视图类型、`FoundationPage<T>`、`FoundationApi`（15 方法） |
| [backend/rows.ts](backend/rows.ts) | `dateTimeText` / `longText` / `intOf` / `boolOf` / `optionalText` 与五个 view 映射 |
| [backend/parameters.ts](backend/parameters.ts) | `identifierOf` / `dictionaryTypeOf` / `configKeyOf` / `pageNumberOf` / `pageSizeOf` / `optional*Of` |
| [backend/service.ts](backend/service.ts) | `FoundationService`、条件拼接、`LIKE` 与五条 `ORDER BY` 常量 |
| [backend/route.ts](backend/route.ts) | 三个 `LegacyRouteModule`、`SIMPLE_LIST_PATHS` 展开、重复键与条件参数解析 |

维护约束见 [AGENTS.md](AGENTS.md)。
