/*
 * 模型供应商连接与模型发现契约，不包含具体 SDK 或传输实现。
 */
package site.addzero.biz.system.agent.provider

/** OpenAI 或兼容端点的连接信息。 */
class AgentProviderConnection(
    val apiKey: String,
    val baseUrl: String,
) {
    override fun toString(): String = "AgentProviderConnection(baseUrl=$baseUrl, apiKey=***)"
}

/** 模型供应商公开的可选模型及其上下文能力。 */
data class AgentProviderModel(
    val id: String,
    val contextWindow: Int = 128_000,
    val contextWindowEstimated: Boolean = true,
)

/** 从模型供应商发现当前凭据可访问的模型。 */
fun interface AgentModelCatalog {
    suspend fun list(connection: AgentProviderConnection): List<AgentProviderModel>
}

/** 读取当前宿主配置的模型供应商连接。 */
fun interface AgentProviderConnectionProvider {
    suspend fun current(): AgentProviderConnection
}
