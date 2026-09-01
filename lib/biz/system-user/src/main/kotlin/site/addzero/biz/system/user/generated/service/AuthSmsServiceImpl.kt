package site.addzero.biz.system.user.generated.service

import site.addzero.biz.system.user.*

import site.addzero.biz.system.user.generated.constants.UserConstants.ADMIN_USER_TYPE
import site.addzero.biz.system.user.generated.constants.UserConstants.AUTH_LOGIN_USER_DISABLED
import site.addzero.biz.system.user.generated.constants.UserConstants.AUTH_MOBILE_NOT_EXISTS
import site.addzero.biz.system.user.generated.constants.UserConstants.ENABLED_STATUS
import site.addzero.biz.system.user.generated.constants.UserConstants.MAX_PASSWORD_LENGTH
import site.addzero.biz.system.user.generated.constants.UserConstants.MIN_PASSWORD_LENGTH
import site.addzero.biz.system.user.generated.constants.UserConstants.SUPER_ADMIN_ROLE
import site.addzero.biz.system.user.generated.constants.UserConstants.USER_MOBILE_NOT_EXISTS
import site.addzero.biz.system.user.generated.constants.UserConstants.WILDCARD_PERMISSION
import site.addzero.biz.system.user.generated.entity.*
import site.addzero.biz.system.user.generated.service.AuthSmsService
import site.addzero.biz.system.user.generated.service.PasswordHasher
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.eq
import org.babyfish.jimmer.sql.kt.fetcher.newFetcher
import org.koin.core.annotation.Single
import org.koin.core.annotation.Named
import site.addzero.biz.system.sms.SmsCodeScene
import site.addzero.biz.system.sms.SmsCodeStore
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.Transaction
import site.addzero.starter.security.SmsAuthenticationProvider

/** 短信登录后的用户身份。 */
typealias SmsLoginIdentity = site.addzero.starter.security.SmsLoginIdentity

/** 基于 Jimmer 和短信验证码存储的管理端短信认证服务。 */
@Named("systemUserSmsAuthenticationProvider")
@Single
class AuthSmsServiceImpl(
    private val sqlClient: KSqlClient,
    private val transaction: Transaction,
    private val smsCodeStore: SmsCodeStore,
    private val passwordHasher: PasswordHasher,
) : AuthSmsService, SmsAuthenticationProvider {
    override suspend fun login(
        mobile: String?,
        code: String?,
        usedIp: String,
    ): SmsLoginIdentity = transaction {
        val normalizedMobile = mobile.requiredMobile()
        val normalizedCode = code.required("验证码不能为空")
        smsCodeStore.consume(normalizedMobile, normalizedCode, SmsCodeScene.ADMIN_LOGIN, usedIp)
        val user = findByMobile(normalizedMobile)
            ?: throw BusinessException(USER_MOBILE_NOT_EXISTS, "该手机号尚未注册")
        if (user.status != ENABLED_STATUS) {
            throw BusinessException(AUTH_LOGIN_USER_DISABLED, "登录失败，账号被禁用")
        }
        user.toSmsLoginIdentity()
    }

    override suspend fun sendCode(
        mobile: String?,
        scene: Int?,
        createIp: String,
    ): Boolean = transaction {
        val normalizedMobile = mobile.requiredMobile()
        val smsScene = SmsCodeScene.fromValue(scene)
            ?.takeIf { value -> value in ADMIN_SMS_SCENES }
            ?: throw ValidationException("不支持的短信发送场景")
        if (smsScene != SmsCodeScene.ADMIN_REGISTER && findByMobile(normalizedMobile) == null) {
            throw BusinessException(AUTH_MOBILE_NOT_EXISTS, "手机号不存在")
        }
        smsCodeStore.send(normalizedMobile, smsScene, createIp)
        true
    }

    override suspend fun resetPassword(
        mobile: String?,
        code: String?,
        password: String?,
        usedIp: String,
    ): Boolean = transaction {
        val normalizedMobile = mobile.requiredMobile()
        val user = findByMobile(normalizedMobile)
            ?: throw BusinessException(USER_MOBILE_NOT_EXISTS, "该手机号尚未注册")
        val normalizedCode = code.required("验证码不能为空")
        val normalizedPassword = password.requiredPassword()
        smsCodeStore.consume(
            normalizedMobile,
            normalizedCode,
            SmsCodeScene.ADMIN_RESET_PASSWORD,
            usedIp,
        )
        sqlClient.save(
            SystemUser {
                id = user.id
                this.password = passwordHasher.hash(normalizedPassword)
            },
        ) {
            setMode(SaveMode.UPDATE_ONLY)
        }
        true
    }

    private fun findByMobile(mobile: String): SystemUser? = sqlClient.createQuery(SystemUser::class) {
        where(table.mobile eq mobile)
        select(table.fetch(SMS_AUTH_USER_FETCHER))
    }.execute().firstOrNull()

    private fun SystemUser.toSmsLoginIdentity(): SmsLoginIdentity {
        val roleCodes = roles.mapTo(linkedSetOf()) { role -> role.code }
        val permissionCodes = if (SUPER_ADMIN_ROLE in roleCodes) {
            setOf(WILDCARD_PERMISSION)
        } else {
            roles.asSequence()
                .flatMap { role -> role.menus.asSequence() }
                .filter { menu -> menu.status == ENABLED_STATUS }
                .flatMap { menu -> menu.permission.normalizedPermissions() }
                .toSet()
        }
        return SmsLoginIdentity(
            userId = id,
            userType = ADMIN_USER_TYPE,
            tenantId = tenantId,
            permissions = permissionCodes,
            roles = roleCodes,
        )
    }
}

private fun String?.requiredMobile(): String {
    val mobile = required("手机号不能为空")
    if (!MOBILE_PATTERN.matches(mobile)) {
        throw ValidationException("手机号格式不正确")
    }
    return mobile
}

private fun String?.required(message: String): String =
    this?.trim()?.takeIf(String::isNotEmpty) ?: throw ValidationException(message)

private fun String?.requiredPassword(): String {
    val password = required("密码不能为空")
    if (password.length !in MIN_PASSWORD_LENGTH..MAX_PASSWORD_LENGTH) {
        throw ValidationException("密码长度为 4-16 位")
    }
    return password
}

private fun String?.normalizedPermissions(): Sequence<String> =
    orEmpty()
        .lineSequence()
        .map(String::trim)
        .filter(String::isNotEmpty)

private val ADMIN_SMS_SCENES = setOf(
    SmsCodeScene.ADMIN_LOGIN,
    SmsCodeScene.ADMIN_REGISTER,
    SmsCodeScene.ADMIN_RESET_PASSWORD,
)
private val MOBILE_PATTERN = Regex(
    "^(?:(?:\\+|00)86)?1(?:(?:3[\\d])|(?:4[0,1,4-9])|(?:5[0-3,5-9])|" +
        "(?:6[2,5-7])|(?:7[0-8])|(?:8[\\d])|(?:9[0-3,5-9]))\\d{8}$",
)
private val SMS_AUTH_USER_FETCHER: Fetcher<SystemUser> = newFetcher(SystemUser::class).by {
    allScalarFields()
    roles {
        code()
        menus {
            permission()
            status()
        }
    }
}
