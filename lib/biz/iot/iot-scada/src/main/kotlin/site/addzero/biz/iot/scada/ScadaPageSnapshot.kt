package site.addzero.biz.iot.scada

import site.addzero.platform.core.NotFoundException

/**
 * 页面只携带入口图纸和其引用的图库定义、变量量程；内置图元随库种入，同样按引用进入发布包。
 * 组合图元的固定 definitions 和 symbolSnapshot 已内联，不重新解析成最新图库版本。
 * 设备、接口、后端脚本和流程仍通过既有实时服务执行，不复制进浏览器发布包。
 *
 * 早期版本的内置图元写在前端代码里，已发布的页面快照因此不含它们；
 * `ScadaPageStore` 读取时按图纸引用补齐（见 `enrichRelease`），不改写已存 payload。
 */
internal fun pageAssets(state: ScadaAssetState, screenCode: String): List<ScadaAsset> {
    val screen = state.assets.find { it.kind == "SCREEN" && it.code == screenCode }
        ?: throw NotFoundException("图纸不存在或不属于当前租户")
    if (screen.content["scadaDrawing"] !is Map<*, *>) {
        throw NotFoundException("图纸没有可运行的二维内容")
    }
    validateDrawingReferences(screen.content, state.assets)
    val symbols = drawingSymbols(screen.content).toSet()
    val variables = drawingVariables(screen.content).toSet()
    return listOf(screen) + state.assets.filter {
        (it.kind == "SYMBOL" && it.code in symbols) || (it.kind == "VARIABLE" && it.id in variables)
    }
}
