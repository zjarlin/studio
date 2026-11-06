package site.addzero.starter.security

import java.time.LocalDateTime

class AuthLoginCommand {
    var username: String? = null
    var password: String? = null
    var captchaVerification: String? = null
}

/** 用户注册请求。 */
class AuthRegisterCommand {
    /** 用户账号。 */
    var username: String? = null
    /** 用户昵称。 */
    var nickname: String? = null
    /** 密码。 */
    var password: String? = null
    /** 手机号。 */
    var mobile: String? = null
    /** 行为验证码。 */
    var captchaVerification: String? = null
}

/** 短信登录请求。 */
class AuthSmsLoginCommand {
    /** 手机号。 */
    var mobile: String? = null
    /** 验证码。 */
    var code: String? = null
}

/** 短信验证码发送请求。 */
class AuthSmsSendCommand {
    /** 手机号。 */
    var mobile: String? = null
    /** 发送场景。 */
    var scene: Int? = null
    /** 行为验证码。 */
    var captchaVerification: String? = null
}

/** 短信验证码重置密码请求。 */
class AuthResetPasswordCommand {
    /** 新密码。 */
    var password: String? = null
    /** 手机号。 */
    var mobile: String? = null
    /** 验证码。 */
    var code: String? = null
}

class AuthLoginResp {
    var userId: Long? = null
    var accessToken: String? = null
    var refreshToken: String? = null
    var expiresTime: LocalDateTime? = null
}

data class AuthUserInfo(
    val id: Long,
    val username: String,
    val nickname: String,
    val tenantId: Long?,
    val depts: List<String> = emptyList(),
    val deptIds: List<String> = emptyList(),
    val email: String? = null,
    val avatar: String = "",
)

class AuthPermissionInfoResp {
    var user: AuthUserInfo? = null
    var roles: Set<String> = emptySet()
    var permissions: Set<String> = emptySet()
    var menus: List<AuthMenu> = emptyList()
}

data class AuthMenu(
    val id: String,
    val name: String,
    val path: String,
    val component: String? = null,
    val componentName: String? = null,
    val icon: String = "",
    val visible: Boolean = true,
    val keepAlive: Boolean = true,
    val alwaysShow: Boolean = false,
    val parentId: String = "0",
    /** 1=目录 2=页面 3=按钮；客户端据此区分可挂载页面与纯分组，缺失会被当成「有 component 即页面」。 */
    val type: Int = 2,
    val status: Int = 1,
    val sort: Int = 0,
    val children: List<AuthMenu> = emptyList(),
)
