# 设置中心：配置中心 + 数据库连接

`@zjarlin/database-settings` 承载设置中心里的两个页签，都只对宿主租户超级管理员可见。

- **配置中心**：维护 `infra_config` 中 `category = env` 的键值，字段为键、值、描述和是否
  可删除。页面经 `ConfigCenterManagementService` 调用现有 `/infra/config` CRUD，服务端的
  `ConfigCenterService` 则提供 `getEnv(key)` / `listEnv()` 给业务插件与宿主启动使用。
- **数据库连接**：查看当前/下次启动的连接、做连通性自检后保存为覆盖文件、恢复部署配置。
  页面经 `DatabaseSettingsService` 调 `/system/database-connection`；服务端是
  `ConnectionSettingsService`。

配置中心值优先于 `.env`；数据库、SQLite、MinIO 和存储路径的标准键集中在
`@zjarlin/config-center/shared`。数据库连接键作为连接引导记录，存储和 MinIO
键可在业务库连接后覆盖运行期读取；数据库连接键不能热切换当前连接池。

数据库连接覆盖只影响**下一次启动**：它不能在当前进程热切换连接池。首次启动必须使用
`.env`/构建目标连接业务库，连接成功后才能读取配置中心。桌面构建固定 SQLite，Web 构建固定
PostgreSQL。没有绑定 `DATABASE_DEPLOYMENT` 的形态（浏览器预览、契约夹具）里，服务仍在但
`available` 为 `false`，Controller 以 `routeApp: undefined` 退出，三条路径保持 404。

## 后端的身份从哪儿来

三条端点的三道闸门在 `ConnectionSettingsService.authorize()` 里，它**不收形参**：

```ts
// 路由处理器
.get('', async () => { await api.authorize(); return api.state() })

// 服务
async authorize(): Promise<void> {
  const context = currentHttpContext()      // ← 本次分发的流程上下文
  …
}
```

「谁在调」不再靠一层层传 `HttpContext`：`RouteApp.handle` 在分发前建帧
（`AsyncLocalStorage`），所以并发请求不串号，而定时任务 / 启动期 / 单测直接调
`authorize()` 时没有帧 → 401（与「无主体」同一句，不会把越权洗成合法）。

单测直接调服务要自己建帧：

```ts
import { runInCall } from '@zjarlin/platform-http/backend'

const authorize = () => runInCall({ context, label: 'case' }, () => service.authorize())
```

第一次跑 `authorize()` 时如果不建帧，得到的是 `authentication` 而不是「装配错了」——
`tests/connection-settings.test.ts` 的第三道闸门用例把这条也钉住了。

## 入口只有一个，页签有两个

**顶栏齿轮 → 设置中心**，本包在抽屉里贡献两个页签：「配置中心」与「数据库连接」。

本包**不贡献顶栏按钮**。曾经还有一条数据库图标，点它与点齿轮打开的是同一个抽屉的同一个
页签，顶栏并排两个「设置中心」，用户分不清该点哪个（`ui/test/database-settings-entry.test.ts`
守着这条）。判据是「顶栏图标位按目的地分配」：租户、插件市场、设置中心各一个，同一个目的地
不做第二个快捷键；要缩短路径就改页签标题或页面内的 `OPEN_SETTINGS(tab)` 调用，不要再加图标。

反方向的错也踩过一次：7ddbe14a 把「数据库连接」页签整页换成「配置中心」，
`ConnectionSettings.vue` 从此没有入口，而后端 `/system/database-connection` 仍在 ——
用户改不了主库连接，界面看起来只是「这功能没了」。**「一个入口」说的是顶栏，不是页签数**：
两个页签写的是两件事（`infra_config` 的键值 / 下次启动连哪个库），写入面、失败模式与生效
时机都不同，缺一个就等于那块能力没有 UI。

## 前端文件

| 文件 | 用途 |
| --- | --- |
| `frontend/starter.ts` | `@Single(MarketPluginStarter)`：`contribute()` 两条设置页签（配置中心、数据库连接），两者共用会话判据（宿主租户超管、已登录、非跨租户代访问） |
| `frontend/ConfigCenter.vue` | 「配置中心」页签正文：`infra_config` 的 `env` 键值增删改 |
| `frontend/ConnectionSettings.vue` + `frontend/messages.ts` | 「数据库连接」页签正文：当前 / 下次启动连接、连通性自检后保存、恢复部署配置；对应后端 `/system/database-connection` |
