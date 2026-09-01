# 用户与权限

用户、部门、角色、菜单和权限分配 REST 模块。通用 CRUD 由元数据生成，业务端点合入对应的可编辑 Controller，并使用 Koin 构造注入。
角色 Excel 导入、模板和导出由低代码路由生成，状态值使用按请求加载的运行时字典，导出保持原排序和字段投影。
用户 Excel 通过 Koin Provider 解析部门、角色和实时字典；新增用户读取平台初始密码并在单个 JDBC 事务内完成 bcrypt 和关联保存。
用户注册服务读取 `system.user.register-enabled` 平台配置，并在同一 JDBC 事务内完成唯一性校验、bcrypt 密码处理和用户写入。
数据库模式下的用户名登录、角色权限和前端菜单树均由 `SystemAuthenticationService` 实时读取；禁用菜单的后代不会出现在权限响应中。

Maven 坐标：`site.addzero:system-user`
