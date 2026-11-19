# 共享构建配置

可复用的应用与库模板归属本仓库。Studio 各模块按相对路径解析这些文件，
不得依赖消费方工作区的模板。
版本目录包含已注册 Studio 模块所需的全部别名。

消费方工作区按能力应用 `//studio/build-config/<capability>.module-template.yaml`。
模板之间以相对路径互相引用，并按能力命名：

| 模板 | 职责 |
| --- | --- |
| `kotlin-jvm` | Kotlin 版本与 JVM 工具链 |
| `common-jvm` | JVM 布局、仓库、编译策略与测试 |
| `common-kmp` | 多平台编译器与测试默认值 |
| `dependency-injection` | 依赖注入 API 与注解 |
| `persistence` | 持久化 API 与模型处理 |
| `http-contract` | HTTP 契约与 OpenAPI 编译 |
| `http-server` | HTTP 服务端运行时、依赖注入、日志与服务端测试 |
