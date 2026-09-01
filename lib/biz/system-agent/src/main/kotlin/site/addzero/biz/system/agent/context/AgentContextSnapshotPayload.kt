package site.addzero.biz.system.agent.context

import tools.jackson.databind.JsonNode

data class StoredAgentContextSnapshotPayload(
    val resourceRefs: List<AgentContextResourceReference>,
    val draft: JsonNode?,
    val state: JsonNode?,
)
