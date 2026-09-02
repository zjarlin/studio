package site.addzero.biz.system.message.generated.service

import site.addzero.biz.system.message.*

import site.addzero.util.str.optionalTrim
import site.addzero.biz.system.message.generated.constants.MessageConstants.ALL_MESSAGE_TYPE
import site.addzero.biz.system.message.generated.constants.MessageConstants.COMMON_BUSINESS_ERROR_CODE
import site.addzero.biz.system.message.generated.constants.MessageConstants.INSPECTION_MESSAGE_TYPE
import site.addzero.biz.system.message.generated.constants.MessageConstants.USER_MESSAGE_TYPE_DICTIONARY_CODE

import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.message.generated.entity.*
import site.addzero.biz.system.message.generated.dto.MessageTabOutput
import site.addzero.biz.system.message.generated.dto.MessageTabState
import site.addzero.biz.system.message.generated.dto.NotifyMessagePublishInput
import site.addzero.biz.system.message.generated.dto.NotifyTemplateSendInput
import site.addzero.biz.system.message.generated.dto.UserMessageOutput
import site.addzero.biz.system.message.generated.dto.UserMessagePageInput
import site.addzero.biz.system.message.generated.dto.UserMessagePageOutput
import site.addzero.biz.system.message.generated.service.MessageApplicationService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.count
import org.babyfish.jimmer.sql.kt.ast.expression.desc
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.ge
import org.babyfish.jimmer.sql.kt.ast.expression.ilike
import org.babyfish.jimmer.sql.kt.ast.expression.isNotNull
import org.babyfish.jimmer.sql.kt.ast.expression.isNull
import org.babyfish.jimmer.sql.kt.ast.expression.le
import org.babyfish.jimmer.sql.kt.ast.expression.or
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import org.babyfish.jimmer.sql.kt.ast.query.KMutableRootQuery
import org.koin.core.annotation.Single
import site.addzero.biz.system.SystemFoundationQueries
import site.addzero.biz.system.message.generated.service.UserMessageService as UserMessageCrudService
import site.addzero.biz.system.user.generated.entity.SystemDept
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.biz.system.user.generated.entity.depts
import site.addzero.biz.system.user.generated.entity.id as systemUserId
import site.addzero.biz.system.user.generated.entity.name as systemDeptName
import site.addzero.platform.core.BusinessException
import site.addzero.platform.lowcode.createResponseFetcher
import site.addzero.platform.persistence.Transaction
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter

@Single
class MessageServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val foundationQueries: SystemFoundationQueries,
    private val notifyMessagePublisher: NotifyMessagePublisher,
    userMessageService: UserMessageCrudService,
) : MessageApplicationService {
    private val responseFetcher: Fetcher<UserMessage> =
        userMessageService.contract.createResponseFetcher(UserMessage::class)
            .add("creator")
            .add("updater")

    override suspend fun findPage(request: UserMessagePageInput): UserMessagePageOutput =
        withContext(Dispatchers.IO) {
            val query = request
            val statement = sqlClient.createQuery(UserMessage::class) {
                where(table.userId eq query.userId)
                applyTenantScope(query.tenantId)
                query.types?.takeIf(List<String>::isNotEmpty)?.let { values ->
                    where(table.type valueIn values)
                }
                query.keyword.optionalTrim()?.let { keyword ->
                    where(
                        or(
                            table.type ilike keyword,
                            table.title ilike keyword,
                            table.content ilike keyword,
                        ),
                    )
                }
                query.readStatus?.let { read ->
                    val readTime = table.readTime
                    where(if (read) readTime.isNotNull() else readTime.isNull())
                }
                query.createTimeStart?.let { start -> where(table.createTime ge start) }
                query.createTimeEnd?.let { end -> where(table.createTime le end) }
                orderBy(
                    table.createTime.desc(),
                    table.id.desc(),
                )
                select(table.fetch(responseFetcher))
            }
            val rows: List<UserMessage>
            val total: Long
            if (query.pageSize == -1) {
                rows = statement.execute()
                total = rows.size.toLong()
            } else {
                val page = statement.fetchPage(query.pageNo - 1, query.pageSize)
                rows = page.rows
                total = page.totalRowCount
            }
            UserMessagePageOutput(toResponses(rows), total)
        }

    override suspend fun findMessage(
        id: Long,
        userId: Long,
        tenantId: Long?,
        types: List<String>?,
    ): UserMessageOutput? =
        withContext(Dispatchers.IO) {
            val rows = sqlClient.createQuery(UserMessage::class) {
                where(table.userId eq userId)
                applyTenantScope(tenantId)
                types?.takeIf(List<String>::isNotEmpty)?.let { values ->
                    where(table.type valueIn values)
                }
                where(
                    or(
                        table.sourceId eq id,
                        table.id eq id,
                    ),
                )
                select(table.fetch(responseFetcher))
            }.execute()
            toResponses(rows).firstOrNull()
        }

    override suspend fun findTabs(userId: Long, tenantId: Long?, superAdmin: Boolean): List<MessageTabOutput> {
        val configuredTypes = foundationQueries.findDictDataByType(USER_MESSAGE_TYPE_DICTIONARY_CODE)
            .map { item -> item.value }
            .filterNot { type -> type == ALL_MESSAGE_TYPE || type == INSPECTION_MESSAGE_TYPE }
            .distinct()
        val state = withContext(Dispatchers.IO) {
            val existingTypes = if (superAdmin) {
                emptySet()
            } else {
                sqlClient.createQuery(UserMessage::class) {
                    where(table.userId eq userId)
                    applyTenantScope(tenantId)
                    groupBy(table.type)
                    select(table.type)
                }.execute().toSet()
            }
            val unreadByType = sqlClient.createQuery(UserMessage::class) {
                where(table.userId eq userId)
                applyTenantScope(tenantId)
                where(table.readTime.isNull())
                groupBy(table.type)
                select(table.type, count(table))
            }.execute().associate { row -> row._1 to row._2 }
            MessageTabState(existingTypes, unreadByType)
        }
        return buildMessageTabs(configuredTypes, state.existingTypes, state.unreadByType, superAdmin)
    }

    override suspend fun countUnread(userId: Long, tenantId: Long?, types: List<String>?): Long = withContext(Dispatchers.IO) {
        sqlClient.createQuery(UserMessage::class) {
            where(table.userId eq userId)
            applyTenantScope(tenantId)
            where(table.readTime.isNull())
            types?.takeIf(List<String>::isNotEmpty)?.let { values ->
                where(table.type valueIn values)
            }
            select(count(table))
        }.execute().firstOrNull() ?: 0
    }

    override suspend fun markRead(
        id: Long,
        userId: Long,
        tenantId: Long?,
        types: List<String>?,
        actorUserId: Long?,
    ): Int = transaction {
        val message = findMessageEntity(id, userId, tenantId, types) ?: return@transaction 0
        if (message.readTime != null) {
            return@transaction 0
        }
        markMessagesRead(listOf(message.id), actorUserId)
        1
    }

    override suspend fun markAllRead(userId: Long, tenantId: Long?, types: List<String>?, actorUserId: Long?): Int =
        transaction {
            val ids = findUnreadIds(userId, tenantId, types, null)
            markMessagesRead(ids, actorUserId)
            ids.size
        }

    override suspend fun markIdsRead(ids: List<Long>, userId: Long, tenantId: Long?, actorUserId: Long?): Boolean =
        transaction {
            val matchedIds = findUnreadIds(userId, tenantId, null, ids)
            markMessagesRead(matchedIds, actorUserId)
            true
        }

    override suspend fun sendNotify(
        actorUserId: Long?,
        tenantId: Long?,
        request: NotifyTemplateSendInput,
    ): Long = transaction {
        val command = request
        val userId = command.userId ?: throw BusinessException(COMMON_BUSINESS_ERROR_CODE, "用户编号不能为空")
        val templateCode = command.templateCode.optionalTrim()
            ?: throw BusinessException(COMMON_BUSINESS_ERROR_CODE, "消息类型不能为空")
        val publishCommand = NotifyMessagePublishInput(
            userId = userId,
            templateCode = templateCode,
            sourceId = null,
            title = null,
            templateParams = command.templateParams,
            actorUserId = actorUserId,
            tenantId = tenantId,
        )
        notifyMessagePublisher.publishInCurrentTransaction(publishCommand)
    }

    private fun findMessageEntity(id: Long, userId: Long, tenantId: Long?, types: List<String>?): UserMessage? =
        sqlClient.createQuery(UserMessage::class) {
            where(table.userId eq userId)
            applyTenantScope(tenantId)
            types?.takeIf(List<String>::isNotEmpty)?.let { values ->
                where(table.type valueIn values)
            }
            where(or(table.sourceId eq id, table.id eq id))
            select(table)
        }.execute().firstOrNull()

    private fun findUnreadIds(
        userId: Long,
        tenantId: Long?,
        types: List<String>?,
        ids: List<Long>?,
    ): List<Long> =
        sqlClient.createQuery(UserMessage::class) {
            where(table.userId eq userId)
            applyTenantScope(tenantId)
            where(table.readTime.isNull())
            types?.takeIf(List<String>::isNotEmpty)?.let { values ->
                where(table.type valueIn values)
            }
            ids?.takeIf(List<Long>::isNotEmpty)?.let { values -> where(table.id valueIn values) }
            select(table.id)
        }.execute()

    private fun markMessagesRead(ids: List<Long>, actorUserId: Long?) {
        if (ids.isEmpty()) {
            return
        }
        val now = LocalDateTime.now()
        val entities = ids.map { messageId ->
            UserMessage {
                id = messageId
                readTime = now
                updater = actorUserId?.let { userId -> SystemUser { id = userId } }
                updateTime = now
            }
        }
        sqlClient.saveEntities(entities) {
            setMode(SaveMode.UPDATE_ONLY)
        }
    }

    private fun toResponses(messages: List<UserMessage>): List<UserMessageOutput> {
        val publisherDeptNames = findPublisherDeptNames(messages.mapNotNull { message -> message.creator?.id }.toSet())
        return messages.map { message ->
            val recipientDeptNames = message.user?.depts.orEmpty()
                .mapNotNull(SystemDept::name)
                .distinct()
            UserMessageOutput(
                id = message.id,
                createTime = message.createTime,
                updateTime = message.updateTime,
                updater = message.updater?.id,
                creator = message.creator?.id,
                tenantId = message.tenantId,
                user = message.user,
                type = message.type,
                sourceId = message.sourceId,
                urgentStatus = message.urgentStatus,
                title = message.title,
                content = message.content,
                params = message.params,
                readTime = message.readTime,
                publisherDeptNames = message.creator?.id?.let(publisherDeptNames::get).orEmpty(),
                recipientDeptNames = recipientDeptNames,
                readStatus = message.readStatus,
            )
        }
    }

    private fun findPublisherDeptNames(userIds: Set<Long>): Map<Long, List<String>> {
        if (userIds.isEmpty()) {
            return emptyMap()
        }
        return sqlClient.createQuery(SystemUser::class) {
            val dept = table.asTableEx().depts
            where(table.systemUserId valueIn userIds)
            select(table.systemUserId, dept.systemDeptName)
        }.execute()
            .groupBy({ row -> row._1 }, { row -> row._2 })
            .mapValues { (_, names) -> names.mapNotNull { name -> name?.optionalTrim() }.distinct() }
    }
}

