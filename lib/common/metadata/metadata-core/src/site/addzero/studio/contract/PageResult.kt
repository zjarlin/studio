package site.addzero.studio.contract

import kotlinx.serialization.Serializable

@Serializable
data class PageResult<T>(
    val rows: List<T> = emptyList(),
    val totalRowCount: Long = 0,
    val totalPageCount: Long = 0,
)
