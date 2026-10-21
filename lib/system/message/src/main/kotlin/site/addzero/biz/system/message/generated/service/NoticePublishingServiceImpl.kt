package site.addzero.biz.system.message.generated.service

import site.addzero.biz.system.message.*

import site.addzero.biz.system.message.generated.constants.MessageConstants.ANNOUNCEMENT_TYPE
import site.addzero.biz.system.message.generated.constants.MessageConstants.DEFAULT_TENANT_ID
import site.addzero.biz.system.message.generated.constants.MessageConstants.NOTICE_NOT_FOUND_ERROR_CODE

import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.message.generated.entity.*
import site.addzero.biz.system.message.generated.service.NoticePublishingService
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import org.babyfish.jimmer.sql.transaction.TxConnectionManager
import org.koin.core.annotation.Single
import site.addzero.biz.system.message.generated.service.NoticeService as NoticeCrudService
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.biz.system.user.generated.entity.depts
import site.addzero.biz.system.user.generated.entity.roles
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.crud.entity.service.CrudMutationSpi
import site.addzero.platform.lowcode.createResponseFetcher
import site.addzero.platform.persistence.Transaction
import java.time.Clock
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import kotlin.reflect.KClass
import site.addzero.biz.system.user.generated.entity.id as systemDeptId
import site.addzero.biz.system.user.generated.entity.id as systemRoleId
import site.addzero.biz.system.user.generated.entity.id as systemUserId
import site.addzero.biz.system.user.generated.entity.tenantId as systemUserTenantId

/**
 * 基于 Jimmer 的通知公告发布服务。
 */
@Single
class NoticePublishingServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    noticeService: NoticeCrudService,
    private val callContextProvider: CallContextProvider,
    private val clock: Clock = Clock.systemDefaultZone(),
) : NoticePublishingService {
    private val context
        get() = callContextProvider.current
    private val responseFetcher: Fetcher<Notice> = noticeService.contract.createResponseFetcher(Notice::class)
        .add("users")
        .add("depts")
        .add("roles")

    override suspend fun publish(id: Long): Notice = transaction {
        val notice = findNotice(id)
            ?: throw BusinessException(NOTICE_NOT_FOUND_ERROR_CODE, "通知公告不存在")
        val publishedTime = LocalDateTime.now(clock)
        sqlClient.save(
            Notice {
                this.id = id
                this.publishedTime = publishedTime
                // 发布动作必须同时推进发布状态，否则列表与筛选仍显示「未发布」
                this.publishStatus = PUBLISHED_STATUS
                updater = context.userId?.let { userId -> SystemUser { this.id = userId } }
            },
        ) {
            setMode(SaveMode.UPDATE_ONLY)
        }

        val userIds = findPublishUserIds(notice)
        sqlClient.createDelete(UserMessage::class) {
            where(table.sourceId eq id)
        }.execute()
        if (isEffective(notice, publishedTime) && userIds.isNotEmpty()) {
            createMessages(notice, publishedTime, userIds)
        }
        checkNotNull(findNotice(id)) { "通知公告发布后无法重新查询: $id" }
    }

    private fun findNotice(id: Long): Notice? =
        sqlClient.createQuery(Notice::class) {
            where(table.id eq id)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.fetch(responseFetcher))
        }.execute().firstOrNull()

    private fun findPublishUserIds(notice: Notice): List<Long> {
        val candidateIds = linkedSetOf<Long>()
        candidateIds += notice.users.map(SystemUser::id).filter { id -> id > 0 }
        notice.depts.map(SystemDept::id).filter { id -> id > 0 }.distinct().takeIf(List<Long>::isNotEmpty)?.let { deptIds ->
            candidateIds += sqlClient.createQuery(SystemUser::class) {
                val dept = table.asTableEx().depts
                where(dept.systemDeptId valueIn deptIds)
                select(table.systemUserId)
            }.execute()
        }
        notice.roles.map(SystemRole::id).filter { id -> id > 0 }.distinct().takeIf(List<Long>::isNotEmpty)?.let { roleIds ->
            candidateIds += sqlClient.createQuery(SystemUser::class) {
                val role = table.asTableEx().roles
                where(role.systemRoleId valueIn roleIds)
                select(table.systemUserId)
            }.execute()
        }
        if (candidateIds.isEmpty()) {
            return emptyList()
        }
        return sqlClient.createQuery(SystemUser::class) {
            where(table.systemUserId valueIn candidateIds)
            notice.tenantId?.let { tenantId -> where(table.systemUserTenantId eq tenantId) }
            select(table.systemUserId)
        }.execute().distinct().sorted()
    }

    private fun createMessages(
        notice: Notice,
        publishedTime: LocalDateTime,
        userIds: List<Long>,
    ) {
        val messageType = notice.messageType.trim().ifEmpty { ANNOUNCEMENT_TYPE }
        val template = sqlClient.createQuery(NotifyTemplate::class) {
            where(table.code eq messageType)
            select(table)
        }.execute().firstOrNull()
        val params = notice.toMessageParams(publishedTime, messageType)
        val title = template?.name
            ?.let { value -> renderNotifyTemplate(value, params) }
            ?.takeIf(String::isNotBlank)
            ?: notice.title
        val content = template?.content
            ?.let { value -> renderNotifyTemplate(value, params) }
            ?.takeIf(String::isNotBlank)
            ?: notice.content.orEmpty()
        val messages = userIds.map { userId ->
            UserMessage {
                user = SystemUser { id = userId }
                tenantId = notice.tenantId ?: context.visitTenantId
                type = template?.code ?: messageType
                sourceId = notice.id
                urgentStatus = notice.level
                this.title = title
                this.content = content
                this.params = params
                readTime = null
                creator = context.userId?.let { creatorId -> SystemUser { id = creatorId } }
                updater = context.userId?.let { updaterId -> SystemUser { id = updaterId } }
            }
        }
        sqlClient.saveEntities(messages) {
            setMode(SaveMode.INSERT_ONLY)
        }
    }
}

