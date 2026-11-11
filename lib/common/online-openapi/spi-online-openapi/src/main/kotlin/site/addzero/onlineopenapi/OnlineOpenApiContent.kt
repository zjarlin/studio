package site.addzero.onlineopenapi

import site.addzero.platform.core.ValidationException
import java.net.URI
import java.util.Locale

/**
 * 接口资产内容校验：Postman 式的「方法 + URL + 头 + 体」，只存声明、不含凭据。
 *
 * 这套规则必须与前端 `@zjarlin/online-openapi-ui` 的 `validateApiContent` 一致：
 * 浏览器保存前会先校验，这里再兜一次，避免绕过前端写入非法地址或危险请求头。
 */
object OnlineOpenApiContent {
    val METHODS: Set<String> = setOf("GET", "POST", "PUT", "PATCH", "DELETE", "HEAD")

    /** 运行态占位符：`{{name}}`，URL / 请求头 / 请求体通用。 */
    val PLACEHOLDER: Regex = Regex("\\{\\{\\s*([A-Za-z_][A-Za-z0-9_.-]{0,63})\\s*\\}\\}")

    private val ALLOWED_KEYS = setOf("method", "url", "headers", "body", "description")
    private val HEADER_NAME = Regex("^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$")
    private val FORBIDDEN_HEADERS = setOf(
        "host", "content-length", "connection", "upgrade", "transfer-encoding", "expect",
    )

    /** 接口资产标识：字母或下划线开头，最多 80 字符。 */
    val KEY: Regex = Regex("^[A-Za-z_][A-Za-z0-9_]{0,79}$")

    fun validate(content: Map<String, Any?>) {
        if (content.keys.any { it !in ALLOWED_KEYS }) {
            throw ValidationException("接口内容包含未支持字段")
        }
        val method = content["method"] as? String
        if (method !in METHODS) {
            throw ValidationException("接口方法只支持 GET、POST、PUT、PATCH、DELETE 或 HEAD")
        }
        val url = content["url"] as? String
        if (url == null || url.isBlank() || url.length > 2048) {
            throw ValidationException("接口地址需要 1 至 2048 个字符")
        }
        // {{name}} 是运行态变量占位符；保存时先替换成安全字符再校验 URL 结构。
        val sample = PLACEHOLDER.replace(url, "x")
        val uri = try {
            URI(sample)
        } catch (error: Exception) {
            throw ValidationException("接口地址格式不正确：${error.message.orEmpty()}")
        }
        if (uri.scheme?.lowercase(Locale.ROOT) !in setOf("http", "https") ||
            uri.host.isNullOrBlank() || uri.userInfo != null || uri.fragment != null
        ) {
            throw ValidationException("接口地址必须是无凭据、无片段的 HTTP(S) URL")
        }
        val headers = content["headers"]
        if (headers != null) {
            val values = headers as? Map<*, *> ?: throw ValidationException("接口请求头应为对象")
            if (values.size > 32) throw ValidationException("接口请求头最多 32 项")
            for ((nameValue, headerValue) in values) {
                val name = nameValue as? String ?: throw ValidationException("接口请求头名称不合法")
                if (!HEADER_NAME.matches(name) || name.lowercase(Locale.ROOT) in FORBIDDEN_HEADERS) {
                    throw ValidationException("接口请求头名称不合法：$name")
                }
                val text = headerValue as? String ?: throw ValidationException("接口请求头 $name 的值不合法")
                if (text.length > 2000 || text.any { it == '\r' || it == '\n' }) {
                    throw ValidationException("接口请求头 $name 的值不合法")
                }
            }
        }
        val body = content["body"]
        if (body != null) {
            if (body !is String || body.length > 65536) {
                throw ValidationException("接口请求体不能超过 64 KiB")
            }
            if (body.isNotBlank() && method in setOf("GET", "HEAD")) {
                throw ValidationException("GET/HEAD 接口不能配置请求体")
            }
        }
        val description = content["description"]
        if (description != null) {
            if (description !is String || description.length > 200) {
                throw ValidationException("接口说明不能超过 200 个字符")
            }
        }
    }
}
