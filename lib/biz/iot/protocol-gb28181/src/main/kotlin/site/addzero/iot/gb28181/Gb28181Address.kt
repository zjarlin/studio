package site.addzero.iot.gb28181

import java.util.Locale

/**
 * 平台可以查询的 MANSCDP 命令。取值来自设备对查询的响应字段，不是平台自造。
 */
internal enum class Gb28181Query {
    DEVICE_STATUS,
    DEVICE_INFO,
    CATALOG;

    companion object {
        /** 标准 MANSCDP 命令名与枚举名的对应；两种写法都接受，避免使用者记错。 */
        private val MANSCDP_NAMES = mapOf(
            "DEVICESTATUS" to DEVICE_STATUS,
            "DEVICEINFO" to DEVICE_INFO,
            "CATALOG" to CATALOG,
        )

        fun parse(text: String): Gb28181Query {
            val normalized = text.uppercase(Locale.ROOT).replace("_", "")
            return MANSCDP_NAMES[normalized]
                ?: throw IllegalArgumentException("查询类型须为 DeviceStatus/DeviceInfo/Catalog（也可写 DEVICE_STATUS/DEVICE_INFO/CATALOG）")
        }
    }
}

/**
 * 点位地址：`Query:<命令>` 或 `Query:<命令>/<字段>`。
 *
 * 例：
 * - `Query:DeviceStatus/Online` → 设备是否在线（`ONLINE`/`OFFLINE`）
 * - `Query:DeviceStatus/Record` → 是否在录像（`ON`/`OFF`）
 * - `Query:DeviceInfo/Model`    → 设备型号
 * - `Query:Catalog/SumNum`      → 目录中的通道数
 * - `Query:DeviceStatus`        → 未指定字段时返回响应里的 `Result`
 *
 * 字段名按 GB/T 28181 附录 MANSCDP 的元素名，大小写不敏感；解析出的字段名与
 * 设备返回的 XML 元素名一一对应，因此设备多返回一个字段就能多配一个点位。
 */
internal data class Gb28181Address(val query: Gb28181Query, val field: String) {
    companion object {
        fun parse(address: String): Gb28181Address {
            val parts = address.split('/', limit = 2)
            val head = parts[0].trim()
            require(head.startsWith("Query:", ignoreCase = true)) {
                "地址须为 Query:<命令>[/<字段>]，例如 Query:DeviceStatus/Online"
            }
            val query = Gb28181Query.parse(head.substringAfter(':').trim())
            val field = parts.getOrNull(1)?.trim().orEmpty()
            require(field.isEmpty() || field.all { it.isLetterOrDigit() || it == '_' || it == '-' }) {
                "字段名只允许字母、数字、下划线与连字符"
            }
            return Gb28181Address(query, field)
        }
    }

    /** 命令对应的 MANSCDP CmdType 文本。 */
    val cmdType: String
        get() = when (query) {
            Gb28181Query.DEVICE_STATUS -> "DeviceStatus"
            Gb28181Query.DEVICE_INFO -> "DeviceInfo"
            Gb28181Query.CATALOG -> "Catalog"
        }
}
