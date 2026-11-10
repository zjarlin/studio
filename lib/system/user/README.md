# 用户与权限

用户、部门、角色、菜单和权限分配 REST 模块。通用 CRUD 由元数据生成，业务端点合入对应的可编辑 Controller，并使用 Koin 构造注入。
角色 Excel 导入、模板和导出由低代码路由生成，状态值使用按请求加载的运行时字典，导出保持原排序和字段投影。
用户 Excel 通过 Koin Provider 解析部门、角色和实时字典；新增用户读取平台初始密码并在单个 JDBC 事务内完成 bcrypt 和关联保存。
用户注册服务读取 `system.user.register-enabled` 平台配置，并在同一 JDBC 事务内完成唯一性校验、bcrypt 密码处理和用户写入。
数据库模式下的用户名登录、角色权限和前端菜单树均由 `SystemAuthenticationService` 实时读取；禁用菜单的后代不会出现在权限响应中。

`administrator` 功能提供中立 `AdministratorAccountManager`，供宿主配置中心修改现有超级管理员。目标由 `app.admin.userId`（默认 1）指定；用户名和显式新密码在同一事务更新，保留其他资料及授权，后续登录立即使用新值。环境管理员配置不会覆盖数据库账号。

Maven 坐标：`site.addzero:system-user`

## 菜单元数据写入

`MenuOverrides` 通过 `CrudMutationSpi<SystemMenu>` 在写事务内记录人工提交字段，目录移动与排序复用同一记录器。源码组件定位为只读锚点，其他提交字段覆盖源码默认值（包括等于默认值的显式保存）；`MenuCatalogService.reset` 清除覆盖。首次接管保留旧 ID 与角色授权，卸载仅停用。声明已被元数据接管后，同 component、路径与父级的旧行视为重复：同步会把角色授权并入保留行再删除该行，不再让种子或外部写入的副本永久留在侧栏。
