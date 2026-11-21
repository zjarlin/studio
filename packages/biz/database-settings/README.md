# 主数据库连接

管理端直接依赖 `@zjarlin/database-settings` 即可。包的 [`./di` 入口](di.ts) 导出 HTTP 服务和 [DatabaseSettingsStarter](frontend/starter.ts)；后者用 `@Single(MarketPluginStarter)` 一次注册右上角按钮与设置页签，不需要在壳里挂组件。超级管理员可点右上角数据库图标，或进入 **设置中心 → 数据库连接**。它不是用户偏好，不参与设置中心的自动保存。匿名页面不显示；服务端要求真实登录、本租户非代访问、宿主租户（`DEFAULT_TENANT_ID`）和仍然有效的 `super_admin` 角色。

**当前连接**是本进程启动时的目标。**检查并保存**先检查候选，再保存为下次启动配置，不切换正在处理请求的连接池，也不执行迁移。PostgreSQL 检查限时连接和 `SELECT 1`；输入完整的新连接串，密码不会回显，不会把旧密码发送给新主机。SQLite 只能选择部署 `SQLITE_LOCATION` 同目录中已有的、可读写的 SQLite 文件，不能输入任意路径。连通性不保证新库的迁移或账号初始化成功。

- 首次没有覆盖文件时直接使用后端环境配置；无须写初始行或生成文件。前端请求经过宿主的 `apiBase` 和认证客户端，不依赖前后端同源。跨域部署请使用 HTTPS 并设置 `CORS_ALLOWED_ORIGINS`。
- `GET /system/database-connection` 只返回当前/下次目标和待重启状态。`PUT` 校验并保存，`DELETE` 恢复部署默认值，均在宿主 API 前缀下。此接口与匿名 `/system/app-config` 无关。
- 覆盖文件默认在部署的 SQLite 数据目录下，名为 `.database-connection.json`，可用 `DB_SETTINGS_FILE` 指向私有持久卷。文件可能含密码，禁止位于静态资源目录或纳入版本控制；Unix 创建模式 `0600`，Windows 按服务账号限制目录 ACL。多实例需统一分发配置并逐实例重启。
- 保存后由运维重启后端。若目标库导致启动失败，移走覆盖文件并重启即可回到部署配置；不要删除 SQLite 数据文件。迁移 CLI 使用同一份启动配置。
