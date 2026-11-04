package site.addzero.platform.core

import com.fasterxml.jackson.annotation.JsonIgnore
import tools.jackson.databind.annotation.JsonSerialize
import tools.jackson.databind.ser.std.ToStringSerializer

/**
 * 与现有前端协议一致的统一响应。
 */
data class CommonResult<T>(
    val code: Int,
    val msg: String,
    val data: T?,
) {
    @get:JsonIgnore
    val isSuccess: Boolean
        get() = code == SUCCESS_CODE

    companion object {
        const val SUCCESS_CODE = 0

        fun <T> success(data: T?): CommonResult<T> = CommonResult(
            code = SUCCESS_CODE,
            msg = "",
            data = data,
        )

        fun <T> error(code: Int, message: String): CommonResult<T> {
            require(code != SUCCESS_CODE) { "错误响应不能使用成功码" }
            return CommonResult(code = code, msg = message, data = null)
        }
    }
}

/**
 * 与现有前端协议一致的分页响应。
 */
data class PageResult<T>(
    val list: List<T>,
    @get:JsonSerialize(using = ToStringSerializer::class)
    val total: Long,
)
