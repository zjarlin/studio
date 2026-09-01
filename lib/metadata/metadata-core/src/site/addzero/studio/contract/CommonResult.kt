package site.addzero.studio.contract

import kotlinx.serialization.Serializable

@Serializable
data class CommonResult<T>(
    val code: Int,
    val msg: String,
    val data: T? = null,
)
