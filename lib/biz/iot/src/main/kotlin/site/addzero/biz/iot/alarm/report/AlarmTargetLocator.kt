package site.addzero.biz.iot.alarm.report

import org.koin.core.annotation.Single
import site.addzero.biz.iot.scada.ScadaAsset
import site.addzero.biz.iot.scada.ScadaAssetStore

/**
 * 报警记录 → 画面图元定位：把 SCADA 位号报警落到的位号，反查引用它的画面与图元。
 *
 * 只读：读项目资产、返回可点击的定位信息，不修改任何资产。
 * 一个位号可能被多个画面多个图元引用，全部返回并按画面、图元标识排序，保证结果稳定。
 */
@Single
class AlarmTargetLocator(private val store: ScadaAssetStore) {

    fun locate(projectId: String, variableCode: String): List<AlarmTarget> {
        if (variableCode.isBlank()) {
            return emptyList()
        }
        val assets = store.state(projectId).assets
        val variable = assets.firstOrNull { it.kind == "VARIABLE" && it.code == variableCode } ?: return emptyList()
        return locateTargets(assets, variable.id)
    }
}

/** 一条定位：画面标识与图元标识，界面据此打开对应画面并高亮图元。 */
data class AlarmTarget(val viewId: String, val viewName: String, val nodeId: String, val nodeLabel: String)

/**
 * 纯函数：在给定资产集合里找出所有引用该位号身份的画面图元。
 * 画面节点直接存变量身份，因此这里是精确匹配，不做名称猜测。
 */
internal fun locateTargets(assets: List<ScadaAsset>, variableId: String): List<AlarmTarget> =
    assets.filter { it.kind == "SCREEN" }.flatMap { asset ->
        val drawing = asset.content["scadaDrawing"] as? Map<*, *> ?: return@flatMap emptyList()
        val nodes = drawing["nodes"] as? List<*> ?: return@flatMap emptyList()
        nodes.mapNotNull { node ->
            val item = node as? Map<*, *> ?: return@mapNotNull null
            val binding = item["binding"] as? Map<*, *> ?: return@mapNotNull null
            if (binding["variableId"] != variableId) {
                return@mapNotNull null
            }
            val nodeId = item["id"] as? String ?: return@mapNotNull null
            AlarmTarget(asset.code, asset.name, nodeId, (item["label"] as? String).orEmpty())
        }
    }.sortedWith(compareBy({ it.viewId }, { it.nodeId }))
