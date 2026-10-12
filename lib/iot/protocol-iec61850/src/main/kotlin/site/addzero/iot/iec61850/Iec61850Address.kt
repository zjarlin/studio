package site.addzero.iot.iec61850

import java.util.Locale

/** 点位取值类型：MMS 数据的基本类型。 */
internal enum class Iec61850ValueType {
    BOOLEAN, INT32, UINT32, FLOAT32, FLOAT64, VISIBLE_STRING;

    companion object {
        fun parse(text: String): Iec61850ValueType =
            entries.firstOrNull { it.name == text.uppercase(Locale.ROOT) }
                ?: throw IllegalArgumentException("类型须为 BOOLEAN/INT32/UINT32/FLOAT32/FLOAT64/VISIBLE_STRING")
    }
}

/**
 * 点位地址：`<逻辑设备>/<逻辑节点>.<数据对象>.<数据属性>:<类型>`，例如
 * `IED1/MMXU1.Vol.phsA:FLOAT32`。
 *
 * MMS 的变量名由 domain（逻辑设备）与 item（`LN$FC$DO$DA`）两部分组成；
 * 这里把点位的 `LD/LN.DO.DA` 形式翻译成 MMS item，功能约束固定为 ST
 * （状态信息），因为本适配只读取测量与状态量，不涉及控制。
 */
internal data class Iec61850Address(
    val domain: String,
    val logicalNode: String,
    val dataObject: String,
    val dataAttribute: String,
    val type: Iec61850ValueType,
) {
    /** MMS item 名：`LN$ST$DO$DA`。 */
    val itemName: String get() = "$logicalNode\$ST\$$dataObject\$$dataAttribute"

    /** 面向日志与错误的可读路径。 */
    val path: String get() = "$domain/$logicalNode.$dataObject.$dataAttribute"

    companion object {
        private val pattern = Regex("^([A-Za-z0-9_]{1,64})/([A-Za-z0-9_]{1,64})\\.([A-Za-z0-9_]{1,64})\\.([A-Za-z0-9_]{1,64})(?::([A-Za-z0-9_]+))?$")

        fun parse(address: String): Iec61850Address {
            val match = requireNotNull(pattern.matchEntire(address.trim())) {
                "点位须为 LD/LN.DO.DA[:类型]，例如 IED1/MMXU1.Vol.phsA:FLOAT32"
            }
            return Iec61850Address(
                domain = match.groupValues[1],
                logicalNode = match.groupValues[2],
                dataObject = match.groupValues[3],
                dataAttribute = match.groupValues[4],
                type = if (match.groupValues[5].isEmpty()) Iec61850ValueType.FLOAT32
                else Iec61850ValueType.parse(match.groupValues[5]),
            )
        }
    }
}
