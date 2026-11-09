package site.addzero.biz.system.logger

import org.koin.core.Koin
import site.addzero.platform.lowcode.LowcodeContractProvider
import site.addzero.platform.lowcode.LowcodeRestContract
import site.addzero.platform.lowcode.LowcodeRuntimeController
import site.addzero.platform.lowcode.generator.LowcodeOperationTransport
import site.addzero.platform.lowcode.resolveLowcodeContractProviders
import site.addzero.platform.lowcode.resolveLowcodeRuntimeControllers
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong

/**
 * API 操作模块 / 操作名的解析结果，`source` 仅用于命中统计。
 */
internal data class ResolvedApiOperationName(
    val moduleName: String,
    val operationName: String,
    val source: ApiOperationNameSource,
)

internal enum class ApiOperationNameSource { CONTRACT, SPI, FALLBACK }

internal data class ApiOperationNameRefreshReport(
    val contracts: Int,
    val contractPaths: Int,
    val customOperations: Int,
    val resolvers: Int,
    val failures: List<String>,
)

/**
 * 请求链路使用的只读名称索引：低代码运行时契约（C）优先，业务 SPI（B）兜底，最后回退原始路径段。
 *
 * 名称不再由平台硬编码 map 提供：契约的 `modelName` / `customOperations[].name` 与 OpenAPI 的
 * 中文 tags / summary 同源，业务新增模块时无需修改 studio；手写端点由业务侧 SPI 用自己的菜单
 * 或元数据补齐。索引只在 [refresh]（启动阶段）构建，[resolve] 全程内存匹配，不查库、不做 IO。
 *
 * 操作类型（`infra_operate_type` 字典整数）仍由路径动作关键词 + HTTP 方法单独推导，
 * 不参与名称翻译，两者互不影响。
 */
internal class ApiOperationNameCatalog {
    @Volatile
    private var contractIndex = ContractIndex.EMPTY

    @Volatile
    private var resolvers: List<ApiOperationNameResolver> = emptyList()

    private val contractHits = AtomicLong()
    private val spiHits = AtomicLong()
    private val fallbackHits = AtomicLong()

    /** 契约与 SPI 都没给出名称的路径，数字 ID 先归一化，避免高基数 key。 */
    private val unnamedPaths = ConcurrentHashMap<String, AtomicLong>()

    /**
     * 一次性收集 Koin 中的低代码契约与业务 SPI 并重建索引。
     *
     * 契约可能来自编译期 Controller（`contracts` getter 会读运行时契约表）与 Studio 动态契约，
     * 单个契约读取失败只跳过它，不能让整个名称索引失效、更不能阻断应用启动。
     */
    fun refresh(koin: Koin): ApiOperationNameRefreshReport {
        val failures = mutableListOf<String>()
        val providers = runCatching { koin.resolveLowcodeContractProviders() }
            .onFailure { error -> failures += "编译期契约提供者解析失败：${error.message}" }
            .getOrDefault(emptyList<LowcodeContractProvider>())
        val compiled = providers.flatMap { provider ->
            runCatching { provider.contracts }
                .onFailure { error ->
                    failures += "契约 ${provider::class.simpleName.orEmpty()} 读取失败：${error.message}"
                }
                .getOrDefault(emptyList<LowcodeRestContract>())
        }
        val dynamic = runCatching { koin.resolveLowcodeRuntimeControllers() }
            .onFailure { error -> failures += "动态契约解析失败：${error.message}" }
            .getOrDefault(emptyList<LowcodeRuntimeController>())
            .map { controller -> controller.contract }
        val contracts = (compiled + dynamic).distinctBy(LowcodeRestContract::schemaName)

        val spi = runCatching { koin.getAll<ApiOperationNameResolver>() }
            .onFailure { error -> failures += "业务名称解析器发现失败：${error.message}" }
            .getOrDefault(emptyList<ApiOperationNameResolver>())
            .filterNot { resolver -> resolver is NoopApiOperationNameResolver }
            .sortedBy(ApiOperationNameResolver::order)
        spi.forEach { resolver ->
            runCatching { resolver.refresh() }
                .onFailure { error ->
                    failures += "名称解析器 ${resolver::class.simpleName.orEmpty()} 预热失败：${error.message}"
                }
        }

        val index = ContractIndex.of(contracts)
        contractIndex = index
        resolvers = spi
        return ApiOperationNameRefreshReport(
            contracts = contracts.size,
            contractPaths = index.basePathCount,
            customOperations = index.customOperationCount,
            resolvers = spi.size,
            failures = failures,
        )
    }

