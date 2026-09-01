package site.addzero.biz.system.agent.response

import java.util.UUID

internal fun newAgentResponseId(): String = opaqueId("resp")

internal fun newAgentConversationId(): String = opaqueId("conv")

internal fun newAgentMessageId(): String = opaqueId("msg")

internal fun newAgentFunctionCallId(): String = opaqueId("fc")

internal fun newAgentToolCallId(): String = opaqueId("call")

internal fun newAgentContextSnapshotId(): String = opaqueId("ctx")

private fun opaqueId(prefix: String): String = "${prefix}_${UUID.randomUUID().toString().replace("-", "")}"
