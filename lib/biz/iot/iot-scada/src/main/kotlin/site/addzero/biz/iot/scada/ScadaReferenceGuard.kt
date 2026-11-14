package site.addzero.biz.iot.scada

import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import org.koin.core.annotation.Single
import org.slf4j.LoggerFactory
import site.addzero.biz.iot.assembly.assemblyMapper
import site.addzero.platform.core.ValidationException
import site.addzero.studio.scada.runtime.ScadaEvaluator

/**
 * 保存前的引用完整性守卫：悬空引用（引用了不存在的位号/函数）与循环依赖都要整批拒绝。
 *
 * 判定使用与运行期完全相同的共享解释器，因此不会出现「保存通过、运行期才 BAD」的偏差。
 * 解释器不可用时退化为确定性的循环检测（纯 Kotlin、不依赖 Node），仍然拦住环路。
 */
@Single
class ScadaReferenceGuard(private val evaluator: ScadaEvaluator) {
    private val logger = LoggerFactory.getLogger(javaClass)
    private val permits = Semaphore(2)

    /**
     * 返回可读的违规说明；空表示候选资产集合引用完整且无环。
     * `scope` 是本次写入的标识集合：只拦本次引入的违规，不因租户里既有的无关脏数据阻断当前操作
     * （历史坏数据由「引用关系」面板与变量列表提示，不在这里强制清理）。
     */
    suspend fun violations(assets: List<ScadaAsset>, scope: Set<String>? = null): List<String> {
        // 引用边只从变量、函数、脚本、控制逻辑、画面、大屏、流程产生；图元（SYMBOL）自身只有身份，
        // 既不会悬空引用别人，也不会成环。本次写入的都是图元时直接放行，不必把整库序列化后再起
        // 一次解释器进程——这一步在巨型复合图元目录上是几百毫秒的白工。
        val scoped = if (scope == null) assets else assets.filter { it.code in scope }
        if (scoped.isNotEmpty() && scoped.all { it.kind == "SYMBOL" }) {
            return emptyList()
        }
        val attempt = runCatching { analyze(assets) }
        // 控制逻辑的结构必须经共享内核确认；内核不可用时拒绝保存，不能退化放行。
        if (attempt.isFailure && assets.any { it.kind == "CONTROL_LOGIC" && (scope == null || it.code in scope) }) {
            return listOf("控制逻辑校验不可用，请稍后重试")
        }
        // 分析失败要区分两类原因：共享解释器不可用（基础设施问题，退化为循环检测）
        // 与本次写入的脚本本身语法有误（用户问题，必须拒绝）。前者放行会导致坏语法被静默保存。
        val syntax = attempt.exceptionOrNull()?.let { syntaxViolation(it, assets, scope) }
        if (syntax != null) {
            return listOf(syntax)
        }
        val analysis = attempt
            .onFailure { logger.warn("画面引用分析不可用，退化为循环检测：{}", it.message) }
            .getOrNull()
        val cycles = analysis?.cycles ?: fallbackCycles(assets)
        val missing = analysis?.missing ?: emptyList()
        val inScope = { code: String -> scope == null || code in scope }
        return buildList {
            missing.filter { inScope(it.code) }.forEach { add("${it.name}（${it.code}）${it.message}") }
            // 环一定经过本次写入的资产，否则不会是新引入的循环。
            cycles.filter { ring -> ring.any(inScope) }.forEach { ring -> add("存在循环依赖：" + ring.joinToString(" → ")) }
        }
    }

    /** 任一违规都整批拒绝，不写库、不增加租户资产修订。 */
    suspend fun requireIntact(assets: List<ScadaAsset>, scope: Set<String>? = null) {
        val violations = violations(assets, scope)
        if (violations.isNotEmpty()) {
            throw ValidationException("画面引用校验未通过：" + violations.take(3).joinToString("；"))
        }
    }