    /**
     * 两个字段按层合并：先命中先用，缺失字段继续下沉，最终回退为原始路径段。
     *
     * [track] 为 false 时只做名称解析、不计入命中统计：被排除或不会被记录的路径
     * （如平台内部 /studio 前缀端点）不应污染「待登记路径」清单。
     */
    fun resolve(path: String, method: String, track: Boolean = true): ResolvedApiOperationName {
        val httpMethod = method.uppercase()
        val contract = contractIndex.resolve(path, httpMethod)
        var moduleName = nonBlank(contract?.moduleName)
        var operationName = nonBlank(contract?.operationName)
        var source = if (contract?.hasValue() == true) ApiOperationNameSource.CONTRACT else null

        if (moduleName == null || operationName == null) {
            for (resolver in resolvers) {
                val candidate = runCatching { resolver.resolve(path, httpMethod) }.getOrNull() ?: continue
                if (!candidate.hasValue()) continue
                if (moduleName == null) moduleName = nonBlank(candidate.moduleName)
                if (operationName == null) operationName = nonBlank(candidate.operationName)
                if (source == null) source = ApiOperationNameSource.SPI
                if (moduleName != null && operationName != null) break
            }
        }

        if (moduleName == null || operationName == null) {
            val segments = pathSegments(path)
            val fallbackModule = segments.firstOrNull() ?: "unknown"
            moduleName = moduleName ?: fallbackModule
            operationName = operationName ?: (segments.getOrNull(1) ?: fallbackModule)
            if (source == null) {
                source = ApiOperationNameSource.FALLBACK
                if (track) {
                    unnamedPaths.computeIfAbsent("$httpMethod ${maskNumericSegments(path)}") { AtomicLong() }
                        .incrementAndGet()
                }
            }
        }

        if (track) {
            when (source) {
                ApiOperationNameSource.CONTRACT -> contractHits.incrementAndGet()
                ApiOperationNameSource.SPI -> spiHits.incrementAndGet()
                ApiOperationNameSource.FALLBACK -> fallbackHits.incrementAndGet()
                null -> Unit
            }
        }
        // 上面的回退分支保证两个字段都已非空；条件不成立时它们本身也是非空值，
        // 此处不再做空兜底，否则 Kotlin 会报「Elvis 恒返回左操作数」并被 -Werror 拦截。
        return ResolvedApiOperationName(
            moduleName = moduleName,
            operationName = operationName,
            source = source ?: ApiOperationNameSource.FALLBACK,
        )
    }

    /** 停机时输出命中分布与待登记路径，形成「新模块没中文名」的发现闭环。 */
    fun summary(): String {
        val top = unnamedPaths.entries.asSequence()
            .sortedByDescending { entry -> entry.value.get() }
            .take(UNNAMED_TOP_LIMIT)
            .joinToString("; ") { entry -> "${entry.key}(${entry.value.get()})" }
        return "契约命中 ${contractHits.get()} / SPI 命中 ${spiHits.get()} / 全回退 ${fallbackHits.get()}" +
            (if (top.isEmpty()) "" else "，待登记路径 TOP $UNNAMED_TOP_LIMIT：$top")
    }

    private fun nonBlank(value: String?): String? = value?.trim()?.takeIf(String::isNotEmpty)

    private fun pathSegments(path: String): List<String> =
        path.trim().trim('/').split('/').map(String::trim).filter(String::isNotEmpty)

    private fun maskNumericSegments(path: String): String {
        val segments = pathSegments(path).map { segment ->
            if (segment.all(Char::isDigit)) "{id}" else segment
        }
        return if (segments.isEmpty()) "/" else "/" + segments.joinToString("/")
    }

    private companion object {
        const val UNNAMED_TOP_LIMIT = 10
    }
}

