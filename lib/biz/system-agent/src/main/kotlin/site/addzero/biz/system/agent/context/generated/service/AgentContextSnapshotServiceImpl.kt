package site.addzero.biz.system.agent.context.generated.service

import site.addzero.biz.system.agent.context.*

import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.gt
import org.koin.core.annotation.Single
import site.addzero.biz.system.agent.context.generated.entity.*
import site.addzero.biz.system.agent.context.AgentContextSnapshot
import site.addzero.biz.system.agent.context.AgentContextSnapshotCreateRequest
import site.addzero.biz.system.agent.context.AgentContextSnapshotPolicy
import site.addzero.biz.system.agent.context.generated.service.AgentContextSnapshotService
import site.addzero.biz.system.agent.context.AgentResolvedContextSnapshot
import site.addzero.biz.system.agent.conversation.AgentActor
import site.addzero.biz.system.agent.response.newAgentContextSnapshotId
import site.addzero.biz.system.agent.response.AgentResponseProtocolException
import site.addzero.platform.persistence.Transaction
import tools.jackson.databind.json.JsonMapper
import tools.jackson.module.kotlin.kotlinModule
import java.time.LocalDateTime
import java.time.ZoneId

@Single
class AgentContextSnapshotServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val policy: AgentContextSnapshotPolicy,
) : AgentContextSnapshotService {
    override suspend fun create(
        request: AgentContextSnapshotCreateRequest,
        actor: AgentActor,
    ): AgentContextSnapshot = transaction {
        val userId = actor.requireSnapshotIdentity()
        validatePolicy()
        validatePayloadSize(request)
        val now = LocalDateTime.now()
        val activeCount = countActiveSnapshots(now, userId, actor.tenantId)
        if (activeCount >= policy.maxSnapshotsPerActor) {
            throw AgentResponseProtocolException(
                message = "context snapshot limit exceeded",
                param = "metadata.agent_context_snapshot_id",
                errorCode = "context_snapshot_limit_exceeded",
            )
        }
        val expiresAt = now.plusSeconds(policy.ttlSeconds)
        val entity = StoredAgentContextSnapshot {
            snapshotId = newAgentContextSnapshotId()
            scene = request.scene
            payload = StoredAgentContextSnapshotPayload(
                resourceRefs = request.resourceRefs,
                draft = request.draft,
                state = request.state,
            )
            this.expiresAt = expiresAt
            tenantId = actor.tenantId
            creatorId = userId
            updaterId = userId
        }
        val saved = sqlClient.save(entity, SaveMode.INSERT_ONLY).modifiedEntity
        AgentContextSnapshot(
            id = saved.snapshotId,
            expiresAt = saved.expiresAt.atZone(ZoneId.systemDefault()).toEpochSecond(),
        )
    }

    override suspend fun resolve(
        snapshotId: String,
        actor: AgentActor,
    ): AgentResolvedContextSnapshot {
        val userId = actor.requireSnapshotIdentity()
        val snapshot = findByPublicId(snapshotId, userId, actor.tenantId)
        if (!snapshot.expiresAt.isAfter(LocalDateTime.now())) {
            throw inaccessibleSnapshot()
        }
        return AgentResolvedContextSnapshot(
            id = snapshot.snapshotId,
            scene = snapshot.scene,
            resourceRefs = snapshot.payload.resourceRefs,
            draft = snapshot.payload.draft,
            state = snapshot.payload.state,
        )
    }

    private fun findByPublicId(
        snapshotId: String,
        userId: Long,
        tenantId: Long?,
    ): StoredAgentContextSnapshot =
        sqlClient.createQuery(StoredAgentContextSnapshot::class) {
            where(table.snapshotId eq snapshotId)
            where(table.creatorId eq userId)
            where(table.tenantId eq tenantId)
            select(table.fetchBy { allScalarFields() })
        }.fetchOneOrNull() ?: throw inaccessibleSnapshot()

    private fun countActiveSnapshots(
        now: LocalDateTime,
        userId: Long,
        tenantId: Long?,
    ): Int =
        sqlClient.createQuery(StoredAgentContextSnapshot::class) {
            where(table.expiresAt gt now)
            where(table.creatorId eq userId)
            where(table.tenantId eq tenantId)
            select(table.id)
        }.execute().size

    private fun validatePayloadSize(request: AgentContextSnapshotCreateRequest) {
        val size = snapshotMapper.writeValueAsBytes(request).size
        if (size > policy.maxBytes) {
            throw AgentResponseProtocolException(
                message = "context snapshot exceeds ${policy.maxBytes} bytes",
                param = "metadata.agent_context_snapshot_id",
                errorCode = "context_snapshot_too_large",
            )
        }
    }

    private fun validatePolicy() {
        check(policy.ttlSeconds > 0) { "页面上下文快照 TTL 必须大于 0" }
        check(policy.maxBytes > 0) { "页面上下文快照大小限制必须大于 0" }
        check(policy.maxSnapshotsPerActor > 0) { "页面上下文快照数量限制必须大于 0" }
    }

    private fun inaccessibleSnapshot(): AgentResponseProtocolException = AgentResponseProtocolException(
        message = "context snapshot is missing, expired, or inaccessible",
        param = "metadata.agent_context_snapshot_id",
        errorCode = "invalid_context_snapshot",
    )
}

private val snapshotMapper = JsonMapper.builder().addModule(kotlinModule()).build()

private fun AgentActor.requireSnapshotIdentity(): Long = userId
    ?: throw AgentResponseProtocolException(
        message = "authentication is required",
        param = null,
        errorCode = "authentication_required",
        httpStatus = 401,
        errorType = "authentication_error",
    )
