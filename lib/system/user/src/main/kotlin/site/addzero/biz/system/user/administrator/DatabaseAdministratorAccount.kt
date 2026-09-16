package site.addzero.biz.system.user.administrator

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.ne
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.user.generated.constants.UserConstants.ENABLED_STATUS
import site.addzero.biz.system.user.generated.constants.UserConstants.SUPER_ADMIN_ROLE
import site.addzero.biz.system.user.generated.service.PasswordHasher
import site.addzero.platform.persistence.Transaction
import site.addzero.security.administration.AdministratorAccount
import site.addzero.security.administration.AdministratorAccountChange
import site.addzero.security.administration.AdministratorAccountManager
import site.addzero.starter.security.SecurityConfigSpi

@Named("databaseAdministratorAccount")
@Single
class DatabaseAdministratorAccount(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val passwordHasher: PasswordHasher,
    private val config: SecurityConfigSpi,
) : AdministratorAccountManager {
    override val providerId: String = "database"

    override suspend fun read(): AdministratorAccount = withContext(Dispatchers.IO) { account().view() }

    override suspend fun update(change: AdministratorAccountChange): AdministratorAccount = transaction {
        val current = account()
        val duplicate = sqlClient.createQuery(SystemUser::class) {
            where(table.username eq change.username, table.id ne current.id)
            select(table.id)
        }.execute().isNotEmpty()
        require(!duplicate) { "管理员用户名已被其他用户使用" }
        val updated = SystemUser {
            id = current.id
            username = change.username
            change.password?.let { password = passwordHasher.hash(it) }
        }
        sqlClient.save(updated) { setMode(SaveMode.UPDATE_ONLY) }
        account().view()
    }

    private fun account(): SystemUser {
        val user = sqlClient.createQuery(SystemUser::class) {
            where(table.id eq config.adminUserId)
            select(table.fetch(ACCOUNT_FETCHER))
        }.execute().singleOrNull()
        require(user != null && user.status == ENABLED_STATUS && user.roles.any { it.code == SUPER_ADMIN_ROLE }) {
            "配置的管理员必须是启用的超级管理员账号"
        }
        require(config.adminTenantId == null || user.tenantId == config.adminTenantId) { "管理员账号不属于配置的租户" }
        return user
    }

    private fun SystemUser.view(): AdministratorAccount = AdministratorAccount(
        username = username,
        passwordConfigured = !password.isNullOrBlank(),
        providerId = providerId,
    )
}

private val ACCOUNT_FETCHER = newFetcher(SystemUser::class).by {
    username()
    password()
    status()
    tenantId()
    roles { code() }
}
