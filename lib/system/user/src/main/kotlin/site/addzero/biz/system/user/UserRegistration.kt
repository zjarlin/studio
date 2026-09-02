package site.addzero.biz.system.user

import site.addzero.biz.system.user.generated.constants.UserConstants.MAX_NICKNAME_LENGTH
import site.addzero.biz.system.user.generated.constants.UserConstants.MAX_PASSWORD_LENGTH
import site.addzero.biz.system.user.generated.constants.UserConstants.MIN_PASSWORD_LENGTH
import site.addzero.biz.system.user.generated.dto.NormalizedUserRegistration
import site.addzero.platform.core.ValidationException
import site.addzero.starter.security.RegisteredIdentity
import site.addzero.starter.security.RegistrationCommand

/** 用户注册命令。 */
typealias UserRegistrationCommand = RegistrationCommand

/** 注册成功后的用户身份。 */
typealias RegisteredUser = RegisteredIdentity

internal fun UserRegistrationCommand.normalized(): NormalizedUserRegistration {
    val normalizedUsername = username.required("用户账号不能为空")
    if (!USERNAME_PATTERN.matches(normalizedUsername)) {
        throw ValidationException("用户账号由 4-30 位数字、字母组成")
    }
    val normalizedNickname = nickname.required("用户昵称不能为空")
    if (normalizedNickname.length > MAX_NICKNAME_LENGTH) {
        throw ValidationException("用户昵称长度不能超过 30 个字符")
    }
    val normalizedPassword = password.required("密码不能为空")
    if (normalizedPassword.length !in MIN_PASSWORD_LENGTH..MAX_PASSWORD_LENGTH) {
        throw ValidationException("密码长度为 4-16 位")
    }
    val normalizedMobile = mobile?.trim()?.takeIf(String::isNotEmpty)
    if (normalizedMobile != null && !MOBILE_PATTERN.matches(normalizedMobile)) {
        throw ValidationException("手机号格式不正确")
    }
    return NormalizedUserRegistration(
        username = normalizedUsername,
        nickname = normalizedNickname,
        password = normalizedPassword,
        mobile = normalizedMobile,
    )
}

private fun String?.required(message: String): String =
    this?.trim()?.takeIf(String::isNotEmpty) ?: throw ValidationException(message)

private val USERNAME_PATTERN = Regex("^[a-zA-Z0-9]{4,30}$")
private val MOBILE_PATTERN = Regex(
    "^(?:(?:\\+|00)86)?1(?:(?:3[\\d])|(?:4[0,1,4-9])|(?:5[0-3,5-9])|" +
        "(?:6[2,5-7])|(?:7[0-8])|(?:8[\\d])|(?:9[0-3,5-9]))\\d{8}$",
)
