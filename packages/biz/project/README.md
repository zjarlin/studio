# 业务项目上下文（`@zjarlin/project-ui`）

`iot_project` 及其成员关系在前端的唯一实现：可访问项目列表、当前项目、URL 同步与首次进入门禁。

## 归属：为什么是 `biz` 而不是 `system-tenant`

- **租户 ≠ 项目**。租户是数据隔离边界（`tenant_id`），项目是租户**内部**的子维度：
  后端 `iot_scada_state` / `iot_scada_asset` 的主键就是 `(project_id, tenant_id)`，
  `iot_project` 本身反而没有 `tenant_id` 列（`V1000.38035534.20260729140537__model_jimmer_generated.sql` 里显式 `DROP COLUMN`）。
- 所以「全局租户切换」属于 `packages/system/system-tenant`，「项目切换」属于本包；
  把项目塞进 `system-tenant` 会让 `system` 反向依赖 `biz` 的领域概念。

## 消费方式

```ts
import {
  ensureProjectContext,
  loadProjects,
  projectContext,
  ProjectSelect
} from '@zjarlin/project-ui'
```

- 宿主启动后调用一次 `loadProjects()`；必须 `await` 的入口用 `ensureProjectContext()`（12s 超时，失败不锁路由）。
- 顶栏挂 `ProjectSelect`，`projectContext.id` 是唯一真相源。
- 页面组用 `ProjectContext` 包一层：未选项目时显示选择空态，已选时透传默认插槽。
- 需要「先有项目才能进入」的路由用 `requiresProject(route)` 判定。

## 身份键与租户切换

上下文以 `被访问租户/用户` 为身份键（`sessionStorage` 里按这个键记住上次选择），
其中「被访问租户」取 `getVisitTenantId()`（`visit-tenant-id`），缺席时才回落 `getTenantId()`。
用登录租户拼键是错的：超管把被访问租户切到 B 后登录租户不变，键不变 → 旧清单被判为有效 →
A 租户的 project id 被带进 B 租户的请求。单租户部署两者相等，行为不变。

键变化时旧上下文整体作废并重拉 —— 换租户后绝不能拿上一个租户的 project id 去打新租户接口
（后端 `Security.kt` 会对 `visit-tenant-id` 做权限校验，`project-id` 落到 `CallContext.visitProjectId` 参与 CRUD 收窄）。

宿主侧的联动是 `sessionRevision`：`ui/src/features/account/session.mjs` 的 `sameSessionIdentity`
把 `visitTenantId` 算进身份键，切租户即 `sessionRevision++`，`main.ts` 的 watch 随即
`resetProjectContext()` + `loadProjects(true)`。

## 单项目 / 多项目

同一套代码同时覆盖两种形态：只有一个可访问项目时列表里只有一项，选择器退化成只读标签，
`ensureProjectContext()` 会自动补齐，不要求用户手动选；出现第二个项目后无需改代码即可切换。
