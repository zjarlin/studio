# 系统日志页面包

包名 `@zjarlin/system-logger-ui`：API 访问日志、API 错误日志、登录日志、操作日志四个只读审计页面。
页面通过 [pages.ts](pages.ts) 注册，由应用壳后端菜单装配；公共约束见 [系统 UI 指南](../../../AGENTS.md)。

## 页面

每个页面都是「列表 `index.vue` + 同目录详情弹窗」两件套，详情不是独立路由，而是 `Dialog` 打开：

| 页面 | 列表组件 | 详情组件 | 路由 | 路由记录名（`defineOptions({ name })` 推导） |
| --- | --- | --- | --- | --- |
| API 访问日志 | [apiAccessLog/index.vue](frontend/views/infra/apiAccessLog/index.vue) | [ApiAccessLogDetail.vue](frontend/views/infra/apiAccessLog/ApiAccessLogDetail.vue) | `/infra/apiAccessLog` | `InfraApiAccessLog` |
| API 错误日志 | [apiErrorLog/index.vue](frontend/views/infra/apiErrorLog/index.vue) | [ApiErrorLogDetail.vue](frontend/views/infra/apiErrorLog/ApiErrorLogDetail.vue) | `/infra/apiErrorLog` | `InfraApiErrorLog` |
| 登录日志 | [loginlog/index.vue](frontend/views/system/loginlog/index.vue) | [LoginLogDetail.vue](frontend/views/system/loginlog/LoginLogDetail.vue) | `/system/loginlog` | `SystemLoginLog` |
| 操作日志 | [operatelog/index.vue](frontend/views/system/operatelog/index.vue) | [OperateLogDetail.vue](frontend/views/system/operatelog/OperateLogDetail.vue) | `/system/operatelog` | `SystemOperateLog` |

- 四个页面都只写 `v-meta="{ parentName: '系统管理', name: '登录日志' }"`（`infra/*` 的 parentName 为「基础设施」）：
  目录 URL 取宿主 `ui/pages.config.json` 的 `directories`（`基础设施 → /infra`、`系统管理 → /system`），
  页面段按文件位置推导，`page: true` / `path` / `hidden` 一个都不用写。
  上表里的路由是**推导结果**，不是手写值。目录写在宿主而不是某个页面里：那个页面随包下线时，
  旧目录行会因 URL 漂移而停用，角色对目录的授权也一并失效。功能字段要覆盖时写包根
  `pages.config.json` 的 `pages`。
- API 错误日志是唯一有写操作的页面：`updateApiErrorLogPage(id, processStatus)` 落「处理状态」。
- 操作日志用 `@ui-kit/system-services/system/user` 的 `getSimpleUserList()` 填「操作人」下拉，
  这是本包唯一一次跨到 user 子路径的依赖。
- 通用件全部来自 `@ui-kit`：`@ui-kit/utils/download`（导出 Excel）、
  `@ui-kit/utils/format-time`（`formatDate`）、`@ui-kit/host`（`DICT_TYPE` / `getIntDictOptions`）。

> 「调度日志」（原 `infra/job/logger`）已于 2026-11-12 删除：后端从未有 `/infra/job-log` 接口
> （`lib/system/logger` 里没有对应 Controller），页面只剩两个进不了菜单目录的孤儿权限码。
> 若将来要恢复定时任务与执行日志，先在新后端把 job 模块落库成 API，再连页面一起加回来。

## 接口

REST 客户端不在这里实现；页面经 `resolveSystemServices(inject)` 取对应的 service
（`apiAccessLog` / `apiErrorLog` / `loginLog` / `operateLog` / `user`），不直接 import 运行期 API：

| 页面 | 前端子路径 | 后端 `routeKey` | 实际调用 |
| --- | --- | --- | --- |
| API 访问日志 | `@ui-kit/system-services/infra/apiAccessLog` | `/infra/api-access-log` | `GET /page`、`GET /export-excel` |
| API 错误日志 | `@ui-kit/system-services/infra/apiErrorLog` | `/infra/api-error-log` | `GET /page`、`PUT /update-status`、`GET /export-excel` |
| 登录日志 | `@ui-kit/system-services/system/loginLog` | `/system/login-log` | `GET /page`、`GET /export-excel` |
| 操作日志 | `@ui-kit/system-services/system/operatelog` | `/system/operate-log` | `GET /page`、`GET /export-excel` |
| 操作人筛选 | `@ui-kit/system-services/system/user` | `/system/user` | `GET /simple-list` |

后端实现在 `studio/lib/system/logger`（`generated/controller/{ApiAccessLog,ApiErrorLog,LoginLog,OperateLog}Controller.kt`），
`routeKey` 与上表「后端」一列一一对应。

## 入口与依赖

[pages.ts](pages.ts) 只有一行：

```ts
export const pages = import.meta.glob('./frontend/views/**/*.{vue,tsx}')
```

`peerDependencies`：`vue@^3.5.0`、`element-plus@^2.9.0`、`@ui-kit/system-services`、`@zjarlin/ui-kit`
（见 [package.json](package.json)）。宿主 `ui/package.json` 以 `file:../studio/packages/system/system-logger` 安装本包。
本包不自己存路由、不发原始 HTTP，也没有 `frontend/api` 转发层。

## 验证

```bash
cd ui && npm run typecheck
```

本包没有 `test` 脚本，验证随宿主：`cd ui && npm run typecheck` 本地可跑；生产打包在 182 TeamCity 执行，产物与页面目录由 `pageCatalog()` 采集。
