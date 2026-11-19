package site.addzero.biz.iot.device
import site.addzero.iot.driver.*


import org.babyfish.jimmer.ImmutableObjects
import site.addzero.biz.iot.device.generated.entity.IotDevice

/**
 * 供电拓扑设备分类类型（项目定制）。
 *
 * 这五类是天津供电项目的现场字典，不是通用 IoT 领域概念。通用能力应读取系统字典；
 * 本枚举仅为存量拓扑数据保留，不要再据此扩展新的领域规则。
 */
enum class PowerTopologyCategoryType(
    val code: String,
    val desc: String,
) {
    SUBSTATION("substation", "变电站"),
    LOW_VOLTAGE("low_voltage", "低压受总"),
    SWITCH("switch", "刀闸"),
    CABLE("cable", "电缆"),
    CABINET("cabinet", "变电柜"),
    ;

    companion object {
        fun fromCode(code: String?): PowerTopologyCategoryType? = entries.firstOrNull { type -> type.code == code }
    }
}

internal val POWER_TOPOLOGY_CATEGORY_CODES =
    PowerTopologyCategoryType.entries.mapTo(linkedSetOf()) { type -> type.code }

internal val POWER_RULE_TARGET_CATEGORY_TYPES = setOf(
    PowerTopologyCategoryType.SWITCH,
    PowerTopologyCategoryType.CABLE,
    PowerTopologyCategoryType.CABINET,
)

internal fun IotDevice.powerTopologyCategoryTypeOrNull(): PowerTopologyCategoryType? {
    if (!ImmutableObjects.isLoaded(this, "nodeType")) {
        return null
    }
    return PowerTopologyCategoryType.fromCode(nodeType)
}
