package site.addzero.onlineopenapi

import site.addzero.platform.core.ValidationException
import tools.jackson.databind.ObjectMapper
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.Locale

/**
 * 接口资产的一次运行态调用：把「已保存的配方 + 调用参数」变成真实请求。
 *
 * 只有一份规则：
 * - URL 里的 `{{name}}` 逐段 URL 编码，请求头与请求体里的原样替换；
 * - 缺失变量直接拒绝，不静默留空（否则会打到别的地址上）；
 * - 未写请求体且方法允许时，用调用参数序列化成 JSON 作为请求体；
 * - 目标地址与凭据由 [OnlineOpenApiGateway] 决定，这里只交原始意图。
 */
class OnlineOpenApiCaller(
    private val gateway: OnlineOpenApiGateway,
    private val mapper: ObjectMapper = ObjectMapper(),
) {
    /**
     * @param apiKey 接口资产标识（先按 [OnlineOpenApiContent.KEY] 校验）
     * @param content 已保存的接口内容
     * @param value 调用参数：`{{name}}` 从这里取值，也可作为默认请求体
     * @param callerToken 当前调用者的访问令牌，仅本站地址会被网关注入
     */
    suspend fun call(
        apiKey: String,
        content: Map<String, Any?>,
        value: Any? = null,
        callerToken: String? = null,
    ): OnlineOpenApiResponse {
        if (!OnlineOpenApiContent.KEY.matches(apiKey)) {
            throw ValidationException("接口资产标识不合法")
        }
        OnlineOpenApiContent.validate(content)
        if (content["transport"] == "host") {
            throw ValidationException("宿主接口只能通过当前登录会话的宿主客户端调用")
        }
        val variables = (value as? Map<*, *>)?.entries
            ?.associate { (key, item) -> key.toString() to item }
            .orEmpty()
        val method = content["method"] as String
        val url = interpolate(content["url"] as String, variables, encode = true)
        val headers = (content["headers"] as? Map<*, *>).orEmpty()
            .entries
            .associate { (key, item) -> key.toString() to interpolate(item.toString(), variables, encode = false) }
        val template = (content["body"] as? String)?.takeIf(String::isNotBlank)
        val body = when {
            template != null -> interpolate(template, variables, encode = false)
            method in BODYLESS_METHODS -> null
            value != null -> mapper.writeValueAsString(value)
            else -> null
        }
        return gateway.send(
            OnlineOpenApiRequest(method.uppercase(Locale.ROOT), url, headers, body, callerToken),
        )
    }

    /** `{{name}}` 替换；URL 场景编码，头与体原样。缺变量是配置错误，直接拒绝。 */
    fun interpolate(text: String, variables: Map<String, Any?>, encode: Boolean): String =
        OnlineOpenApiContent.PLACEHOLDER.replace(text) { match ->
            val key = match.groupValues[1]
            if (!variables.containsKey(key)) throw ValidationException("接口变量缺失：$key")
            val raw = variables[key]?.toString().orEmpty()
            if (encode) URLEncoder.encode(raw, StandardCharsets.UTF_8) else raw
        }

    private companion object {
        val BODYLESS_METHODS = setOf("GET", "HEAD", "DELETE")
    }
}
