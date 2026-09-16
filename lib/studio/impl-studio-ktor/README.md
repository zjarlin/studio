# Studio Starter

将宿主的数据源、访问策略和 API 路径注入嵌入式 Code Studio。开发环境默认启用，生产环境默认不安装路由。

源码运行时按 `apps/<应用>/src/main/resources/config/<环境>/application.yaml` 约定维护少量关键配置；缺少源码目录时只提供运行配置的只读视图。

当前应用的“管理员账号”区域按实际认证 provider 装配 `AdministratorAccountManager`。数据库模式直接修改现有管理员并立即生效；环境模式将 BCrypt 摘要写入当前环境配置，环境变量优先，重启生效。留空密码不修改，响应不包含密码或摘要。外部身份模式不提供本地管理员配置。

入口是 `GET/PUT /console/api/administrator`，沿用 Studio 宿主访问策略；生产环境额外要求令牌属于 `app.admin.userId` 指定的超级管理员。普通环境配置更新入口拒绝管理员键，避免绕过账号管理边界。用法和验证见 [AGENTS.md](AGENTS.md)。
