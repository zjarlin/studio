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

    private val ALLOWED_KEYS = setOf("method", "url", "headers", "body", "description", "transport", "params", "data", "responseType", "requestType", "logic")
    private val HEADER_NAME = Regex("^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$")
    private val FORBIDDEN_HEADERS = setOf(
        "host", "content-length", "connection", "upgrade", "transfer-encoding", "expect",
    )

    private val LOGIC_KEYS = setOf("language", "source")
    private const val LOGIC_MAX_CHARS = 16384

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
        // 调用逻辑（TypeScript）与「方法 + URL」并存：接口先发自己的请求，
        // 逻辑把响应加工成变量表，必要时再链式调用别的接口。规则与前端 logic.mjs 一致。
        if (content.containsKey("logic")) validateLogic(content["logic"])
        val transport = content["transport"] ?: "external"
        if (transport !in setOf("external", "host")) throw ValidationException("接口 transport 只支持 external 或 host")
        if (transport == "host") {
            validateHost(content, method, url)
            return
        }
        if (content.containsKey("params") || content.containsKey("data") || content.containsKey("responseType") || content.containsKey("requestType")) {
            throw ValidationException("外部接口不支持宿主 params/data/responseType/requestType 声明")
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
    /**
     * 调用逻辑：只存 TypeScript 源码，不存凭据、不存运行结果。
     * 上限与前端 `logic.mjs` / `api-content.mjs` 同一套（16384 字符）。
     */
    fun validateLogic(value: Any?) {
        val logic = value as? Map<*, *> ?: throw ValidationException("调用逻辑应为对象")
        if (logic.keys.any { it !in LOGIC_KEYS }) throw ValidationException("调用逻辑包含未支持字段")
        if (logic["language"] != "ts") throw ValidationException("调用逻辑只支持 TypeScript")
        val source = (logic["source"] as? String)?.trim().orEmpty()
        if (source.isEmpty()) throw ValidationException("调用逻辑源码不能为空")
        if (source.length > LOGIC_MAX_CHARS) throw ValidationException("调用逻辑不能超过 16384 个字符")
    }

    /** 宿主相对请求只保存参数模板，认证与租户由调用时的宿主客户端注入。 */
    private fun validateHost(content: Map<String, Any?>, method: String?, url: String) {
        val responseType = if (content.containsKey("responseType")) content["responseType"] else "json"
        if (responseType !in setOf("json", "blob")) throw ValidationException("宿主接口 responseType 只支持 json 或 blob")
        if (responseType == "blob" && method != "GET") throw ValidationException("宿主文件下载只支持 GET")
        val requestType = if (content.containsKey("requestType")) content["requestType"] else "json"
        if (requestType !in setOf("json", "multipart")) throw ValidationException("宿主接口 requestType 只支持 json 或 multipart")
        if (requestType == "multipart" && (method != "POST" || content.containsKey("data") || responseType != "json")) {
            throw ValidationException("宿主文件上传只支持 POST、JSON响应且不能配置data模板")
        }
        val sample = PLACEHOLDER.replace(url, "x")
        val path = sample.substringBefore('?')
        val unsafe = !sample.startsWith("/") || sample.startsWith("//") || sample.any { it == '\\' || it == '#' || it.isWhitespace() || it.code < 32 } ||
            Regex("%(?:2f|5c|2e|25|00)", RegexOption.IGNORE_CASE).containsMatchIn(path) || path.split('/').any { it == "." || it == ".." }
        if (unsafe) throw ValidationException("宿主接口必须使用安全的根相对路径")
        if (content.containsKey("headers") || content.containsKey("body")) throw ValidationException("宿主接口不能配置请求头或原始请求体")
        if (method in setOf("GET", "HEAD") && content.containsKey("data")) throw ValidationException("GET/HEAD 接口不能配置请求体")
        val description = content["description"]
        if (description != null && (description !is String || description.length > 200)) throw ValidationException("接口说明不能超过 200 个字符")
        for (key in listOf("params", "data")) {
            if (!content.containsKey(key)) continue
            validateTemplate(content[key], 0)
            if (tools.jackson.databind.ObjectMapper().writeValueAsString(content[key]).length > 65536) throw ValidationException("接口参数模板不能超过 64 KiB")
        }
    }

    private fun validateTemplate(value: Any?, depth: Int) {
        if (depth > 16) throw ValidationException("接口参数模板层级过深")
        when (value) {
            null, is String, is Boolean -> Unit
            is Number -> if (!value.toDouble().isFinite()) throw ValidationException("接口参数模板必须是 JSON")
            is List<*> -> value.forEach { validateTemplate(it, depth + 1) }
            is Map<*, *> -> value.forEach { (key, item) ->
                if (key !is String || key in setOf("__proto__", "prototype", "constructor")) throw ValidationException("接口参数模板包含保留字段")
                validateTemplate(item, depth + 1)
            }
            else -> throw ValidationException("接口参数模板必须是 JSON")
        }
    }

}
