package site.addzero.platform.core

open class PlatformException(
    val code: Int,
    override val message: String,
    cause: Throwable? = null,
) : RuntimeException(message, cause)

class AuthenticationException(message: String = "未登录") : PlatformException(401, message)

class AuthorizationException(message: String = "没有该操作权限") : PlatformException(403, message)

class NotFoundException(message: String = "请求资源不存在") : PlatformException(404, message)

class ValidationException(message: String) : PlatformException(400, message)

class BusinessException(code: Int, message: String) : PlatformException(code, message)
