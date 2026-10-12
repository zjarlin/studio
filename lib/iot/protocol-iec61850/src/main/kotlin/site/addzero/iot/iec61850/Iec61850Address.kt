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
 * 功能约束（Functional Constraint）：IEC 61850 里同一个数据属性按用途分到不同 FC 下。
 * 测量值在 MX、状态量在 ST、控制值在 CO；选错 FC 会读到不存在的变量而不是报错。
 */
internal enum class Iec61850FunctionalConstraint {
    ST, MX, CO, SP, CF, DC, SG, SE, EX, SR, RP, BR, LG, GO, MS, US;

    companion object {
        /** 缺省 FC：本适配主要读状态与测量量，历史配置未写 FC 时按 ST 解释。 */
        val DEFAULT = ST

        fun parse(text: String): Iec61850FunctionalConstraint =
            entries.firstOrNull { it.name == text.uppercase(Locale.ROOT) }
                ?: throw IllegalArgumentException("功能约束须为 " + entries.joinToString("/") { it.name })
    }
}

/**
 * 点位地址：`<逻辑设备>/<逻辑节点>[.<功能约束>].<数据对象>.<数据属性>[:类型]`。
 *
 * 数据对象后的部分整体作为数据属性，因此标准嵌套路径可直接写：
 * `IED1/MMXU1.MX.Vol.phsA.mag.f:FLOAT32`（DO=`Vol`，DA=`phsA.mag.f`）。
 * 省略功能约束时按 [Iec61850FunctionalConstraint.DEFAULT] 解释，例如
 * `IED1/CSWI1.Pos.stVal:BOOLEAN`。
 *
 * MMS 的变量名由 domain（逻辑设备）与 item（`LN$FC$DO$DA`）两部分组成；
 * 这里把点位的 `LD/LN[.FC].DO.DA` 形式翻译成 MMS item。
 * 本适配只读状态与测量量，不涉及控制（CO/SP 没有写入实现）。
 */
internal data class Iec61850Address(
    val domain: String,
    val logicalNode: String,
    val functionalConstraint: Iec61850FunctionalConstraint,
    val dataObject: String,
    val dataAttribute: String,
    val type: Iec61850ValueType,
) {
    /** MMS item 名：`LN$FC$DO$DA`（DA 保留标准点号嵌套）。 */
    val itemName: String get() = "$logicalNode\$$functionalConstraint\$$dataObject\$$dataAttribute"

    /** 面向日志与错误的可读路径。 */
    val path: String get() = "$domain/$logicalNode.$dataObject.$dataAttribute"

    companion object {
        private const val SEGMENT = "[A-Za-z0-9_]{1,64}"
        /** 斜杠后是 `LN.DO.DA...` 或 `LN.FC.DO.DA...`，末尾可带 `:类型`。 */
        private val pattern = Regex(
            "^($SEGMENT)/($SEGMENT)\\.($SEGMENT)((?:\\.$SEGMENT)+)(?::($SEGMENT))?$",
        )

        fun parse(address: String): Iec61850Address {
            val match = requireNotNull(pattern.matchEntire(address.trim())) {
                "点位须为 LD/LN[.FC].DO.DA[:类型]，例如 IED1/MMXU1.MX.Vol.phsA.mag.f:FLOAT32"
            }
            val values = match.groupValues
            // 第三段可能是功能约束，也可能直接是数据对象；只有它是已知 FC 且后面还有段时才当 FC。
            val tail = values[4].removePrefix(".").split('.')
            val constraint = Iec61850FunctionalConstraint.entries.firstOrNull { it.name == values[3] }
            return Iec61850Address(
                domain = values[1],
                logicalNode = values[2],
                functionalConstraint = constraint ?: Iec61850FunctionalConstraint.DEFAULT,
                dataObject = if (constraint == null) values[3] else tail.first(),
                dataAttribute = if (constraint == null) tail.joinToString(".") else tail.drop(1).joinToString("."),
                type = values[5].takeIf(String::isNotEmpty)?.let(Iec61850ValueType::parse)
                    ?: Iec61850ValueType.FLOAT32,
            )
        }
    }
}
