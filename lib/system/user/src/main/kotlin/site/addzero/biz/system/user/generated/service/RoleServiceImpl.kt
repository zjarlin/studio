package site.addzero.biz.system.user.generated.service

import site.addzero.biz.system.user.*

import site.addzero.util.str.optionalTrim
import site.addzero.biz.system.user.generated.constants.UserConstants.ROLE_HAS_MENU
import site.addzero.biz.system.user.generated.constants.UserConstants.ROLE_HAS_USER
import site.addzero.biz.system.user.generated.constants.UserConstants.ROLE_NOT_EXISTS
import site.addzero.biz.system.user.generated.constants.UserConstants.ROLE_SUPER_ADMIN_CANNOT_DELETE
import site.addzero.biz.system.user.generated.constants.UserConstants.ROLE_SUPER_ADMIN_CANNOT_UPDATE
import site.addzero.biz.system.user.generated.constants.UserConstants.SUPER_ADMIN_ROLE
import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.user.generated.dto.RolePageQuery
import site.addzero.biz.system.user.generated.service.RoleService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.ImmutableObjects
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.babyfish.jimmer.sql.kt.ast.expression.count
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.ge
import org.babyfish.jimmer.sql.kt.ast.expression.ilike
import org.babyfish.jimmer.sql.kt.ast.expression.le
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import org.koin.core.annotation.Single
import site.addzero.biz.system.user.generated.service.SystemRoleService as SystemRoleCrudService
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.PageResult
import site.addzero.platform.core.ValidationException
import site.addzero.platform.lowcode.createResponseFetcher
import site.addzero.platform.persistence.Transaction

