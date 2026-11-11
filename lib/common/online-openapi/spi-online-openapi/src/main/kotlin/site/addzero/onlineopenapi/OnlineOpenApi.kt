package site.addzero.onlineopenapi

/**
 * 在线调用接口（online-openapi）：把「接口资产 + 运行态调用」抽象成可复用能力。
 *
 * 任何应用都能维护一份「方法 + URL + 请求头 + 请求体」的接口配方，并在运行态按调用者身份
 * 真实调用它。这里只有调用契约与协议校验，网络策略由 `impl-*-ktor` 提供。
 */

/** 一次调用的结果：状态码 + 原始响应体（调用方自行决定按 JSON 还是文本处理）。 */
data class OnlineOpenApiResponse(val status: Int, val body: String)

/**
 * 宿主侧请求：方法、地址、头和体已解析，网关只负责网络策略。
 *
 * @property callerToken 当前调用者的访问令牌。网关仅在目标 origin 等于应用公开地址时
 * 注入 `Authorization`：接口资产因此不必保存凭据，也不能借它冒充别人；
 * 外部地址永远拿不到令牌。
 */
data class OnlineOpenApiRequest(
    val method: String,
    val url: String,
    val headers: Map<String, String> = emptyMap(),
    val body: String? = null,
    val callerToken: String? = null,
)

/** 调用必须由应用宿主提供网络策略；未装配时默认拒绝，不静默直连。 */
interface OnlineOpenApiGateway {
    suspend fun send(request: OnlineOpenApiRequest): OnlineOpenApiResponse

    /** 兼容直接 URL 的 POST 调用；新代码应使用 [send]。 */
    suspend fun post(url: String, body: String): OnlineOpenApiResponse =
        send(OnlineOpenApiRequest("POST", url, mapOf("Content-Type" to "application/json"), body))
}

/** 接口资产的来源：由调用方（组态项目资产库、独立接口库）按标识解析。 */
interface OnlineOpenApiAssetSource {
    /** 返回已保存的接口内容（`method` / `url` / `headers` / `body` / `description`），不存在时返回 null。 */
    fun find(apiKey: String): Map<String, Any?>?
}
