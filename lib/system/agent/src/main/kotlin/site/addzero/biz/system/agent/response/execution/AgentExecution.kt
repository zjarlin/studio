/*
 * 智能体执行过程的供应商中立状态、用量与错误契约。
 */
package site.addzero.biz.system.agent.response.execution

/** 模型推理投入等级。 */
enum class AgentReasoningEffort {
    minimal,
    low,
    medium,
    high,
    xhigh,
}

/** 单次执行消耗的上下文与压缩统计。 */
data class AgentContextUsage(
    val inputTokens: Int,
    val outputTokens: Int,
    val totalTokens: Int,
    val contextWindow: Int,
    val contextWindowEstimated: Boolean,
    val compactedMessages: Int = 0,
)

/** 可供宿主展示或记录的执行阶段事件。 */
data class AgentRunEvent(
    val phase: AgentRunPhase,
    val state: AgentRunState,
    val label: String,
    val key: String? = null,
)

/** 单次执行中可实时更新并持久化的轨迹项。 */
data class AgentRunTraceItem(
    val id: String,
    val phase: AgentRunPhase,
    val state: AgentRunState,
    val label: String,
    val key: String? = null,
)

/** 可稳定映射到客户端提示的智能体执行错误。 */
enum class AgentExecutionErrorCode {
    MODEL_REQUEST_FAILED,
    INVALID_STRUCTURED_OUTPUT,
}

/**
 * 保留底层异常用于服务端诊断，同时仅向客户端暴露安全文案。
 */
class AgentExecutionException(
    val code: AgentExecutionErrorCode,
    val clientMessage: String,
    cause: Throwable? = null,
) : RuntimeException(clientMessage, cause)

/** 智能体执行链路中的稳定阶段。 */
enum class AgentRunPhase {
    INTENT,
    AGENT,
    COMPACTION,
    MODEL,
    TOOL,
    VALIDATION,
}

/** 单个执行阶段的生命周期状态。 */
enum class AgentRunState {
    RUNNING,
    COMPLETED,
    FAILED,
    CANCELLED,
}
