package site.addzero.biz.system.user.generated.service

import site.addzero.biz.system.user.*

import site.addzero.biz.system.user.generated.constants.UserConstants.ROLE_NOT_EXISTS
import site.addzero.biz.system.user.generated.constants.UserConstants.USER_NOT_EXISTS
import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.user.generated.dto.RoleDataScopeAssignCommand
import site.addzero.biz.system.user.generated.dto.RoleMenuAssignCommand
import site.addzero.biz.system.user.generated.dto.UserRoleAssignCommand
import site.addzero.biz.system.user.generated.service.PermissionService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.ast.mutation.AssociatedSaveMode
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.Transaction

@Single
class PermissionServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val callContextProvider: CallContextProvider,
) : PermissionService {
    override suspend fun findRoleMenuIds(roleId: Long): Set<Long> =
        withContext(Dispatchers.IO) {
            findRoleRequired(roleId).menus.mapTo(hashSetOf(), SystemMenu::id)
        }

    override suspend fun assignRoleMenus(command: RoleMenuAssignCommand): Boolean =
        transaction {
            val roleId = command.roleId ?: throw BusinessException(ROLE_NOT_EXISTS, "角色不存在")
            findRoleRequired(roleId)
            val entity = SystemRole {
                id = roleId
                menus = command.menuIds.map { menuId ->
                    SystemMenu { id = menuId }
                }
            }
            sqlClient.save(entity) {
                setMode(SaveMode.UPDATE_ONLY)
                setAssociatedModeAll(AssociatedSaveMode.REPLACE)
            }
            true
        }

    override suspend fun assignRoleDataScope(command: RoleDataScopeAssignCommand): Boolean =
        transaction {
            val roleId = command.roleId ?: throw BusinessException(ROLE_NOT_EXISTS, "角色不存在")
            findRoleRequired(roleId)
            val dataScope = command.dataScope ?: throw ValidationException("数据范围不能为空")
            val entity = SystemRole {
                id = roleId
                this.dataScope = dataScope
                dataScopeDeptIds = command.dataScopeDeptIds
            }
            sqlClient.save(entity) {
                setMode(SaveMode.UPDATE_ONLY)
            }
            true
        }

    override suspend fun findUserRoleIds(userId: Long): Set<Long> =
        withContext(Dispatchers.IO) {
            findUserRequired(userId).roles.mapTo(hashSetOf(), SystemRole::id)
        }

    override suspend fun assignUserRoles(command: UserRoleAssignCommand): Boolean =
        transaction {
            val userId = command.userId ?: throw BusinessException(USER_NOT_EXISTS, "用户不存在")
            findUserRequired(userId)
            validateRolesRequired(command.roleIds)
            val entity = SystemUser {
                id = userId
                roles = command.roleIds.map { roleId ->
                    SystemRole { id = roleId }
                }
            }
            sqlClient.save(entity) {
                setMode(SaveMode.UPDATE_ONLY)
                setAssociatedModeAll(AssociatedSaveMode.REPLACE)
            }
            true
        }

    private fun findRoleRequired(id: Long): SystemRole = sqlClient.createQuery(SystemRole::class) {
        where(table.id eq id)
        callContextProvider.current.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
        select(table.fetch(ROLE_PERMISSION_FETCHER))
    }.execute().firstOrNull() ?: throw BusinessException(ROLE_NOT_EXISTS, "角色不存在")

    private fun findUserRequired(id: Long): SystemUser = sqlClient.createQuery(SystemUser::class) {
        where(table.id eq id)
        callContextProvider.current.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
        select(table.fetch(USER_PERMISSION_FETCHER))
    }.execute().firstOrNull() ?: throw BusinessException(USER_NOT_EXISTS, "用户不存在")

    private fun validateRolesRequired(roleIds: Set<Long>) {
        if (roleIds.isEmpty()) {
            return
        }
        val visibleRoleIds = sqlClient.createQuery(SystemRole::class) {
            where(table.id valueIn roleIds)
            callContextProvider.current.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.id)
        }.execute().toSet()
        if (visibleRoleIds != roleIds) {
            throw BusinessException(ROLE_NOT_EXISTS, "角色不存在")
        }
    }
}

private val ROLE_PERMISSION_FETCHER = newFetcher(SystemRole::class).by {
    menus()
}
private val USER_PERMISSION_FETCHER = newFetcher(SystemUser::class).by {
    roles()
}
