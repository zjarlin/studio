package site.addzero.biz.system.user

import site.addzero.biz.system.user.generated.constants.UserConstants.PROTECTED_ADMIN_USERNAME
import site.addzero.biz.system.user.generated.entity.*
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.valueIn
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.crud.entity.service.CrudMutationSpi

/** 部门删除时处理关联用户。 */
@Single
class SystemDeptCrudMutationImpl(
    private val sqlClient: KSqlClient,
    private val callContextProvider: CallContextProvider,
) : CrudMutationSpi<SystemDept> {
    override val entityClass = SystemDept::class

    override fun beforeDelete(ids: List<Long>) {
        if (ids.isEmpty()) {
            return
        }
        val users = sqlClient.createQuery(SystemUser::class) {
            where(table.depts { id valueIn ids })
            callContextProvider.current.visitTenantId?.let { tenantId -> where(table.tenantId eq tenantId) }
            select(table.fetch(DEPARTMENT_USER_DELETE_FETCHER))
        }.execute()
        val userIds = departmentCascadeDeletableUserIds(users)
        if (userIds.isEmpty()) {
            return
        }
        sqlClient.deleteByIds(SystemUser::class, userIds)
    }
}

internal fun departmentCascadeDeletableUserIds(users: Iterable<SystemUser>): List<Long> = users
    .filterNot { user -> user.username == PROTECTED_ADMIN_USERNAME }
    .map(SystemUser::id)
    .distinct()

private val DEPARTMENT_USER_DELETE_FETCHER: Fetcher<SystemUser> = newFetcher(SystemUser::class).by {
    username()
}
