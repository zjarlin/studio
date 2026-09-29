package site.addzero.frontend.compiler

/** 行号只用于当前排序下的展示，分页列表按当前分页参数连续计数。 */
internal fun renderRowNumberColumn(pageParameters: String? = null): String {
    val offset = pageParameters?.let { "($it.pageNo - 1) * $it.pageSize + " }.orEmpty()
    return """
        |<el-table-column align="center" label="行号" width="90">
        |  <template #default="scope">#{{ ${offset}scope.${'$'}index + 1 }}</template>
        |</el-table-column>
    """.trimMargin()
}
