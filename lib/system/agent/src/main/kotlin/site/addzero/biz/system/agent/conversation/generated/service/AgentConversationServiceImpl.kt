package site.addzero.biz.system.agent.conversation.generated.service

import site.addzero.biz.system.agent.conversation.*

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.koin.core.annotation.Single
import site.addzero.biz.system.agent.conversation.generated.entity.*
import site.addzero.biz.system.agent.conversation.generated.service.StoredAgentConversationService
import site.addzero.biz.system.agent.conversation.AgentActor
import site.addzero.biz.system.agent.conversation.AgentExecutionRequest
import site.addzero.biz.system.agent.conversation.generated.service.AgentConversationService
import site.addzero.biz.system.agent.conversation.AgentConversationCreateCommand
import site.addzero.biz.system.agent.conversation.AgentConversationModelCommand
import site.addzero.biz.system.agent.conversation.AgentConversationSummary
import site.addzero.biz.system.agent.conversation.AgentMessageRole
import site.addzero.biz.system.agent.conversation.AgentProviderSettingsCommand
import site.addzero.biz.system.agent.conversation.AgentProviderSettingsView
import site.addzero.biz.system.agent.conversation.AgentMessage
import site.addzero.biz.system.agent.conversation.AgentMessagePart
import site.addzero.biz.system.agent.conversation.ConversationalAgent
import site.addzero.biz.system.agent.conversation.ConversationalRequest
import site.addzero.biz.system.agent.response.execution.AgentContextUsage
import site.addzero.biz.system.agent.response.execution.AgentRunEvent
import site.addzero.biz.system.agent.response.execution.AgentRunPhase
import site.addzero.biz.system.agent.response.execution.AgentRunState
import site.addzero.biz.system.agent.response.plugin.AgentPlugin
import site.addzero.biz.system.agent.response.plugin.AgentPluginRequest
import site.addzero.biz.system.agent.response.plugin.AgentPluginResult
import site.addzero.biz.system.agent.response.plugin.AgentPluginSelection
import site.addzero.biz.system.agent.provider.*
import site.addzero.biz.system.agent.provider.generated.entity.*
import site.addzero.biz.system.agent.response.newAgentConversationId
import site.addzero.biz.system.agent.tool.*
import site.addzero.biz.system.agent.tool.generated.entity.*
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.core.NotFoundException
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.Transaction
import site.addzero.platform.plugin.resolveEnabledPluginOrder
import tools.jackson.databind.JsonNode
import java.net.URI
import java.time.LocalDateTime

