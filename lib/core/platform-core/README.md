# 平台核心模型

Maven 坐标：`site.addzero:core`。

提供 REST 响应、分页、认证主体、调用上下文、框架无关事件总线和通用
`Plugin<T>` 契约。插件默认启用、以实现类全限定名作为唯一标识，并支持
`enabled`、`order`、`dependsOn` 和依赖循环校验。
