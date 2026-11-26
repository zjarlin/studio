# 配置中心管理页

`@zjarlin/database-settings` 承载配置中心管理页：超级管理员可在设置中心维护
`infra_config` 中 `category = env` 的键值，字段为键、值、描述和是否可删除。页面经
`ConfigCenterManagementService` 调用现有 `/infra/config` CRUD，服务端的 `ConfigCenterService`
则提供 `getEnv(key)` 给业务插件注入使用。

配置中心值优先于 `.env`；数据库、SQLite、MinIO 和存储路径的标准键集中在
`@zjarlin/config-center/shared`。数据库连接键作为连接引导记录，存储和 MinIO
键可在业务库连接后覆盖运行期读取；数据库连接键不能热切换当前连接池。

数据库连接覆盖接口仍作为兼容引导保留：它不能在当前进程热切换连接池。首次启动必须使用
`.env`/构建目标连接业务库，连接成功后才能读取配置中心。桌面构建固定 SQLite，Web 构建固定
PostgreSQL。
