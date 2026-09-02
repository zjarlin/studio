/*
 * Responses 流式传输事件模型，保持稳定序号与 output item 生命周期语义。
 */
package site.addzero.biz.system.agent.response

import com.fasterxml.jackson.annotation.JsonProperty

const val AGENT_RUN_TRACE_METADATA_KEY = "agent_trace"

/** 所有 Responses 流事件共享的类型与单调递增序号。 */
sealed interface AgentResponseStreamEvent {
    val type: String
    @get:JsonProperty("sequence_number")
    val sequenceNumber: Int
}

data class AgentResponseLifecycleEvent(
    override val type: String,
    val response: AgentResponse,
    override val sequenceNumber: Int,
) : AgentResponseStreamEvent

/** Studio 显式启用的执行轨迹扩展，不冒充标准 Responses output item。 */
data class AgentResponseRunEvent(
    override val type: String = "agent.run",
    @JsonProperty("response_id")
    val responseId: String,
    @JsonProperty("event_id")
    val eventId: String,
    val phase: String,
    val state: String,
    val label: String,
    override val sequenceNumber: Int,
) : AgentResponseStreamEvent

/** Studio 显式启用的类型化结果扩展。 */
data class AgentResponseDataEvent(
    override val type: String = "agent.data",
    @JsonProperty("response_id")
    val responseId: String,
    @JsonProperty("item_id")
    val itemId: String,
    @JsonProperty("event_id")
    val eventId: String,
    @JsonProperty("data_type")
    val dataType: String,
    val data: Map<String, Any?>,
    override val sequenceNumber: Int,
) : AgentResponseStreamEvent

data class AgentResponseOutputItemEvent(
    override val type: String,
    val item: AgentResponseOutputItem,
    @JsonProperty("output_index")
    val outputIndex: Int,
    override val sequenceNumber: Int,
) : AgentResponseStreamEvent

data class AgentResponseContentPartEvent(
    override val type: String,
    val part: AgentResponseOutputContent,
    @JsonProperty("item_id")
    val itemId: String,
    @JsonProperty("output_index")
    val outputIndex: Int,
    @JsonProperty("content_index")
    val contentIndex: Int,
    override val sequenceNumber: Int,
) : AgentResponseStreamEvent

data class AgentResponseOutputTextDeltaEvent(
    override val type: String = "response.output_text.delta",
    @JsonProperty("item_id")
    val itemId: String,
    @JsonProperty("output_index")
    val outputIndex: Int,
    @JsonProperty("content_index")
    val contentIndex: Int,
    val delta: String,
    val logprobs: List<Any> = emptyList(),
    override val sequenceNumber: Int,
) : AgentResponseStreamEvent

data class AgentResponseOutputTextDoneEvent(
    override val type: String = "response.output_text.done",
    @JsonProperty("item_id")
    val itemId: String,
    @JsonProperty("output_index")
    val outputIndex: Int,
    @JsonProperty("content_index")
    val contentIndex: Int,
    val text: String,
    val logprobs: List<Any> = emptyList(),
    override val sequenceNumber: Int,
) : AgentResponseStreamEvent

data class AgentResponseFunctionArgumentsDeltaEvent(
    override val type: String = "response.function_call_arguments.delta",
    @JsonProperty("item_id")
    val itemId: String,
    @JsonProperty("output_index")
    val outputIndex: Int,
    val delta: String,
    override val sequenceNumber: Int,
) : AgentResponseStreamEvent

data class AgentResponseFunctionArgumentsDoneEvent(
    override val type: String = "response.function_call_arguments.done",
    @JsonProperty("item_id")
    val itemId: String,
    @JsonProperty("output_index")
    val outputIndex: Int,
    val name: String,
    val arguments: String,
    override val sequenceNumber: Int,
) : AgentResponseStreamEvent

data class AgentResponseErrorEvent(
    override val type: String = "error",
    val code: String? = null,
    val message: String,
    val param: String? = null,
    override val sequenceNumber: Int,
) : AgentResponseStreamEvent
