# @zjarlin/runtime-crud-ui

把后端 `runtime_resource(code, definition)` 的 **Avue option 元数据**解释执行成 CRUD 页面：
列、表单字段、字典、校验、行内编辑、子表、分页、排序、搜索全部由后端定义驱动，业务页面零代码。
后端加一条资源 → 前端选到就能增删改查，权限位由后端 `permissions` 下发。

## 组成

| 入口 | 内容 |
| --- | --- |
| `@zjarlin/runtime-crud-ui` | `src/RuntimeCrud.vue` 单资源 CRUD：props `resource`（即 `code`）；内部接 `avue-crud` 与 controller。 |
| `./pages` | `pages.ts`：`import.meta.glob('./src/views/**/*.vue')`，交给宿主的 page-catalog 插件生成路由。当前只有 `src/views/data/index.vue`（资源选择页，路径 `/infra/data`，组件名 `RuntimeData`）。 |
| `./install` | `install.ts`：`installRuntimeCrud(app)`，注册 Avue 并注入字典用的 axios 适配器。 |
| `src/controller.mjs` | 纯逻辑：`initialState`、`cleanRow`、`createController(request, state, messages)`；`.mjs` + `controller.d.mts` 供 TS 使用。 |
| `src/messages.ts` | `zh-CN` / `en-US` 本地词条（`resource`/`choose`/`empty`/`denied`/`failed`/`invalid`/`missingId`/`remove`/`confirm`/`cancel`/`retry`）。 |

## 安装

```ts
// ui/src/main.ts —— createApp 之后、mount 之前
import { installRuntimeCrud } from '@zjarlin/runtime-crud-ui/install'
installRuntimeCrud(app)
```

`install.ts` 用 `axios.create({ adapter })` 只提供 Avue 需要的调用形状，adapter 把字典请求转给
`@ui-kit/http`（宿主的传输层：水处理是 fetch，其它宿主可以是 axios）。注释明确：
**「字典仍走宿主传输层；Axios 只提供 Avue 所需的调用形状，不建立第二套会话」**——不另建 token、
不另建 baseURL、不产生第二个拦截器链。adapter 只允许 `get/post/put/delete`，其它方法直接抛错；
字符串 `data` 会先 `JSON.parse` 再交给 `request`。同时 `Object.assign(window, { Sortable })` 并
`app.use(Avue, { axios: client })`，样式来自 `@smallwei/avue/dist/index.css`。

宿主接入点：`ui/src/main.ts` 调 `installRuntimeCrud(app)`，`ui/vite.config.ts` 把
`@zjarlin/runtime-crud-ui` alias 到本包 `src/`，`pages.ts` 由 page-catalog 插件收集成路由。
组态侧另有 `studio/packages/biz/scada-ui/src/project-assets/ResourceBindingEditor.vue` 复用同一批
`/runtime-crud/*` 接口做数据绑定选源。

## 元数据与接口契约

固定前缀 `/runtime-crud`（`controller.mjs` 的 `endpoint(code, action)`，`code` 走 `encodeURIComponent`）：

| 方法 + 路径 | 用途 |
| --- | --- |
| `GET /runtime-crud/resources` | 资源选择页取 `{ code, label }[]`。 |
| `GET /runtime-crud/{code}/metadata` | 取 `{ code, option, permissions }`；`code` 必须回显同一值，缺 `option`/`permissions` 视为无效元数据。 |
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
  `search`、`sort`。

## 验证

```bash
node --test studio/packages/common/runtime-crud/src/controller.test.mjs   # 仓库根执行，6 条
cd ui && npm run test:runtime-crud                                       # 同一条用例的宿主入口
cd ui && npm run test:runtime-crud:browser                               # Playwright 夹具，拦截 /admin-api/** 出截图
```

本机只跑单测与类型检查（`cd ui && npm run typecheck`），构建在 182 TeamCity 执行。
