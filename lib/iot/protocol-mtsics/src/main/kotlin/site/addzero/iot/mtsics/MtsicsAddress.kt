package site.addzero.iot.mtsics

/** 点位类型：只读读数与终端状态。 */
internal enum class MtsicsField(val address: String) {
    NET("net"),
    STABLE("stable"),
    ZERO("zero"),
    RANGE("range");

    companion object {
        fun parse(address: String): MtsicsField = entries.firstOrNull { it.address == address.lowercase() }
            ?: throw IllegalArgumentException("点位须为 net、stable、zero 或 range")
    }
}
