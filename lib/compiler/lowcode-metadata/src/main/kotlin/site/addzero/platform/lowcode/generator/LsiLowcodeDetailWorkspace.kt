package site.addzero.platform.lowcode.generator

/**
 * 复杂实体详情工作台的布局契约。
 */
data class LsiLowcodeDetailWorkspace(
    val summary: List<LsiLowcodeDetailSummaryItem> = emptyList(),
    val tabs: List<LsiLowcodeDetailTab> = emptyList(),
)

/**
 * 详情工作台顶部摘要项。
 */
data class LsiLowcodeDetailSummaryItem(
    val propertyPath: String,
    val label: String,
)

/**
 * 详情工作台下方的一个数据页签。
 */
data class LsiLowcodeDetailTab(
    val tabCode: String,
    val label: String,
    val source: LsiLowcodeDetailTabSource,
    val propertyPath: String? = null,
    val sourceModelCode: String? = null,
    val path: String? = null,
    val queryParameter: String? = null,
    val fixedQuery: Map<String, String> = emptyMap(),
    val filterProperty: String? = null,
    val filterValue: String? = null,
    val columns: List<LsiLowcodeDetailColumn> = emptyList(),
)

enum class LsiLowcodeDetailTabSource {
    RELATION,
    MODEL_PAGE,
    REST_PAGE,
}

/**
 * 详情工作台表格列。
 */
data class LsiLowcodeDetailColumn(
    val propertyPath: String,
    val label: String,
)
