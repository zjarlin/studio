# 邮件管理

基于模型元数据生成邮箱账号、邮件模板和邮件日志的 Ktor CRUD Controller。模板列表筛选与测试邮件日志端点由可编辑的 `MailTemplateController` 统一安装，并以模型 `EXISTING_REST` 操作记录传输契约；对应领域能力仍由内部邮件应用 Service 提供。
所有查询响应均通过低代码 Fetcher 排除邮箱账号密码，包括邮件模板和邮件日志中的嵌套账号。

Maven 坐标：`site.addzero:system-mail`
