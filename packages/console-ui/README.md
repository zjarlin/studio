# 控制台界面

提供可嵌入的管理界面页面、目录加载、导航壳和页面 SPI。宿主只负责 TanStack 路由、访问上下文和静态资源入口。

页面与 `catalog.convention.json` 共址，由包内注册器组装为 `ConsoleFeatureSpi`。OpenAPI 客户端在本包边界生成，避免页面依赖宿主的私有源码路径。
