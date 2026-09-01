/*
 * 页面上下文快照契约，用短期不透明标识隔离前端状态与模型请求。
 */
package site.addzero.biz.system.agent.context

import com.fasterxml.jackson.annotation.JsonProperty
import tools.jackson.databind.JsonNode

/** 可由宿主解析的业务资源引用。 */
data class AgentContextResourceReference(
    val type: String,
    val id: String,
)

/** 创建短期页面上下文快照的请求。 */
data class AgentContextSnapshotCreateRequest(
    val scene: String,
    @JsonProperty("resource_refs")
    val resourceRefs: List<AgentContextResourceReference> = emptyList(),
    val draft: JsonNode? = null,
    val state: JsonNode? = null,
)

/** 返回给调用方的不透明快照引用。 */
data class AgentContextSnapshot(
    val id: String,
    @JsonProperty("expires_at")
    val expiresAt: Long,
)

/** 经身份校验后解析出的页面上下文。 */
data class AgentResolvedContextSnapshot(
    val id: String,
    val scene: String,
    val resourceRefs: List<AgentContextResourceReference>,
    val draft: JsonNode?,
    val state: JsonNode?,
)

/** 快照大小、有效期与调用者配额策略。 */
interface AgentContextSnapshotPolicy {
    val ttlSeconds: Long
    val maxBytes: Int
    val maxSnapshotsPerActor: Int
}
