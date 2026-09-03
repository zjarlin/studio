# Studio Starter

将宿主的数据源、访问策略和 API 路径注入嵌入式 Code Studio。开发环境默认启用，生产环境默认不安装路由。

源码运行时按 `apps/<应用>/src/main/resources/config/<环境>/application.yaml` 约定维护少量关键配置；缺少源码目录时只提供运行配置的只读视图。