    /**
     * 共享解释器报错时判断是不是「本次写入的脚本语法有误」。
     * 脚本语法错误带「第 N 行第 M 列」与脚本标识前缀，据此识别；
     * 识别不出就当作基础设施不可用（退化为循环检测），不让 Node 故障阻断保存。
     */
    private fun syntaxViolation(error: Throwable, assets: List<ScadaAsset>, scope: Set<String>?): String? {
        val message = error.message ?: return null
        if (!message.contains("行第") || !message.contains("列")) {
            return null
        }
        val scripts = assets.filter { it.kind == "SCRIPT" && (scope == null || it.code in scope) }
        if (scripts.isEmpty()) {
            return null
        }
        // 解释器已把「脚本名（标识）」拼在消息里；这里只确认错误确实来自本次写入的脚本。
        return if (scripts.any { message.contains("（${it.code}）") }) message else null
    }

    private suspend fun analyze(assets: List<ScadaAsset>): ScadaAssetAnalysis = permits.withPermit {
        val payload = mapOf("action" to "analyze", "assets" to assets.map { it.analysisShape() })
        val output = evaluator.evaluate(assemblyMapper.writeValueAsString(payload))
        assemblyMapper.readValue(output, ScadaAssetAnalysis::class.java)
    }
}

/**
 * 共享解释器分析引用时只读 `id/code/kind` 与表达式、脚本、画面绑定：图元（SYMBOL）只贡献
 * `code → id` 供画面查表，其 `content` 是内联的子图元快照（单个复合图元可达数 MB），
 * 整份序列化进程内传递纯属浪费，因此送进解释器前把图元内容投影掉。
 */
internal fun ScadaAsset.analysisShape(): ScadaAsset =
    if (kind == "SYMBOL") copy(content = emptyMap()) else this

/** 共享解释器的引用分析结果；与运行期使用同一份实现。 */
data class ScadaAssetAnalysis(
    val cycles: List<List<String>> = emptyList(),
    val missing: List<ScadaAssetReferenceIssue> = emptyList(),
)

data class ScadaAssetReferenceIssue(val code: String, val name: String, val message: String)

/**
 * 解释器不可用时的确定性环路检测：只取与现有标识同名的引用边，忽略字符串与注释。
 * 只报环路，不报悬空引用（后者需要完整语法分析，不能靠正则冒充）。
 */
internal fun fallbackCycles(assets: List<ScadaAsset>): List<List<String>> {
    val codes = assets.filter { it.kind == "VARIABLE" || it.kind == "FUNCTION" }.mapTo(hashSetOf()) { it.code }
    val edges = mutableMapOf<String, List<String>>()
    for (asset in assets) {
        if (asset.kind != "VARIABLE" && asset.kind != "FUNCTION") {
            continue
        }
        val source = (asset.content["expression"] ?: asset.content["body"]) as? String ?: continue
        val locals = ((asset.content["params"] as? List<*>)?.mapNotNull { it as? String } ?: emptyList()).toSet() + asset.code
        edges[asset.code] = referencedIdentifiers(source).filter { it in codes && it !in locals }.distinct()
    }
    val cycles = mutableListOf<List<String>>()
    val state = mutableMapOf<String, Int>()
    val stack = mutableListOf<String>()
    fun walk(code: String) {
        state[code] = 1
        stack += code
        for (next in edges[code].orEmpty()) {
            when (state[next]) {
                1 -> {
                    val ring = stack.drop(stack.indexOf(next))
                    cycles += listOf(ring)
                }
                null -> walk(next)
            }
        }
        stack.removeAt(stack.lastIndex)
        state[code] = 2
    }
    edges.keys.forEach { if (state[it] == null) walk(it) }
    return cycles
}

/** 去掉字符串字面量与行注释后取出标识符，避免把文本内容当成引用。 */
private fun referencedIdentifiers(source: String): List<String> {
    val stripped = source.replace(Regex("\"(?:[^\"\\\\]|\\\\.)*\"|'[^\\r\\n]*"), " ")
    return Regex("[A-Za-z_][A-Za-z0-9_]*").findAll(stripped).map { it.value }.toList()
}

/** 同步入口：保存路径本身不是挂起函数，这里在调用线程上完成一次分析。 */
internal fun ScadaReferenceGuard.requireIntactBlocking(assets: List<ScadaAsset>, scope: Set<String>? = null) =
    runBlocking { requireIntact(assets, scope) }