private fun KMutableRootQuery.ForEntity<UserMessage>.applyTenantScope(tenantId: Long?) {
    tenantId?.let { value -> where(table.tenantId eq value) }
}

internal fun buildMessageTabs(
    configuredTypes: List<String>,
    existingTypes: Set<String>,
    unreadByType: Map<String, Long>,
    superAdmin: Boolean,
): List<MessageTabOutput> {
    val visibleTypes = if (superAdmin) {
        configuredTypes
    } else {
        configuredTypes.filter(existingTypes::contains)
    }
    return listOf(MessageTabOutput(ALL_MESSAGE_TYPE, unreadByType.values.sum())) +
        visibleTypes.map { type -> MessageTabOutput(type, unreadByType[type] ?: 0) }
}

fun renderNotifyTemplate(template: String, params: Map<String, Any?>): String {
    val rendered = params.entries.fold(template) { content, (key, value) ->
        val text = value?.toString().orEmpty()
        content.replace("{{$key}}", text).replace("\${$key}", text).replace("{$key}", text)
    }
    return rendered.replace(UNRESOLVED_TEMPLATE_PARAMETER, "")
}

internal fun Map<String, String>.firstVisible(vararg keys: String): String? =
    keys.firstNotNullOfOrNull { key -> this[key].optionalTrim() }

private val UNRESOLVED_TEMPLATE_PARAMETER =
    Regex("""\{\{[A-Za-z_][A-Za-z0-9_]*}}|\$\{[A-Za-z_][A-Za-z0-9_]*}|\{[A-Za-z_][A-Za-z0-9_]*}""")
