package site.addzero.biz.system.user.generated.service

import site.addzero.biz.system.user.*

import site.addzero.biz.system.user.generated.constants.UserConstants.ADMIN_USER_TYPE
import site.addzero.biz.system.user.generated.constants.UserConstants.ENABLED_STATUS
import site.addzero.biz.system.user.generated.constants.UserConstants.REGISTER_ENABLED_CONFIG_KEY
import site.addzero.biz.system.user.generated.constants.UserConstants.USER_MOBILE_EXISTS
import site.addzero.biz.system.user.generated.constants.UserConstants.USER_REGISTER_DISABLED
import site.addzero.biz.system.user.generated.constants.UserConstants.USER_USERNAME_EXISTS

import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.user.generated.service.PasswordHasher
import site.addzero.biz.system.user.generated.service.UserRegistrationService
import site.addzero.biz.system.config.generated.entity.*
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.koin.core.annotation.Single
import org.koin.core.annotation.Named
import site.addzero.biz.system.config.generated.entity.SystemConfig
import site.addzero.biz.system.config.generated.entity.key
import site.addzero.biz.system.config.generated.entity.value
import site.addzero.platform.core.BusinessException
import site.addzero.platform.persistence.Transaction
import site.addzero.starter.security.RegistrationProvider

/** 基于 Jimmer 的用户注册服务。 */
@Named("systemUserRegistrationProvider")
@Single
class UserRegistrationServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val passwordHasher: PasswordHasher,
) : UserRegistrationService, RegistrationProvider {
    override suspend fun register(command: UserRegistrationCommand): RegisteredUser =
        transaction {
            requireRegistrationEnabled()
            val normalized = command.normalized()
            requireUsernameAvailable(normalized.username)
            requireMobileAvailable(normalized.mobile)
            val saved = sqlClient.save(
                SystemUser {
                    username = normalized.username
                    nickname = normalized.nickname
                    password = passwordHasher.hash(normalized.password)
                    mobile = normalized.mobile
                    status = ENABLED_STATUS
                    posts = emptyList()
                },
            ) {
                setMode(SaveMode.INSERT_ONLY)
            }.modifiedEntity
            RegisteredUser(
                userId = saved.id,
                userType = ADMIN_USER_TYPE,
                tenantId = null,
            )
        }

    private fun requireRegistrationEnabled() {
        val enabled = sqlClient.createQuery(SystemConfig::class) {
            where(table.key eq REGISTER_ENABLED_CONFIG_KEY)
            select(table.value)
        }.execute().firstOrNull()
        if (enabled != "true") {
            throw BusinessException(USER_REGISTER_DISABLED, "注册功能已关闭")
        }
    }

    private fun requireUsernameAvailable(username: String) {
        val existingId = sqlClient.createQuery(SystemUser::class) {
            where(table.username eq username)
            select(table.id)
        }.execute().firstOrNull()
        if (existingId != null) {
            throw BusinessException(USER_USERNAME_EXISTS, "用户账号已经存在")
        }
    }

    private fun requireMobileAvailable(mobile: String?) {
        if (mobile == null) {
            return
        }
        val existingId = sqlClient.createQuery(SystemUser::class) {
            where(table.mobile eq mobile)
            select(table.id)
        }.execute().firstOrNull()
        if (existingId != null) {
            throw BusinessException(USER_MOBILE_EXISTS, "手机号已经存在")
        }
    }
}
