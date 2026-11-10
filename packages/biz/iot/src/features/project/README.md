# 项目上下文

复用业务项目 `iot_project` 及项目成员关联。登录后的业务页面先确定当前项目；全局头部负责切换，组态工作台只消费该上下文。项目管理和系统管理可在未选项目时访问。

顶部选择器及首次选择空态提供“项目管理”图标，导航到权限菜单注册的 `IotProjectGenerated` 页面。未授权该菜单的用户不显示入口；路由沿用 Vue Router，因此保留画面未保存离开保护。下拉展开及离开项目管理时刷新可访问项目，新增或改名后无需重新登录。列表、表单、详情与 API 来自 `iotProject` 的 PostgreSQL 元数据及前端编译器。

URL 的 `project` 为业务项目 ID，优先于当前选择和按用户保存的会话偏好。没有已保存偏好时默认选中可访问列表的第一个项目，登录后无需先手动选择。无权限或不存在的链接显示错误，不自动切换到其他项目。切换后清理旧画面、设备和页码，重建页面缓存；未保存组态由原路由离开保护确认。

`GET /iot/project/accessible` 仅返回当前用户所属、创建的项目；平台超级管理员可访问所有有效项目。网关及桌面在操作前通过 `/iot/project/access` 校验项目成员资格。运行时图纸和模板按业务项目隔离，不创建或修改独立的工程注册表。

## 为什么在 `biz/iot` 而不是应用壳

项目上下文是**业务能力**，不是壳装配：`AGENTS.md`「IoT 与项目业务：`studio/lib/biz/{iot,...}`」与前端 `studio/packages/biz/iot` 是同一归属。

- 只读三个宿主端口：`@ui-kit/http`（请求门面）、`@ui-kit/host` 的 `getTenantId` / `useUserStore` / `useI18n`，不 import `@/config`、`@/store`、`@/utils`。
- 局部词条 `messages.ts` 只放本功能独有的「项目管理」；`scada.*` 全局词条由宿主 locales 注入后回落。
- 应用壳（`ui/src`）只保留装配：路由守卫、axios 注入 `getProjectId`、`AppView` 首屏门禁、顶栏选择器挂载点。
