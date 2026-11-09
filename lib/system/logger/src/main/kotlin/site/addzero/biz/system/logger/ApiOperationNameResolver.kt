package site.addzero.biz.system.logger

import org.koin.core.annotation.Single

/**
 * API 操作名称的业务侧扩展点。
 *
 * 操作模块 / 操作名的中文名属于业务事实，平台库不维护任何业务模块映射：
 * 低代码端点由运行时契约提供名称（见 [ApiOperationNameCatalog]），手写端点与各项目的
 * 模块层级由业务侧实现本接口补齐。实现类用 Koin `@Single` 注册即可被发现，平台不要求
 * 必须有实现；`getAll` 为空时等价于只走契约 + 路径回退。
 *
 * **硬约束**：[resolve] 位于 `CallSetup` 的同步请求链路，禁止查库、禁止网络调用、
 * 禁止任何阻塞 IO；需要预热的数据一律在 [refresh] 中一次性载入内存。
 */
interface ApiOperationNameResolver {
    /**
     * 数值越小越优先。平台契约索引固定最先命中，业务实现的默认值大于它；
     * 若业务希望覆盖契约给出的名称，可返回更小的 order（负数亦可）。
     */
    val order: Int
        get() = DEFAULT_ORDER

    /** 应用启动阶段由日志插件调用一次，可在此查库或读取元数据并构建内存索引。 */
    fun refresh() {}

    /**
     * 解析去前缀后的业务路径。返回 null 表示未命中；返回的 [ApiOperationName] 允许只填
     * 其中一个字段，未填字段继续交给优先级更低的实现或路径回退。
     */
    fun resolve(path: String, method: String): ApiOperationName?

    companion object {
        const val DEFAULT_ORDER = 100
    }
}

/** 操作名称解析结果；两个字段互相独立，便于按层合并。 */
data class ApiOperationName(
    val moduleName: String? = null,
    val operationName: String? = null,
) {
    fun hasValue(): Boolean =
        !moduleName.isNullOrBlank() || !operationName.isNullOrBlank()
}

/**
 * 平台占位实现：保证 Koin 图中始终有 [ApiOperationNameResolver] 定义，
 * 没有业务实现的项目也不会因 `compileSafety` 或空列表而异常。恒不命中、不参与统计。
 */
@Single(binds = [ApiOperationNameResolver::class])
class NoopApiOperationNameResolver : ApiOperationNameResolver {
    override val order: Int
        get() = Int.MAX_VALUE

    @Suppress("UNUSED_PARAMETER")
    override fun resolve(path: String, method: String): ApiOperationName? = null
}
