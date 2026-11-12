package site.addzero.starter.configcenter

/**
 * 运行期应用配置的来源。
 *
 * 与构建期配置的分工：应用标识、部署前缀、API 基址、数据来源由构建期变量决定（前端 Vite 变量），
 * 其余所有「发版后还想改」的内容 —— 标题、logo、主题色、登录页、功能开关、DevTools 角色 ——
 * 一律由这里提供，前端在 `mount()` 之前取一次。
 *
 * 返回值必须是可 JSON 序列化的普通结构（`Map` / `List` / 字符串 / 数字 / 布尔）。
 * 键集合由前端白名单决定：多给的键会被前端忽略，不需要在这里裁剪。
 *
 * 来源是 suspend 的：真实实现要读数据库，而缓存仍然留在控制器侧（`CachedRuntimeConfiguration`），
 * 所以实现方每次都必须返回**完整**配置，不能只返回增量或依赖上次调用的状态。
 */
fun interface RuntimeConfigurationProvider {
    /** 每次调用都返回**完整**配置；缓存由 `CachedRuntimeConfiguration` 负责，这里不要再套一层。 */
    suspend fun provide(): Map<String, Any?>
}

/**
 * 运行期配置的缓存策略。
 *
 * 配置在发版后仍可能被改（改标题、换 logo、开关某个入口），因此不能像构建期常量那样固化；
 * 但也不必每个请求都打一次数据库。默认 60 秒，且允许通过 `app.runtimeConfig.cacheSeconds` 调整。
 */
data class RuntimeConfigurationCachePolicy(
    val cacheSeconds: Long = DEFAULT_CACHE_SECONDS,
) {
    init {
        require(cacheSeconds >= 0) { "app.runtimeConfig.cacheSeconds 不能为负数" }
    }

    companion object {
        const val DEFAULT_CACHE_SECONDS = 60L

        /** 0 表示不缓存：每次请求都问来源，便于本地联调。 */
        val DISABLED = RuntimeConfigurationCachePolicy(0)
    }
}
