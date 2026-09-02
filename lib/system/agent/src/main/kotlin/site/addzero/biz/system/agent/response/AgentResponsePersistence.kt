package site.addzero.biz.system.agent.response

import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.koin.core.annotation.Single
import site.addzero.biz.system.agent.conversation.*
import site.addzero.biz.system.agent.conversation.generated.entity.*
import site.addzero.biz.system.agent.response.generated.entity.*
import site.addzero.biz.system.agent.response.execution.AgentRunTrace
import site.addzero.biz.system.agent.response.execution.AgentRunTraceItem
import site.addzero.platform.persistence.Transaction
import tools.jackson.databind.JsonNode
import java.time.ZoneId

@Single
internal class AgentResponsePersistence(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
) {
    suspend fun createConversation(
        request: AgentConversationCreateRequest,
        actor: AgentActor,
    ): AgentConversation = transaction {
        val conversation = StoredAgentConversation {
            externalId = newAgentConversationId()
            title = DEFAULT_CONVERSATION_TITLE
            modelId = null
            status = 1
            metadata = request.metadata
            tenantId = actor.tenantId
            creatorId = actor.userId
            updaterId = actor.userId
        }
        val saved = sqlClient.save(conversation, SaveMode.INSERT_ONLY).modifiedEntity
        appendConversationItems(saved, request.items, actor)
        AgentConversation(
            id = saved.externalId,
            createdAt = saved.createTime.atZone(ZoneId.systemDefault()).toEpochSecond(),
            metadata = saved.metadata,
        )
    }

    suspend fun resolveConversation(
        request: AgentResponseCreateRequest,
        actor: AgentActor,
    ): AgentConversationResolution {
        request.conversation?.let { reference ->
            val conversation = requireOwnedConversation(reference.id, actor)
            return AgentConversationResolution(conversation, reference, persistItems = true)
        }
        request.previousResponseId?.let { previousId ->
            val previous = requireOwnedResponse(previousId, actor)
            val conversation = previous.conversation ?: if (request.store) {
                createInternalConversation(request, actor)
            } else {
                null
            }
            return AgentConversationResolution(
                entity = conversation,
                publicReference = previous.payload.conversation,
                persistItems = request.store,
            )
        }
        if (!request.store) {
            return AgentConversationResolution(null, null, persistItems = false)
        }
        return AgentConversationResolution(
            entity = createInternalConversation(request, actor),
            publicReference = null,
            persistItems = true,
        )
    }

    fun requireOwnedResponse(responseId: String, actor: AgentActor): StoredAgentResponse {
        val response = sqlClient.createQuery(StoredAgentResponse::class) {
            where(table.responseId eq responseId)
            where(table.stored eq true)
            where(table.creatorId eq actor.userId)
            where(table.tenantId eq actor.tenantId)
            select(
                table.fetchBy {
                    allScalarFields()
                    conversation { allScalarFields() }
                },
            )
        }.fetchOneOrNull() ?: throw inaccessibleResource("response", "response_id")
        return response
    }

    fun conversationMessages(conversationId: Long): List<AgentMessage> =
        sqlClient.createQuery(StoredAgentConversationItem::class) {
            where(table.conversation.id eq conversationId)
            orderBy(table.createTime.asc(), table.id.asc())
            select(table.fetchBy { allScalarFields() })
        }.execute().mapNotNull { item -> item.payload.toMessage(item.itemId) }

    fun appendConversationItems(
        conversation: StoredAgentConversation,
        items: List<JsonNode>,
        actor: AgentActor,
    ) {
        items.forEach { payload ->
            val normalized = payload.withPublicItemId()
            val itemId = normalized["id"].stringValue()
            if (findConversationItem(itemId) != null) {
                return@forEach
            }
            val entity = StoredAgentConversationItem {
                this.itemId = itemId
                this.conversation = StoredAgentConversation { id = conversation.id }
                this.payload = normalized
                creatorId = actor.userId
                updaterId = actor.userId
            }
            sqlClient.save(entity, SaveMode.INSERT_ONLY)
        }
    }

    suspend fun persistRunTrace(
        trace: AgentRunTrace,
        responseId: String,
        resolution: AgentConversationResolution,
        actor: AgentActor,
    ) {
        if (!resolution.persistItems) {
            return
        }
        val parts = trace.snapshot().map(AgentRunTraceItem::toMessagePart)
        if (parts.isEmpty()) {
            return
        }
        val conversation = checkNotNull(resolution.entity)
        val message = StoredAgentMessage {
            messageId = responseId.toTraceMessageId()
            this.conversation = StoredAgentConversation { id = conversation.id }
            role = AgentMessageRole.assistant
            payload = AgentMessagePayload(parts)
            creatorId = actor.userId
            updaterId = actor.userId
        }
        sqlClient.save(message, SaveMode.INSERT_ONLY)
    }

    suspend fun saveResponse(
        response: AgentResponse,
        conversation: StoredAgentConversation?,
        actor: AgentActor,
        mode: SaveMode,
        storedId: Long? = null,
    ) = transaction {
        val currentId = storedId ?: if (mode == SaveMode.UPDATE_ONLY) {
            sqlClient.createQuery(StoredAgentResponse::class) {
                where(table.responseId eq response.id)
                select(table.id)
            }.fetchOneOrNull()
        } else {
            null
        }
        val entity = StoredAgentResponse {
            currentId?.let { id = it }
            responseId = response.id
            this.conversation = conversation?.let { value -> StoredAgentConversation { id = value.id } }
            status = response.status
            background = response.background
            stored = response.store
            payload = response
            tenantId = actor.tenantId
            creatorId = actor.userId
            updaterId = actor.userId
        }
        sqlClient.save(entity, mode)
    }

    private suspend fun createInternalConversation(
        request: AgentResponseCreateRequest,
        actor: AgentActor,
    ): StoredAgentConversation = transaction {
        val entity = StoredAgentConversation {
            externalId = newAgentConversationId()
            title = DEFAULT_CONVERSATION_TITLE
            modelId = request.model
            status = 1
            metadata = emptyMap()
            tenantId = actor.tenantId
            creatorId = actor.userId
            updaterId = actor.userId
        }
        sqlClient.save(entity, SaveMode.INSERT_ONLY).modifiedEntity
    }

    private fun requireOwnedConversation(
        conversationId: String,
        actor: AgentActor,
    ): StoredAgentConversation {
        val conversation = sqlClient.createQuery(StoredAgentConversation::class) {
            where(table.externalId eq conversationId)
            where(table.creatorId eq actor.userId)
            where(table.tenantId eq actor.tenantId)
            where(table.status eq 1)
            select(table.fetchBy { allScalarFields() })
        }.fetchOneOrNull() ?: throw inaccessibleResource("conversation", "conversation")
        return conversation
    }

    private fun findConversationItem(itemId: String): StoredAgentConversationItem? =
        sqlClient.createQuery(StoredAgentConversationItem::class) {
            where(table.itemId eq itemId)
            select(table.fetchBy { allScalarFields() })
        }.fetchOneOrNull()

    private fun inaccessibleResource(resource: String, param: String): AgentResponseProtocolException =
        AgentResponseProtocolException(
            message = "$resource was not found or is not accessible",
            param = param,
            errorCode = "not_found",
            httpStatus = 404,
        )
}
