package site.addzero.biz.iot.device

/**
 * 供电拓扑上下级校验配置：节点类型 -> 允许的上级类型集合。
 * 网状拓扑允许成环，这里只约束"某类节点的上级可以是哪些类型"，不做环检测。
 */
data class TopologyHierarchyConfig(
    val parentNodeTypes: Map<String, List<String>>,
) {
    fun allowedParentNodeTypes(nodeType: String): Set<String> = parentNodeTypes[nodeType].orEmpty().toSet()

    fun containsNodeType(nodeType: String): Boolean = parentNodeTypes.containsKey(nodeType)

    companion object {
        /** 默认规则：低压受总挂变电站；刀闸/电缆/配电柜同级互连；终端设备挂在这三类下。 */
        val DEFAULT = TopologyHierarchyConfig(
            linkedMapOf(
                PowerTopologyCategoryType.SUBSTATION.code to emptyList(),
                PowerTopologyCategoryType.LOW_VOLTAGE.code to listOf(PowerTopologyCategoryType.SUBSTATION.code),
                PowerTopologyCategoryType.SWITCH.code to listOf(
                    PowerTopologyCategoryType.LOW_VOLTAGE.code,
                    PowerTopologyCategoryType.SWITCH.code,
                    PowerTopologyCategoryType.CABLE.code,
                    PowerTopologyCategoryType.CABINET.code,
                ),
                PowerTopologyCategoryType.CABLE.code to listOf(
                    PowerTopologyCategoryType.LOW_VOLTAGE.code,
                    PowerTopologyCategoryType.SWITCH.code,
                    PowerTopologyCategoryType.CABLE.code,
                    PowerTopologyCategoryType.CABINET.code,
                ),
                PowerTopologyCategoryType.CABINET.code to listOf(
                    PowerTopologyCategoryType.LOW_VOLTAGE.code,
                    PowerTopologyCategoryType.SWITCH.code,
                    PowerTopologyCategoryType.CABLE.code,
                    PowerTopologyCategoryType.CABINET.code,
                ),
            ),
        )
    }
}

/** 供电拓扑上下级校验配置读写端口。宿主负责持久化，默认使用内置规则。 */
interface TopologyHierarchyConfigPort {
    fun load(): TopologyHierarchyConfig = TopologyHierarchyConfig.DEFAULT
}

/** 校验某类节点的上级类型是否被允许；未知类型按默认规则处理。 */
internal fun TopologyHierarchyConfig.allowsParent(nodeType: String?, parentNodeType: String?): Boolean {
    val child = nodeType ?: return true
    val parent = parentNodeType ?: return false
    return allowedParentNodeTypes(child).contains(parent)
}
