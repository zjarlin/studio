# @zjarlin/system-api

系统管理 / 基础设施 REST 客户端的**唯一实现**：34 个 TS 模块，全部只做「拼 URL + 调请求门面」。
页面包（`studio/packages/biz|system`）与应用壳都只依赖本包，直接
`import * as XxxApi from '@zjarlin/system-api/...'`；宿主不再保留 `frontend/api/**` 转发别名。
本包无页面、无 `pages.ts`、不进 `pageCatalog()`。

## 后端半边

同一包还提供 `@zjarlin/system-api/backend` 与 `@zjarlin/system-api/shared`：前者是
`/admin-api/**` 兼容信封、认证/runtime tRPC router 与 REST 映射器，后者是供宿主注入的
认证和 runtime 接口。后端半边不读取数据库、JWT 密钥或宿主环境配置，也不依赖
`backend-ts`；宿主显式注入 `system-auth`、`system-runtime-crud` 与请求上下文解析器。

数据库迁移、令牌签发和 runtime SQL 分别留在各自的 system 包。所有后端验证在 182
TeamCity 执行，Mac mini 只做静态检查。

### 适配器只做四件事

租户头校验 → 路由匹配 → 鉴权 → 分发。四段次序固定，细节与「为什么」见
[AGENTS.md](AGENTS.md#鉴权与错误)；这里只记两条最容易踩的：

- **适配器不知道业务路径**。每个功能包自带 `routes: readonly LegacyRouteSpec[]`，
  适配器按 `routeKey` 最长前缀分发。新增端点必须**同时**登记 `routes` 与实现 `handle` ——
  只写 `handle` 的症状是「单测直接调 `handle` 绿、打真宿主 404」，两种响应逐字相同。
- **三种无主体响应互不重叠**：命中但无令牌是 `http=200 code:401`（`未登录或令牌已失效`）、
  静态路径方法不对是真 HTTP `405` 空体、路径不存在是 `http=404 请求地址不存在`。

## 约定

- 请求走 `import request from '@ui-kit/http'`（可注入门面）。宿主启动时用
  `configureHttpClient()` 注入自己的传输层：iot-platform 注入 axios 实现
  （`@ui-kit/http/axios`），本仓库 water-treatment 注入它自己的 fetch 客户端
  （`@ui-kit/config/axios` 的 `createRequestClient`）。未注入时门面直接抛
  `[@ui-kit/http] 未注入请求实现`，不会静默失败。
- 路径按后端契约分层：`frontend/system/**`、`frontend/infra/**`，目录下的 `index.ts` 即模块入口。
- 对外导出：`@zjarlin/system-api/system/user`、`@zjarlin/system-api/infra/file` 等，
  由 [package.json](package.json) 的 `exports` 两条通配（`./infra/*`、`./system/*`）给出。
- 唯一运行期依赖是 `dayjs`（`peerDependencies`，见 package.json），其余全部来自 `@ui-kit`。
- 宿主侧**没有** `frontend/api/**` 转发层：宿主源码直接引用本包，
  **不允许**再复制实现或手写别名。

## 子路径 → 后端路径

后端列取 `studio/lib/**` 里 Controller 的 `override val routeKey`（已逐个核对）。

### infra（基础设施）

| 子路径 | 后端 `routeKey` | 主要导出 |
| --- | --- | --- |
| `@zjarlin/system-api/infra/apiAccessLog` | `/infra/api-access-log` | `getApiAccessLogPage`、`exportApiAccessLog` |
| `@zjarlin/system-api/infra/apiErrorLog` | `/infra/api-error-log` | `getApiErrorLogPage`、`updateApiErrorLogPage`、`exportApiErrorLog` |
| `@zjarlin/system-api/infra/config` | `/infra/config` | `getConfigPage`、`getConfig`、`getConfigKey`、`create/update/delete/deleteList`、`exportConfig` |
| `@zjarlin/system-api/infra/file` | `/infra/file` | `getFilePage`、`createFile`、`updateFile`、`deleteFile(List)`、`uploadFolder`、`getFilePresignedUrl` |
| `@zjarlin/system-api/infra/fileConfig` | `/infra/file-config`（⚠ 本仓库内无 Controller） | `getFileConfigPage/get/create/update/delete(List)`、`updateFileConfigMaster`、`testFileConfig` |

### system（系统管理）

| 子路径 | 后端 `routeKey` | 说明 |
| --- | --- | --- |
| `.../system/user` | `/system/user` | 分页、增删改、导出、导入模板、`importUsers`、`resetUserPassword`、`updateUserStatus`、`getSimpleUserList` |
| `.../system/user/profile` | `/system/user` | 个人资料三件套：`getUserProfile`、`updateUserProfile`、`updateUserPassword` |
| `.../system/user/socialUser` | `/system/social-user`、`/system/auth/social-auth-redirect` | 三方账号绑定/解绑与授权跳转 |
| `.../system/dept` | `/system/dept` | 部门树/CRUD，含 `getSimpleDeptList` |
| `.../system/role` | `/system/role` | 角色 CRUD、`updateRoleStatus`、导出 |
| `.../system/post` | `/system/post` | 岗位 CRUD、导出 |
| `.../system/menu` | `/system/menu` | 菜单树/CRUD，以及 `moveMenu`、`hasMenuDefaults`、`resetMenuDefaults` |
| `.../system/permission` | `/system/permission` | 角色-菜单、角色-数据范围、用户-角色三组分配接口 |
| `.../system/area` | `/system/area` | `getAreaTree`、`getAreaByIp` |
| `.../system/tenant` | `/system/tenant` | 租户 CRUD、`getTenantList`（`GET /simple-list`）、导出 |
| `.../system/tenantPackage` | `/system/tenant-package` | 租户套餐 CRUD、`getTenantPackageList` |
| `.../system/dict/dict.type` | `/system/dict-type` | 字典类型（注意：是文件不是目录 index，`dict/` 下没有 `index.ts`） |
| `.../system/dict/dict.data` | `/system/dict-data` | 字典数据，含 `getDictDataByType` |
| `.../system/loginLog` | `/system/login-log` | 登录日志分页 + 导出 |
| `.../system/operatelog` | `/system/operate-log` | 操作日志分页 + 导出 |
| `.../system/notice` | `/system/notice` | 公告 CRUD、`pushNotice`、`getNoticeReadStats`、`remindNotice`，另带等级常量 |
| `.../system/notify/template` | `/system/notify-template` | 站内信模板 CRUD、`sendNotify` |
| `.../system/notify/message` | `/system/notify-message`（⚠ 本仓库内无 Controller） | 我的消息分页、已读、未读列表/计数，另带类型常量 |
| `.../system/mail/account` | `/system/mail-account` | 邮箱账号 CRUD、`getSimpleMailAccountList` |
| `.../system/mail/template` | `/system/mail-template` | 邮件模板 CRUD、`sendMail` |
| `.../system/mail/log` | `/system/mail-log` | 邮件日志只读分页 + 详情 |
| `.../system/sms/smsChannel` | `/system/sms-channel` | 短信渠道 CRUD + `getSimpleSmsChannelList`（`export function` 写法，唯一非箭头函数导出） |
| `.../system/sms/smsTemplate` | `/system/sms-template` | 短信模板 CRUD、`sendSms`、导出 |
| `.../system/sms/smsLog` | `/system/sms-log` | 短信日志只读分页 + 导出 |
| `.../system/oauth2/client` | `/system/oauth2-client` | OAuth2 应用 CRUD |
| `.../system/oauth2/token` | `/system/oauth2-token` | 访问令牌分页 + 删除 |
| `.../system/social/client` | `/system/social-client`（⚠ 本仓库内无 Controller） | 三方应用 CRUD |
| `.../system/social/user` | `/system/social-user`（⚠ 本仓库内无 Controller） | 三方用户只读分页/详情 |
| `.../system/llm` | `/system/llm-config`、`/system/llm-prompt`、`/system/llm-agent`（⚠ 本仓库内无 Controller） | `LlmConfigApi`、`LlmPromptApi`、`LlmAgentApi`（`form-fill`） |

- ⚠ 标记的模块在 `studio/lib/**` 与 `backend/src` 里都搜不到对应 `routeKey`，属于上游（iot-platform）
  或尚未落地的后端；前端已按上表路径写死，接后端时不要改前端路径。
- 运行期数据页（Avue 元数据驱动的 CRUD）**不在本包**，属 `@zjarlin/runtime-crud-ui`；
  本包只覆盖 `frontend/system/**` 与 `frontend/infra/**` 两层，没有 `runtime` 子路径。

## 新增接口

1. 在对应目录加/改 TS 模块，`import request from '@ui-kit/http'`，函数体保持「拼 URL + 返回 `request.x`」，
   不写业务逻辑、不缓存、不弹提示（提示归调用方）。
2. 页面包直接 `import * as XxxApi from '@zjarlin/system-api/system/xxx'`。
3. 宿主需要新接口时同样直接 import，不要重建 `frontend/api` 转发别名。

## 验证

```bash
cd ui && npm run typecheck
```

`vue-tsc` 的 `tsconfig.json` 里把 `@zjarlin/system-api/*` 直接映射到本包 `frontend/*`，所以类型错误在宿主类型检查里就能暴露。
本机不做构建：构建在 182 TeamCity 上执行。
