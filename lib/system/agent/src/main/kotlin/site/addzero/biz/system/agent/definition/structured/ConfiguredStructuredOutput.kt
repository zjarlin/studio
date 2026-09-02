package site.addzero.biz.system.agent.definition.structured

/** 使用已保存智能体定义执行一次结构化生成。 */
data class ConfiguredStructuredOutputRequest(
    val agentCode: String,
    val input: Map<String, Any?>,
)

/** 页面魔法棒和其他宿主共用的结构化生成服务。 */
fun interface ConfiguredStructuredOutputService {
    suspend fun generate(request: ConfiguredStructuredOutputRequest): Map<String, Any?>
}
