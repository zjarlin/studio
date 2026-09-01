package site.addzero.biz.system.agent.tool

import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.koin.core.annotation.Single
import site.addzero.biz.system.agent.context.AgentResolvedContextSnapshot
import site.addzero.biz.system.agent.conversation.*
import site.addzero.biz.system.agent.conversation.generated.entity.*
import site.addzero.biz.system.agent.response.*
import site.addzero.biz.system.agent.tool.generated.entity.*
import site.addzero.platform.persistence.Transaction
import tools.jackson.databind.JsonNode
import java.time.LocalDateTime

@Single
internal class AgentToolCallPersistence(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
) {
    suspend fun claimContinuations(
        request: AgentResponseCreateRequest,
        actor: AgentActor,
        resolution: AgentConversationResolution,
    ): List<AgentToolContinuation> {
        val outputs = request.input.rawItems()
            .filter { item -> item["type"]?.stringValue() == "function_call_output" }
        if (outputs.isEmpty()) {
            return emptyList()
        }
        val replayedCalls = request.input.rawItems()
            .filter { item -> item["type"]?.stringValue() == "function_call" }
            .associateBy { item -> item["call_id"].stringValue() }

        return transaction {
            outputs.map { item ->
                val callId = item["call_id"].stringValue()
                val pending = requireOwnedToolCall(callId, actor)
                pending.requireWaiting()
                pending.requireContinuationScope(request, resolution, replayedCalls[callId])
                if (
                    pending.handling == AgentFunctionCallHandling.CONFIRMATION_REQUIRED &&
                    pending.contextSnapshotId != request.metadata[CONTEXT_SNAPSHOT_METADATA_KEY]
                ) {
                    throw AgentResponseProtocolException(
                        message = "confirmed tool must use the original page context snapshot",
                        param = "metadata.agent_context_snapshot_id",
                        errorCode = "context_snapshot_mismatch",
                        httpStatus = 409,
                    )
                }
                val output = item["output"].asToolOutput()
                val decision = if (pending.handling == AgentFunctionCallHandling.CONFIRMATION_REQUIRED) {
                    output.toApprovalDecision()
                } else {
                    null
                }
                val continuation = AgentToolContinuation(
                    callId = pending.callId,
                    providerCallId = pending.providerCallId,
                    name = pending.toolName,
                    arguments = pending.arguments,
                    output = when (decision) {
                        ApprovalDecision.REJECTED -> "{\"approved\":false,\"message\":\"The user rejected this operation.\"}"
                        ApprovalDecision.APPROVED -> null
                        null -> output
                    },
                    executeLocally = decision == ApprovalDecision.APPROVED,
                )
                val claimed = StoredAgentToolCall {
                    id = pending.id
                    status = StoredAgentToolCallStatus.PROCESSING
                    this.output = output
                    updaterId = actor.userId
                }
                sqlClient.save(claimed, SaveMode.UPDATE_ONLY)
                continuation
            }
        }
    }

    suspend fun savePending(
        drafts: List<PendingAgentToolCall>,
        response: AgentResponse,
        conversation: StoredAgentConversation?,
        pageContext: AgentResolvedContextSnapshot?,
        actor: AgentActor,
    ) {
        if (drafts.isEmpty()) {
            return
        }
        transaction {
            drafts.forEach { draft ->
                val entity = StoredAgentToolCall {
                    callId = draft.call.callId
                    responseId = response.id
                    this.conversation = conversation?.let { value -> StoredAgentConversation { id = value.id } }
                    functionItemId = draft.call.id
                    providerCallId = draft.source.providerCallId ?: draft.call.callId
                    toolName = draft.call.name
                    arguments = draft.call.arguments
                    handling = draft.source.handling
                    status = StoredAgentToolCallStatus.WAITING
                    contextSnapshotId = pageContext?.id
                    output = null
                    expiresAt = LocalDateTime.now().plusMinutes(PENDING_TOOL_CALL_TTL_MINUTES)
                    tenantId = actor.tenantId
                    creatorId = actor.userId
                    updaterId = actor.userId
                }
                sqlClient.save(entity, SaveMode.INSERT_ONLY)
            }
        }
    }

    suspend fun markResolved(callIds: Set<String>, actor: AgentActor) {
        if (callIds.isEmpty()) {
            return
        }
        transaction {
            callIds.forEach { callId ->
                val pending = requireOwnedToolCall(callId, actor)
                if (pending.status != StoredAgentToolCallStatus.PROCESSING) {
                    throw AgentResponseProtocolException(
                        message = "function call is not being processed",
                        param = "input.call_id",
                        errorCode = "invalid_function_call_state",
                        httpStatus = 409,
                    )
                }
                val resolved = StoredAgentToolCall {
                    id = pending.id
                    status = StoredAgentToolCallStatus.RESOLVED
                    updaterId = actor.userId
                }
                sqlClient.save(resolved, SaveMode.UPDATE_ONLY)
            }
        }
    }

    private fun requireOwnedToolCall(callId: String, actor: AgentActor): StoredAgentToolCall {
        val call = sqlClient.createQuery(StoredAgentToolCall::class) {
            where(table.callId eq callId)
            where(table.creatorId eq actor.userId)
            where(table.tenantId eq actor.tenantId)
            select(
                table.fetchBy {
                    allScalarFields()
                    conversation { allScalarFields() }
                },
            )
        }.fetchOneOrNull() ?: throw inaccessibleToolCall()
        return call
    }
}