@Single
class AgentConversationServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val credentialCipher: AgentCredentialCipher,
    private val modelCatalog: AgentModelCatalog,
    private val conversationalAgent: ConversationalAgent,
    private val plugins: List<AgentPlugin>,
    private val conversationService: StoredAgentConversationService,
    private val callContextProvider: CallContextProvider,
) : AgentConversationService {
    override suspend fun settings(): AgentProviderSettingsView = withContext(Dispatchers.IO) {
        findSettings().toView()
    }

    override suspend fun models(): List<AgentProviderModel> {
        val settings = withContext(Dispatchers.IO) { findSettings() }
            ?: throw ValidationException("请先在设置中保存 API Key 和 Base URL")
        val connection = settings.toConnection()
        return try {
            modelCatalog.list(connection)
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            val safeMessage = error.message.orEmpty().replace(connection.apiKey, "***")
            throw ValidationException(safeMessage.ifBlank { "读取上游模型失败" })
        }
    }

    override suspend fun updateSettings(
        command: AgentProviderSettingsCommand,
        actor: AgentActor,
    ): AgentProviderSettingsView = transaction {
        val current = findSettings()
        val baseUrl = validateBaseUrl(command.baseUrl)
        val plainApiKey = command.apiKey?.trim()?.takeIf(String::isNotEmpty)
        val encryptedApiKey = plainApiKey?.let(credentialCipher::encrypt)
            ?: current?.encryptedApiKey
            ?: throw ValidationException("首次保存必须填写 API Key")
        val entity = StoredAgentProviderSettings {
            current?.id?.let { id = it }
            providerCode = PROVIDER_CODE
            this.baseUrl = baseUrl
            this.encryptedApiKey = encryptedApiKey
            updaterId = actor.userId
            if (current == null) creatorId = actor.userId
        }
        sqlClient.save(entity, if (current == null) SaveMode.INSERT_ONLY else SaveMode.UPDATE_ONLY)
        findSettings().toView()
    }

    override suspend fun conversations(actor: AgentActor): List<AgentConversationSummary> {
        val condition = StoredAgentConversation { status = 1 }
        return withActorContext(actor) { conversationService.listByCondition(condition) }
            .sortedWith(
                compareByDescending<StoredAgentConversation> { conversation -> conversation.updateTime }
                    .thenByDescending { conversation -> conversation.createTime }
                    .thenByDescending { conversation -> conversation.id },
            )
            .map { conversation -> conversation.toSummary() }
    }

    override suspend fun createConversation(
        command: AgentConversationCreateCommand,
        actor: AgentActor,
    ): Long {
        val entity = StoredAgentConversation {
            externalId = newAgentConversationId()
            title = normalizedTitle(command.title)
            modelId = normalizeModelId(command.modelId)
            status = 1
            metadata = emptyMap()
        }
        return withActorContext(actor) { conversationService.create(entity).id }
    }

    override suspend fun updateConversationModel(
        command: AgentConversationModelCommand,
        actor: AgentActor,
    ): Boolean {
        requireConversation(command.conversationId, actor)
        val entity = StoredAgentConversation {
            id = command.conversationId
            modelId = normalizeModelId(command.modelId)
        }
        return withActorContext(actor) { conversationService.update(entity) > 0 }
    }

    override suspend fun deleteConversations(ids: List<Long>, actor: AgentActor): Boolean =
        withActorContext(actor) { conversationService.deleteList(ids) }

    override suspend fun messages(conversationId: Long, actor: AgentActor): List<AgentMessage> = withContext(Dispatchers.IO) {
        requireConversation(conversationId, actor)
        val legacy = findMessages(conversationId).map { message ->
            TimedAgentMessage(message.createTime, 0, message.id, message.toMessage())
        }
        val responses = findConversationItems(conversationId).mapNotNull { item ->
            item.payload.toMessageOrNull()?.let { message ->
                TimedAgentMessage(item.createTime, 1, item.id, message)
            }
        }
        (legacy + responses)
            .sortedWith(compareBy(TimedAgentMessage::createTime, TimedAgentMessage::sourceOrder, TimedAgentMessage::id))
            .map(TimedAgentMessage::message)
    }

    internal suspend fun respond(
        command: AgentExecutionRequest,
        responseMessageId: String,
        observer: suspend (AgentRunEvent) -> Unit,
    ): AgentMessage = execute(
        command = command,
        responseMessageId = responseMessageId,
        observer = observer,
    )

    internal suspend fun agentConnection(): AgentProviderConnection = withContext(Dispatchers.IO) {
        findSettings()?.toConnection()
            ?: throw ValidationException("请先在设置中保存 API Key 和 Base URL")
    }

    private suspend fun execute(
        command: AgentExecutionRequest,
        responseMessageId: String,
        observer: suspend (AgentRunEvent) -> Unit,
    ): AgentMessage {
        val userMessage = command.messages.lastOrNull { message -> message.role == AgentMessageRole.user }
            ?: throw ValidationException("聊天请求缺少用户消息")
        val userInput = userMessage.parts
            .filter { part -> part.type == "text" }
            .joinToString("\n") { part -> part.text.orEmpty() }
            .trim()
        if (userInput.isEmpty()) throw ValidationException("消息内容不能为空")
        val modelId = normalizeModelId(command.modelId)

        val settings = withContext(Dispatchers.IO) { findSettings() }
            ?: throw ValidationException("请先在设置中保存 API Key 和 Base URL")
        val events = linkedMapOf<String, AgentRunEvent>()
        val recordEvent: suspend (AgentRunEvent) -> Unit = { event ->
            events[event.phase.name] = event
            observer(event)
        }
        recordEvent(AgentRunEvent(AgentRunPhase.INTENT, AgentRunState.RUNNING, "正在选择功能插件"))
        val selection = AgentPluginSelection(
            input = userInput,
            context = command.context,
        )
        val selectedPlugin = try {
            plugins
                .resolveEnabledPluginOrder()
                .firstSupporting(selection)
        } catch (error: Exception) {
            recordEvent(AgentRunEvent(AgentRunPhase.INTENT, AgentRunState.FAILED, "功能插件选择失败"))
            throw error
        }
        recordEvent(
            AgentRunEvent(
                AgentRunPhase.INTENT,
                AgentRunState.COMPLETED,
                selectedPlugin?.label ?: "按普通对话处理",
            ),
        )
        val result = executePlugin(
            plugin = selectedPlugin,
            connection = settings.toConnection(),
            command = command,
            userInput = userInput,
            modelId = modelId,
            observer = recordEvent,
        )
        return AgentMessage(
            id = responseMessageId,
            role = AgentMessageRole.assistant,
            parts = buildList {
                events.values.forEach { event -> add(event.toMessagePart()) }
                add(
                    AgentMessagePart(
                        type = "data-context",
                        id = "context-usage",
                        data = result.contextUsage.toData(),
                    ),
                )
                result.parts.forEach(::add)
                add(AgentMessagePart(type = "text", id = "summary", text = result.text))
            },
        )
    }

    private suspend fun executePlugin(
        plugin: AgentPlugin?,
        connection: AgentProviderConnection,
        command: AgentExecutionRequest,
        userInput: String,
        modelId: String,
        observer: suspend (AgentRunEvent) -> Unit,
    ): AgentPluginResult {
        if (plugin != null) {
            return plugin.execute(
                connection = connection,
                request = AgentPluginRequest(
                    messages = command.messages,
                    input = userInput,
                    modelId = modelId,
                    context = command.context,
                    reasoningEffort = command.reasoningEffort,
                    instructions = command.instructions,
                ),
                observer = observer,
            )
        }
        val result = conversationalAgent.respond(
            connection = connection,
            request = ConversationalRequest(
                messages = command.messages,
                input = userInput,
                modelId = modelId,
                reasoningEffort = command.reasoningEffort,
                instructions = command.instructions,
            ),
            observer = observer,
        )
        return AgentPluginResult(
            text = result.text,
            contextUsage = result.contextUsage,
        )
    }

    private suspend fun requireConversation(id: Long, actor: AgentActor): StoredAgentConversation =
        withActorContext(actor) { conversationService.findById(id) }
            ?.takeIf { conversation -> conversation.status == 1 }
            ?: throw NotFoundException("聊天会话不存在")

    private suspend fun <T> withActorContext(actor: AgentActor, block: suspend () -> T): T =
        callContextProvider.withCallContext(
            principal = actor.toLoginPrincipal(),
            visitTenantId = actor.tenantId,
            block = block,
        )

    private fun findMessages(conversationId: Long): List<StoredAgentMessage> =
        sqlClient.createQuery(StoredAgentMessage::class) {
            where(table.conversation.id eq conversationId)
            orderBy(table.createTime.asc(), table.id.asc())
            select(table.fetchBy { allScalarFields() })
        }.execute()

    private fun findConversationItems(conversationId: Long): List<StoredAgentConversationItem> =
        sqlClient.createQuery(StoredAgentConversationItem::class) {
            where(table.conversation.id eq conversationId)
            orderBy(table.createTime.asc(), table.id.asc())
            select(table.fetchBy { allScalarFields() })
        }.execute()

    private fun JsonNode.toMessageOrNull(): AgentMessage? {
        val type = get("type")?.takeIf(JsonNode::isString)?.stringValue()
        val id = get("id")?.takeIf(JsonNode::isString)?.stringValue() ?: return null
        if (type == "function_call") {
            val callId = get("call_id")?.stringValue().orEmpty()
            val callStatus = findToolCall(callId)?.status
            return AgentMessage(
                id = id,
                role = AgentMessageRole.assistant,
                parts = listOf(
                    AgentMessagePart(
                        type = "data-function-call",
                        id = id,
                        data = mapOf(
                            "itemId" to id,
                            "callId" to callId,
                            "name" to get("name")?.stringValue().orEmpty(),
                            "arguments" to get("arguments")?.stringValue().orEmpty(),
                            "status" to if (callStatus == StoredAgentToolCallStatus.WAITING) "pending" else "submitted",
                        ),
                    ),
                ),
            )
        }
        if (type == "function_call_output") return null
        val role = get("role")?.takeIf(JsonNode::isString)?.stringValue()
        if (role !in setOf("user", "assistant")) return null
        return AgentMessage(
            id = id,
            role = if (role == "user") AgentMessageRole.user else AgentMessageRole.assistant,
            parts = listOf(AgentMessagePart(type = "text", text = responseItemText())),
        )
    }

    private fun JsonNode.responseItemText(): String {
        val content = get("content") ?: return ""
        if (content.isString) return content.stringValue()
        if (!content.isArray) return ""
        return content.mapNotNull { part ->
            part["text"]?.takeIf(JsonNode::isString)?.stringValue()
        }.joinToString("\n")
    }

    private fun findToolCall(callId: String): StoredAgentToolCall? =
        sqlClient.createQuery(StoredAgentToolCall::class) {
            where(table.callId eq callId)
            select(table.fetchBy { allScalarFields() })
        }.fetchOneOrNull()

    private fun findSettings(): StoredAgentProviderSettings? =
        sqlClient.createQuery(StoredAgentProviderSettings::class) {
            where(table.providerCode eq PROVIDER_CODE)
            select(table.fetchBy { allScalarFields() })
        }.fetchOneOrNull()

    private fun StoredAgentProviderSettings?.toView(): AgentProviderSettingsView = AgentProviderSettingsView(
        baseUrl = this?.baseUrl ?: DEFAULT_BASE_URL,
        apiKeyConfigured = this != null,
        apiKeyMasked = this?.encryptedApiKey?.let(credentialCipher::decrypt)?.let(::maskApiKey),
    )

    private fun StoredAgentProviderSettings.toConnection(): AgentProviderConnection = AgentProviderConnection(
        apiKey = credentialCipher.decrypt(encryptedApiKey),
        baseUrl = baseUrl,
    )

    private fun StoredAgentConversation.toSummary(): AgentConversationSummary = AgentConversationSummary(
        id = id,
        externalId = externalId,
        title = title,
        modelId = modelId,
        createTime = createTime,
        updateTime = updateTime,
    )

    private fun StoredAgentMessage.toMessage(): AgentMessage = AgentMessage(
        id = messageId,
        role = role,
        parts = payload.parts,
    )

    private fun AgentRunEvent.toMessagePart(): AgentMessagePart = AgentMessagePart(
        type = "data-observation",
        id = "observation-${phase.name.lowercase()}",
        data = linkedMapOf(
            "phase" to phase.name.lowercase(),
            "state" to state.name.lowercase(),
            "label" to label,
        ),
    )

    private fun validateBaseUrl(value: String): String {
        val normalized = value.trim().trimEnd('/')
        val uri = runCatching { URI(normalized) }.getOrNull()
            ?: throw ValidationException("Base URL 格式不正确")
        if (uri.scheme !in setOf("http", "https") || uri.host.isNullOrBlank()) {
            throw ValidationException("Base URL 必须是 HTTP 或 HTTPS 地址")
        }
        if (uri.userInfo != null || uri.query != null || uri.fragment != null) {
            throw ValidationException("Base URL 不能包含账号、查询参数或片段")
        }
        return normalized
    }

    private fun normalizedTitle(value: String?): String = value?.trim()
        ?.replace(Regex("\\s+"), " ")
        ?.take(MAX_TITLE_LENGTH)
        ?.takeIf(String::isNotEmpty)
        ?: DEFAULT_TITLE

    private fun normalizeModelId(value: String): String {
        val normalized = value.trim()
        if (normalized.isEmpty()) throw ValidationException("请选择模型")
        if (normalized.length > MAX_MODEL_ID_LENGTH) throw ValidationException("模型标识不能超过 255 个字符")
        return normalized
    }

    private fun maskApiKey(value: String): String = when {
        value.length <= 4 -> "••••"
        else -> "••••${value.takeLast(4)}"
    }

    private fun AgentContextUsage.toData(): Map<String, Any?> = linkedMapOf(
        "inputTokens" to inputTokens,
        "outputTokens" to outputTokens,
        "totalTokens" to totalTokens,
        "contextWindow" to contextWindow,
        "contextWindowEstimated" to contextWindowEstimated,
        "compactedMessages" to compactedMessages,
    )

    companion object {
        private const val PROVIDER_CODE = "openai"
        private const val DEFAULT_BASE_URL = "https://api.openai.com"
        private const val DEFAULT_TITLE = "新对话"
        private const val MAX_TITLE_LENGTH = 80
        private const val MAX_MODEL_ID_LENGTH = 255
    }
}

private data class TimedAgentMessage(
    val createTime: LocalDateTime,
    val sourceOrder: Int,
    val id: Long,
    val message: AgentMessage,
)

internal fun AgentActor.toLoginPrincipal(): LoginPrincipal? =
    userId?.let { value ->
        LoginPrincipal(
            userId = value,
            userType = requireNotNull(userType) { "认证 Agent 调用缺少用户类型" },
            tenantId = tenantId,
            permissions = permissions,
            roles = roles,
        )
    }

private suspend fun List<AgentPlugin>.firstSupporting(
    selection: AgentPluginSelection,
): AgentPlugin? {
    for (plugin in this) {
        if (plugin.supports(selection)) {
            return plugin
        }
    }
    return null
}
