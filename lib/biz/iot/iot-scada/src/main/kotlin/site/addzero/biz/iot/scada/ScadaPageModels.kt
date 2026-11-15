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

/** 运行态图纸跳转只返回可打开的唯一发布页摘要，不下载页面快照。 */
data class ScadaPageTarget(
    val code: String,
    val name: String,
    val revision: String,
    val screenCode: String,
)

/** 不存在和无权限使用同一状态，避免泄漏未授权发布页。 */
data class ScadaPageResolution(val status: String, val target: ScadaPageTarget? = null)