@Single
class RoleServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    roleService: SystemRoleCrudService,
    private val callContextProvider: CallContextProvider,
) : RoleService {
    private val context
        get() = callContextProvider.current
    private val responseFetcher: Fetcher<SystemRole> =
        roleService.contract.createResponseFetcher(SystemRole::class)

    override suspend fun create(role: SystemRole): SystemRole = transaction {
        val prepared = role.validateAndNormalize(context.visitTenantId)
        val saved = sqlClient.save(prepared) {
            setMode(SaveMode.INSERT_ONLY)
        }
        findResponseRequired(saved.modifiedEntity.id)
    }

    override suspend fun upsert(role: SystemRole): SystemRole = transaction {
        val id = role.loadedId()
        id?.let(::validateMutable)
        val prepared = role.validateAndNormalize(context.visitTenantId)
        val saved = sqlClient.save(prepared) {
            setMode(SaveMode.NON_IDEMPOTENT_UPSERT)
        }
        findResponseRequired(saved.modifiedEntity.id)
    }

    override suspend fun update(role: SystemRole): Int = transaction {
        val id = role.loadedId() ?: throw ValidationException("角色编号不能为空")
        validateMutable(id)
        val prepared = role.validateAndNormalize(context.visitTenantId)
        sqlClient.save(prepared) {
            setMode(SaveMode.UPDATE_ONLY)
        }.totalAffectedRowCount
    }

    override suspend fun delete(id: Long): Boolean = transaction {
        val role = findGuardRequired(id)
        validateDeletable(listOf(role))
        sqlClient.deleteById(SystemRole::class, id).totalAffectedRowCount > 0
    }

    override suspend fun deleteList(ids: List<Long>): Boolean = transaction {
        if (ids.isEmpty()) {
            return@transaction true
        }
        val normalizedIds = ids.distinct()
        val roles = findGuardRoles(normalizedIds)
        if (roles.size != normalizedIds.size) {
            throw BusinessException(ROLE_NOT_EXISTS, "角色不存在")
        }
        validateDeletable(roles)
        sqlClient.deleteByIds(SystemRole::class, normalizedIds).totalAffectedRowCount > 0
    }

    override suspend fun findPage(query: RolePageQuery): PageResult<SystemRole> = withContext(Dispatchers.IO) {
        val statement = sqlClient.createQuery(SystemRole::class) {
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            query.name.optionalTrim()?.let { value -> where(table.name ilike value) }
            query.code.optionalTrim()?.let { value -> where(table.code ilike value) }
            query.status?.let { value -> where(table.status eq value) }
            query.createTimeStart?.let { value -> where(table.createTime ge value) }
            query.createTimeEnd?.let { value -> where(table.createTime le value) }
            orderBy(table.sort.asc(), table.id.asc())
            select(table.fetch(responseFetcher))
        }
        if (query.pageSize == -1) {
            val rows = statement.execute()
            return@withContext PageResult(rows, rows.size.toLong())
        }
        val page = statement.fetchPage(query.pageNo - 1, query.pageSize)
        PageResult(page.rows, page.totalRowCount)
    }

    private fun validateMutable(id: Long) {
        val role = findGuardRequired(id)
        if (role.code == SUPER_ADMIN_ROLE) {
            throw BusinessException(ROLE_SUPER_ADMIN_CANNOT_UPDATE, "超级管理员角色不允许修改")
        }
    }

    private fun validateDeletable(roles: List<SystemRole>) {
        if (roles.any { role -> role.code == SUPER_ADMIN_ROLE }) {
            throw BusinessException(ROLE_SUPER_ADMIN_CANNOT_DELETE, "超级管理员角色不允许删除")
        }
        if (roles.any { role -> role.menus.isNotEmpty() }) {
            throw BusinessException(ROLE_HAS_MENU, "角色已关联菜单权限，无法删除，请先取消角色菜单授权")
        }
        val roleIds = roles.map(SystemRole::id)
        if (roleIds.isNotEmpty() && countAssignedUsers(roleIds) > 0) {
            throw BusinessException(ROLE_HAS_USER, "角色已分配给用户，无法删除，请先取消用户的角色授权")
        }
    }

    private fun countAssignedUsers(roleIds: List<Long>): Long =
        sqlClient.createQuery(SystemUser::class) {
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            where(table.roles { id valueIn roleIds })
            select(count(table))
        }.execute().firstOrNull() ?: 0

    private fun findGuardRequired(id: Long): SystemRole =
        sqlClient.createQuery(SystemRole::class) {
            where(table.id eq id)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.fetch(ROLE_GUARD_FETCHER))
        }.execute().firstOrNull() ?: throw BusinessException(ROLE_NOT_EXISTS, "角色不存在")

    private fun findGuardRoles(ids: List<Long>): List<SystemRole> =
        sqlClient.createQuery(SystemRole::class) {
            where(table.id valueIn ids)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.fetch(ROLE_GUARD_FETCHER))
        }.execute()

    private fun findResponseRequired(id: Long): SystemRole =
        sqlClient.createQuery(SystemRole::class) {
            where(table.id eq id)
            context.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.fetch(responseFetcher))
        }.execute().firstOrNull() ?: throw BusinessException(ROLE_NOT_EXISTS, "角色不存在")

    private fun SystemRole.validateAndNormalize(scopeTenantId: Long?): SystemRole {
        val code = loadedString("code")?.trim()?.takeIf(String::isNotEmpty)
            ?: throw ValidationException("角色标识不能为空")
        val name = loadedString("name")?.trim()?.takeIf(String::isNotEmpty)
            ?: throw ValidationException("名称不能为空")
        if (ImmutableObjects.isLoaded(this, "status") && status !in VALID_STATUSES) {
            throw ValidationException("状态只能是 0 或 1")
        }
        return SystemRole(this) {
            this.code = code
            this.name = name
            scopeTenantId?.let { tenantId -> this.tenantId = tenantId }
        }
    }
}

private fun SystemRole.loadedId(): Long? =
    if (ImmutableObjects.isLoaded(this, "id")) id else null

private fun SystemRole.loadedString(propertyName: String): String? =
    if (ImmutableObjects.isLoaded(this, propertyName)) {
        ImmutableObjects.get(this, propertyName) as? String
    } else {
        null
    }

private val VALID_STATUSES = setOf(0, 1)
private val ROLE_GUARD_FETCHER = newFetcher(SystemRole::class).by {
    code()
    menus()
}