private enum class ApprovalDecision {
    APPROVED,
    REJECTED,
}

private fun StoredAgentToolCall.requireWaiting() {
    if (status != StoredAgentToolCallStatus.WAITING) {
        throw AgentResponseProtocolException(
            message = "function call output has already been submitted",
            param = "input.call_id",
            errorCode = "invalid_function_call_state",
            httpStatus = 409,
        )
    }
    if (!expiresAt.isAfter(LocalDateTime.now())) {
        throw AgentResponseProtocolException(
            message = "function call has expired",
            param = "input.call_id",
            errorCode = "function_call_expired",
            httpStatus = 409,
        )
    }
}

private fun StoredAgentToolCall.requireContinuationScope(
    request: AgentResponseCreateRequest,
    resolution: AgentConversationResolution,
    replayedCall: JsonNode?,
) {
    val matchesPreviousResponse = request.previousResponseId == responseId
    val matchesConversation = conversation?.id != null && conversation?.id == resolution.entity?.id
    val matchesReplay = replayedCall?.let { item ->
        item["name"]?.stringValue() == toolName &&
            item["arguments"]?.stringValue() == arguments
    } == true
    if (!matchesPreviousResponse && !matchesConversation && !matchesReplay) {
        throw AgentResponseProtocolException(
            message = "function call does not belong to this response or conversation",
            param = "input.call_id",
            errorCode = "function_call_scope_mismatch",
            httpStatus = 409,
        )
    }
}

private fun JsonNode.asToolOutput(): String = if (isString) stringValue() else toString()

private fun String.toApprovalDecision(): ApprovalDecision {
    val normalized = trim()
    val json = runCatching { responseMapper.readTree(normalized) }.getOrNull()
    val approved = when {
        json?.isBoolean == true -> json.booleanValue()
        json?.isObject == true && json["approved"]?.isBoolean == true -> json["approved"].booleanValue()
        normalized.lowercase() in setOf("approved", "approve", "true") -> true
        normalized.lowercase() in setOf("rejected", "reject", "false") -> false
        else -> throw AgentResponseProtocolException(
            message = "confirmation output must state whether the operation is approved",
            param = "input.output",
            errorCode = "invalid_confirmation_output",
        )
    }
    return if (approved) ApprovalDecision.APPROVED else ApprovalDecision.REJECTED
}

private fun inaccessibleToolCall() = AgentResponseProtocolException(
    message = "function call was not found or is not accessible",
    param = "input.call_id",
    errorCode = "not_found",
    httpStatus = 404,
)
