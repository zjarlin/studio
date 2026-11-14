package site.addzero.biz.iot.scada

/** 页面发布只接受已保存图纸，租户修订和发布修订分别防止覆盖编辑与发布。 */
data class ScadaPagePublish(
    val code: String,
    val name: String,
    val screenCode: String,
    val expectedStateRevision: String,
    val expectedRevision: String,
)

data class ScadaPageRollback(val revision: String, val expectedRevision: String)

data class ScadaPageRelease(
    val code: String,
    val name: String,
    val revision: String,
    val screenCode: String,
    val stateRevision: String,
    val publishedAt: Long,
    val assets: List<ScadaAsset>,
)

data class ScadaPageSummary(
    val code: String,
    val name: String,
    val revision: String,
    val screenCode: String,
    val publishedAt: Long,
)
