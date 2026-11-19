package site.addzero.biz.iot.scada

import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.assemblyMapper
import site.addzero.onlineopenapi.OnlineOpenApiCaller
import site.addzero.platform.core.CallContextProvider

/**
 * 接口变量取值快照：一次调用成功的值，或失败原因。
 *
 * 求值器只认 `{ value, sampledAt, error }` 三字段，质量（MISSING / STALE / BAD）
 * 由共享解释器按有效期与错误判定，这里不重复造第二套质量规则。
 */
data class ScadaApiSample(
    val value: Any? = null,
    val sampledAt: Long,
    val error: String? = null,
)

/**
 * JVM 侧的接口变量预取：把「接口资产 + 变量取值路径」变成求值器要的快照。
 *
 * 谁发请求由宿主决定：浏览器按画面轮询、JVM 按租户运行周期各取一次；
 * 求值器本身不发网络请求，因此两端语义一致（见 `scada-runtime/assets.mjs` 的 API 分支）。
 */
@Single
class ScadaApiVariableSampler(
    /** 未装配网关时接口变量一律报错，不静默退回常量。 */
    private val http: ScadaHttpActionGateway? = null,
    /** 当前调用者身份：本站接口由宿主网关注入令牌，资产里不保存凭据。 */
    private val callContext: CallContextProvider? = null,
) {
    private val permits = Semaphore(4)

    /**
     * 预取接口变量；键是变量标识，单条失败只影响该变量。
     * `variableIds` 用于试算这类只需一小撮依赖的场景；为空表示全部接口变量（运行周期）。
     */
    suspend fun sample(assets: List<ScadaAsset>, variableIds: Set<String>? = null): Map<String, ScadaApiSample> {
        val variables = assets.filter {
            it.kind == "VARIABLE" && it.content["source"] == "API" && (variableIds == null || it.id in variableIds)
        }
        if (variables.isEmpty()) return emptyMap()
        val apis = assets.filter { it.kind == "API" }.associateBy { it.code }
        return coroutineScope {
            variables.map { variable ->
                async {
                    variable.code to permits.withPermit { fetch(variable, apis) }
                }
            }.awaitAll().toMap()
        }
    }

    private suspend fun fetch(variable: ScadaAsset, apis: Map<String, ScadaAsset>): ScadaApiSample {
        val now = System.currentTimeMillis()
        val apiKey = variable.content["api"] as? String
        val api = apiKey?.let(apis::get)
        val missingApiCode = apiKey ?: ""
        if (api == null) return ScadaApiSample(sampledAt = now, error = "接口资产不存在：$missingApiCode")
        // 宿主接口与调用逻辑都依赖浏览器宿主：JVM 后台没有对应端口，明确报错而不是装作取到值。
        if (api.content["transport"] == "host") {
            return ScadaApiSample(sampledAt = now, error = "宿主接口只能在浏览器中取值")
        }
        if (api.content.containsKey("logic")) {
            return ScadaApiSample(sampledAt = now, error = "接口调用逻辑只能在浏览器中运行")
        }
        val gateway = http ?: return ScadaApiSample(sampledAt = now, error = "当前宿主未配置 HTTP 动作网关")
        val response = try {
            OnlineOpenApiCaller(gateway, assemblyMapper).call(
                apiKey = api.code,
                content = api.content,
                value = null,
                callerToken = callContext?.current?.accessToken,
            )
        } catch (error: Exception) {
            return ScadaApiSample(sampledAt = System.currentTimeMillis(), error = message(error))
        }
        if (response.status !in 200..299) {
            return ScadaApiSample(sampledAt = System.currentTimeMillis(), error = "接口返回 ${response.status}")
        }
        val body = response.body.trim()
        val data: Any? = if (body.isEmpty()) {
            null
        } else {
            try {
                assemblyMapper.readValue(body, Any::class.java)
            } catch (error: Exception) {
                return ScadaApiSample(sampledAt = System.currentTimeMillis(), error = "接口响应不是 JSON")
            }
        }
        val path = variable.content["path"] as? String ?: return ScadaApiSample(sampledAt = now, error = "接口变量缺少取值路径")
        val (found, value) = readApiValuePath(data, path)
        if (!found) {
            return ScadaApiSample(sampledAt = System.currentTimeMillis(), error = "接口响应缺少字段：$path")
        }
        return ScadaApiSample(value = value, sampledAt = System.currentTimeMillis())
    }

    private fun message(error: Exception): String =
        (error.message?.takeIf(String::isNotBlank) ?: error.javaClass.simpleName).take(2000)
}

/**
 * 接口取值路径：点号与 `[n]` 下标，`$` 表示整个响应体（与前端 `api-value.mjs` 同一套语法）。
 *
 * 返回 `found` 与值分离，因为 JSON 的 `null` 是合法取值，不能用「取到 null」当成字段缺失。
 */
internal fun readApiValuePath(root: Any?, path: String): Pair<Boolean, Any?> {
    val text = path.trim()
    if (text == "$") return true to root
    // `$.data` 与 `data` 等价，`$[0]` 与 `[0]` 等价：`$` 是「根」而不是一个字面键。
    // 只剥前缀、不与普通键冲突，与前端 `api-value.mjs#parseValuePath` 同一套。
    val body = if (text.startsWith("$.") || text.startsWith("$[")) text.substring(1) else text
    if (body.isEmpty()) return false to null
    var current: Any? = root
    var index = 0
    while (index < body.length) {
        when (body[index]) {
            '.' -> {
                index += 1
                if (index >= body.length) return false to null
            }
            '[' -> {
                val end = body.indexOf(']', index + 1)
                if (end <= index + 1) return false to null
                val position = body.substring(index + 1, end).toIntOrNull() ?: return false to null
                val list = current as? List<*> ?: return false to null
                if (position !in list.indices) return false to null
                current = list[position]
                index = end + 1
            }
            else -> {
                val start = index
                while (index < body.length && body[index] != '.' && body[index] != '[') index += 1
                val key = body.substring(start, index)
                val map = current as? Map<*, *> ?: return false to null
                if (!map.containsKey(key)) return false to null
                current = map[key]
            }
        }
    }
    return true to current
}