/** 低代码契约展开出的路径索引；`exact` 为 path+method 精确表，pattern 处理 `{id}` 路径参数。 */
private class ContractIndex(
    private val exactOperations: Map<String, ApiOperationName>,
    private val patternOperations: List<OperationPattern>,
    private val basePaths: List<PathName>,
) {
    val basePathCount: Int get() = basePaths.size
    val customOperationCount: Int get() = exactOperations.size + patternOperations.size

    fun resolve(path: String, method: String): ApiOperationName? {
        val normalized = normalizePath(path)
        exactOperations["$method $normalized"]?.let { return it }
        patternOperations.firstOrNull { pattern -> pattern.matches(method, normalized) }
            ?.let { return it.name }
        return basePaths.firstOrNull { entry -> matchesPrefix(normalized, entry.path) }?.name
    }

    companion object {
        val EMPTY = ContractIndex(emptyMap(), emptyList(), emptyList())

        fun of(contracts: List<LowcodeRestContract>): ContractIndex {
            val exact = HashMap<String, ApiOperationName>()
            val patterns = mutableListOf<OperationPattern>()
            val bases = mutableListOf<PathName>()
            contracts.forEach { contract ->
                val modelName = contract.modelName.trim().takeIf(String::isNotEmpty)
                    ?: return@forEach
                val modelEntry = ApiOperationName(operationName = modelName)
                contract.paths.forEach { rawPath ->
                    val base = normalizePath(rawPath)
                    if (base != "/") bases += PathName(base, modelEntry)
                }
                contract.customOperations.forEach { operation ->
                    if (operation.transport != LowcodeOperationTransport.HTTP) return@forEach
                    val entry = ApiOperationName(
                        operationName = operation.name.trim().takeIf(String::isNotEmpty) ?: modelName,
                    )
                    candidatePaths(contract.path, operation.path).forEach { rawPath ->
                        val normalized = normalizePath(rawPath)
                        val segments = patternSegments(normalized)
                        if (segments == null) {
                            exact.putIfAbsent("${operation.method.name} $normalized", entry)
                        } else {
                            patterns += OperationPattern(operation.method.name, segments, entry)
                        }
                    }
                }
            }
            patterns.sortByDescending(OperationPattern::segmentCount)
            bases.sortByDescending { entry -> entry.path.length }
            return ContractIndex(exact, patterns, bases.distinctBy(PathName::path))
        }

        /** 元数据里自定义操作既有绝对路径，也有相对契约 path 的写法，两种都登记。 */
        private fun candidatePaths(contractPath: String, operationPath: String): List<String> {
            val raw = operationPath.trim()
            if (raw.isEmpty()) return emptyList()
            val base = normalizePath(contractPath)
            val absolute = if (raw.startsWith("/")) normalizePath(raw) else "$base/${raw.trimStart('/')}"
            val joined = if (base != "/" && absolute != base && !absolute.startsWith("$base/")) {
                "$base$absolute"
            } else {
                null
            }
            return listOfNotNull(absolute, joined)
        }

        /** 返回带通配段的路径模板；无通配时返回 null，走精确 Map。 */
        private fun patternSegments(normalizedPath: String): List<String?>? {
            val segments = normalizedPath.trim('/').split('/').filter(String::isNotEmpty)
            if (segments.none(::isWildcard)) return null
            return segments.map { segment -> if (isWildcard(segment)) null else segment }
        }

        private fun isWildcard(segment: String): Boolean =
            segment == "*" || (segment.startsWith("{") && segment.endsWith("}"))

        private fun matchesPrefix(path: String, prefix: String): Boolean =
            path == prefix || path.startsWith("$prefix/")
    }
}

private data class PathName(val path: String, val name: ApiOperationName)

private class OperationPattern(
    val method: String,
    val segments: List<String?>,
    val name: ApiOperationName,
) {
    val segmentCount: Int get() = segments.size

    fun matches(httpMethod: String, normalizedPath: String): Boolean {
        if (method != httpMethod) return false
        val actual = normalizedPath.trim('/').split('/').filter(String::isNotEmpty)
        if (actual.size != segments.size) return false
        return segments.indices.all { index ->
            val expected = segments[index]
            expected == null || expected == actual[index]
        }
    }
}

private fun normalizePath(path: String): String {
    val segments = path.trim().trim('/').split('/').map(String::trim).filter(String::isNotEmpty)
    return if (segments.isEmpty()) "/" else "/" + segments.joinToString("/")
}
