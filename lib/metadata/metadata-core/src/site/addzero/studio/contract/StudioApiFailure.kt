package site.addzero.studio.contract

data class StudioApiFailure(
    val httpStatus: Int?,
    val businessCode: Int?,
    override val message: String,
) : RuntimeException(message)
