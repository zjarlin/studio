package site.addzero.biz.iot.driver

import site.addzero.iot.driver.IotDataType
import site.addzero.iot.driver.IotLinkType
import site.addzero.iot.driver.IotValueType

/**
 * RealSCADA 驱动描述模型（白皮书 §5.5.1）：对齐原软件 `iodesc.xml` 的结构，
 * 供驱动目录、设备建点与连接参数界面消费。
 *
 * 字段名与原 XML 保持一致的可读映射（SUBDIR→subdir 等）。解析见 [IoDescParser]。
 */
data class IoDesc(
    val subdir: String,
    val factory: String,
    val cat: String,
    val progname: String,
    val items: List<IoDescItem>,
) {
    init {
        require(subdir.isNotBlank()) { "驱动缺少子目录（SUBDIR）" }
        require(factory.isNotBlank()) { "驱动缺少厂商（FACTORY）" }
        require(items.isNotEmpty()) { "驱动至少需要一个设备型号（ITEM）" }
        val duplicates = items.groupingBy(IoDescItem::subtype).eachCount().filterValues { it > 1 }.keys.sorted()
        require(duplicates.isEmpty()) { "同一驱动内的设备型号 SUBTYPE 必须唯一: ${duplicates.joinToString()}" }
    }
}

/** 一个设备型号（`<ITEM>`）。 */
data class IoDescItem(
    val subtype: Int,
    val label: String,
    val linkType: IotLinkType?,
    val init: IoDescInit,
    val devbase: IoDescDevBase,
    val customPars: List<IoDescCustomPar>,
    val linkItems: List<IoDescLinkItem>,
    val enumTables: Map<String, List<IoDescEnumItem>>,
)

/** 链路初始化默认值（`<INITVALUES>`）。 */
data class IoDescInit(
    val netPort: Int,
    val localPort: Int,
    val baud: Int,
    val parity: Int,
    val dataBit: Int,
    val stopBit: Int,
    val help: String,
    val devAddr: String?,
)

/** 设备基类参数（`<DEVBASE>`）。 */
data class IoDescDevBase(
    val packLen: Int,
    val packFormat: Int,
    val withAddr: Boolean,
    val addr: String,
    val broadcast: Boolean,
    val writeFree: Boolean,
    val ignoreTimeout: Boolean,
    val multiChannel: Boolean,
    val writeVariant: Boolean,
    val dllTempl: String,
    val version: String,
)

/** 连接级/点位字段自定义参数。 */
data class IoDescCustomPar(
    val name: String,
    val label: String,
    val type: IotValueType,
    val mode: Int,
    val min: Double,
    val max: Double,
    val enumTable: String,
    val condition: String,
    val default: String,
)

/** 点位类型定义（`<LINKITEMSDEF>` 项）。 */
data class IoDescLinkItem(
    val id: Int,
    val desc: String,
    val kind: Int,
    val key: String,
    val dataType: IotDataType,
    val mode: Int,
    val withType: Boolean,
    val withBit: Boolean,
    val withLowByte: Boolean,
    val lowByte: Boolean,
    val withMode: Boolean,
    val min: Double,
    val max: Double,
    val enumTable: String,
    val fields: List<IoDescCustomPar>,
)

/** 命名枚举表项。 */
data class IoDescEnumItem(val id: Int, val name: String)

/** 驱动描述展示摘要：用于驱动目录按分类分组呈现。 */
data class IoDescSummary(
    val subdir: String,
    val factory: String,
    val cat: String,
    val itemCount: Int,
    val labels: List<String>,
    val linkTypes: List<Int>,
    val pointTypes: Int,
)

fun IoDesc.summarize(): IoDescSummary = IoDescSummary(
    subdir = subdir,
    factory = factory,
    cat = cat,
    itemCount = items.size,
    labels = items.map(IoDescItem::label),
    linkTypes = items.mapNotNull { it.linkType?.code }.distinct().sorted(),
    pointTypes = items.sumOf { it.linkItems.size },
)

/** 中英文键映射（`iodesc_cn_en.map`）：把显示名转为稳定键。 */
fun IoDesc.toCnEnMap(): Map<String, String> = buildMap {
    items.forEach { item ->
        put(item.label, item.label)
        item.linkItems.forEach { point ->
            put(point.desc, point.key.ifBlank { point.desc })
            point.fields.forEach { field -> put(field.label, field.name) }
        }
        item.customPars.forEach { par -> put(par.label, par.name) }
    }
}