/**
 * 在低代码保存范围关联后补齐租户字段。
 */
@Single
class NoticeScopeMutationImpl(
    private val connectionManager: TxConnectionManager,
    private val callContextProvider: CallContextProvider,
) : CrudMutationSpi<Notice> {
    override val entityClass: KClass<Notice> = Notice::class

    override fun afterCreate(entity: Notice) {
        updateScopeTenant(entity.id)
    }

    override fun afterUpsert(entity: Notice) {
        updateScopeTenant(entity.id)
    }

    override fun afterUpdate(entity: Notice) {
        updateScopeTenant(entity.id)
    }

    override fun beforeDelete(ids: List<Long>) {
        val placeholders = ids.joinToString(",") { "?" }
        connectionManager.execute { connection ->
            connection.prepareStatement("DELETE FROM system_notice_scope WHERE notice_id IN ($placeholders)").use { statement ->
                ids.forEachIndexed { index, id -> statement.setLong(index + 1, id) }
                statement.executeUpdate()
            }
        }
    }

    private fun updateScopeTenant(noticeId: Long) {
        connectionManager.execute { connection ->
            connection.prepareStatement(
                "UPDATE system_notice_scope SET tenant_id = ? WHERE notice_id = ?",
            ).use { statement ->
                statement.setLong(1, callContextProvider.current.visitTenantId ?: DEFAULT_TENANT_ID)
                statement.setLong(2, noticeId)
                statement.executeUpdate()
            }
        }
    }
}

internal fun isNoticeEffective(
    startTime: LocalDateTime?,
    endTime: LocalDateTime?,
    now: LocalDateTime,
): Boolean = (startTime == null || !now.isBefore(startTime)) &&
    (endTime == null || !now.isAfter(endTime))

private fun isEffective(notice: Notice, now: LocalDateTime): Boolean =
    isNoticeEffective(notice.startTime, notice.endTime, now)

private fun Notice.toMessageParams(publishedTime: LocalDateTime, messageType: String): Map<String, String> =
    buildMap {
        put("noticeId", id.toString())
        put("type", messageType)
        put("messageType", messageType)
        put("title", title)
        put("publishedTime", publishedTime.format(NOTICE_MESSAGE_TIME_FORMATTER))
        content?.takeIf(String::isNotBlank)?.let { value -> put("content", value) }
        level?.takeIf(String::isNotBlank)?.let { value -> put("level", value) }
        publisherDept?.takeIf(String::isNotBlank)?.let { value -> put("publisherDept", value) }
    }

private val NOTICE_MESSAGE_TIME_FORMATTER = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")

/** 与 system_notice_publish_status 字典一致：1 为已发布。 */
private const val PUBLISHED_STATUS: String = "1"
