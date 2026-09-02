package site.addzero.biz.system.oauth2.generated.service

import site.addzero.biz.system.oauth2.*

import site.addzero.util.str.optionalTrim
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.MAX_EMAIL_LENGTH
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.MOBILE_LENGTH
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.USER_EMAIL_EXISTS
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.USER_MOBILE_EXISTS
import site.addzero.biz.system.oauth2.generated.constants.OAuth2Constants.USER_NOT_EXISTS

import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.oauth2.generated.dto.OAuth2UserUpdateCommand
import site.addzero.biz.system.oauth2.generated.service.OAuth2UserService
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.ast.expression.ne
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import site.addzero.biz.system.user.generated.entity.SystemUser
import site.addzero.biz.system.user.generated.entity.`by`
import site.addzero.biz.system.user.generated.entity.email as systemUserEmail
import site.addzero.biz.system.user.generated.entity.id as systemUserId
import site.addzero.biz.system.user.generated.entity.mobile as systemUserMobile
import site.addzero.biz.system.user.generated.entity.tenantId as systemUserTenantId
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.Transaction

/** 基于 Jimmer 的 OAuth2 授权用户资料服务。 */
@Single
class OAuth2UserServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
) : OAuth2UserService {
    override suspend fun findUser(userId: Long, tenantId: Long?): SystemUser = withContext(Dispatchers.IO) {
        sqlClient.createQuery(SystemUser::class) {
            where(table.systemUserId eq userId)
            tenantId?.let { value -> where(table.systemUserTenantId eq value) }
            select(table.fetch(OAUTH2_USER_FETCHER))
        }.execute().firstOrNull() ?: throw BusinessException(USER_NOT_EXISTS, "用户不存在")
    }

    override suspend fun updateUser(
        userId: Long,
        tenantId: Long?,
        request: OAuth2UserUpdateCommand,
    ): Boolean = transaction {
        val exists = sqlClient.createQuery(SystemUser::class) {
            where(table.systemUserId eq userId)
            tenantId?.let { value -> where(table.systemUserTenantId eq value) }
            select(table.systemUserId)
        }.execute().firstOrNull() != null
        if (!exists) {
            throw BusinessException(USER_NOT_EXISTS, "用户不存在")
        }
        val nickname = request.nickname.optionalTrim()
        val email = request.email.optionalTrim()
        val mobile = request.mobile.optionalTrim()
        nickname.validateMaxLength(30, "用户昵称长度不能超过 30 个字符")
        email.validateEmail()
        mobile?.let { value ->
            if (value.length != MOBILE_LENGTH) {
                throw ValidationException("手机号长度必须 11 位")
            }
        }
        validateEmailUnique(userId, email, tenantId)
        validateMobileUnique(userId, mobile, tenantId)
        sqlClient.save(
            SystemUser {
                id = userId
                this.nickname = nickname
                this.email = email
                this.mobile = mobile
                sex = request.sex.optionalTrim()
            },
        ) {
            setMode(SaveMode.UPDATE_ONLY)
        }
        true
    }

    private fun validateEmailUnique(userId: Long, email: String?, tenantId: Long?) {
        if (email == null) {
            return
        }
        val existingId = sqlClient.createQuery(SystemUser::class) {
            where(table.systemUserEmail eq email)
            where(table.systemUserId ne userId)
            tenantId?.let { value -> where(table.systemUserTenantId eq value) }
            select(table.systemUserId)
        }.execute().firstOrNull()
        if (existingId != null) {
            throw BusinessException(USER_EMAIL_EXISTS, "邮箱已经存在")
        }
    }

    private fun validateMobileUnique(userId: Long, mobile: String?, tenantId: Long?) {
        if (mobile == null) {
            return
        }
        val existingId = sqlClient.createQuery(SystemUser::class) {
            where(table.systemUserMobile eq mobile)
            where(table.systemUserId ne userId)
            tenantId?.let { value -> where(table.systemUserTenantId eq value) }
            select(table.systemUserId)
        }.execute().firstOrNull()
        if (existingId != null) {
            throw BusinessException(USER_MOBILE_EXISTS, "手机号已经存在")
        }
    }
}


private fun String?.validateMaxLength(maxLength: Int, message: String) {
    if (this != null && length > maxLength) {
        throw ValidationException(message)
    }
}

private fun String?.validateEmail() {
    if (this == null) {
        return
    }
    if (length > MAX_EMAIL_LENGTH) {
        throw ValidationException("邮箱长度不能超过 50 个字符")
    }
    if (!EMAIL_PATTERN.matches(this)) {
        throw ValidationException("邮箱格式不正确")
    }
}

private val EMAIL_PATTERN = Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")
private val OAUTH2_USER_FETCHER: Fetcher<SystemUser> = newFetcher(SystemUser::class).by {
    allScalarFields()
    password(false)
    depts { allScalarFields() }
    posts { allScalarFields() }
}
