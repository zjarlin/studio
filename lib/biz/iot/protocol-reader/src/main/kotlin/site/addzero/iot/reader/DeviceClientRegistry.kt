package site.addzero.iot.reader

import site.addzero.iot.bacnet.BacnetDeviceClients
import site.addzero.iot.cjt188.Cjt188DeviceClients
import site.addzero.iot.coap.CoapDeviceClients
import site.addzero.iot.custom.CustomDeviceClients
import site.addzero.iot.device.DeviceClient
import site.addzero.iot.dlt645.Dlt645DeviceClients
import site.addzero.iot.fins.FinsDeviceClients
import site.addzero.iot.gb28181.Gb28181DeviceClients
import site.addzero.iot.http.HttpDeviceClients
import site.addzero.iot.iec61850.Iec61850DeviceClients
import site.addzero.iot.mewtocol.MewtocolDeviceClients
import site.addzero.iot.modbusstrict.StrictModbusDeviceClients
import site.addzero.iot.mqtt.MessageDeviceClients
import site.addzero.iot.mtsics.MtsicsDeviceClients
import site.addzero.iot.opcua.NodeDeviceClients

/**
 * 已安装驱动的声明式注册表。
 *
 * 新增一种连接型协议只需在这里加一行：声明它认领的 `driverId` 与连接串前缀，
 * 不再改动 `InstalledDeviceClient` 的分派逻辑。列表顺序不参与匹配，
 * 前缀按长度倒序挑选，避免 `http:` 抢先命中更具体的 `http-json:`。
 */
internal data class DeviceClientFactory(
    val driverIds: Set<String> = emptySet(),
    val uriPrefixes: List<String> = emptyList(),
    val client: DeviceClient,
)

internal object DeviceClientRegistry {
    fun defaults(): List<DeviceClientFactory> = listOf(
        DeviceClientFactory(setOf("custom-tcp", "custom-udp"), listOf("custom:"), CustomDeviceClients.create()),
        DeviceClientFactory(setOf("modbus-strict"), emptyList(), StrictModbusDeviceClients.create()),
        DeviceClientFactory(setOf("mtsics"), listOf("mtsics:"), MtsicsDeviceClients.create()),
        DeviceClientFactory(setOf("iec61850"), listOf("iec61850:"), Iec61850DeviceClients.create()),
        DeviceClientFactory(setOf("gb28181"), listOf("gb28181:"), Gb28181DeviceClients.create()),
        DeviceClientFactory(setOf("mewtocol"), listOf("mewtocol:"), MewtocolDeviceClients.create()),
        DeviceClientFactory(setOf("cjt188"), listOf("cjt188:"), Cjt188DeviceClients.create()),
        DeviceClientFactory(setOf("dlt645"), listOf("dlt645:"), Dlt645DeviceClients.create()),
        DeviceClientFactory(setOf("fins"), listOf("fins:"), FinsDeviceClients.create()),
        DeviceClientFactory(setOf("bacnet"), listOf("bacnet:"), BacnetDeviceClients.create()),
        DeviceClientFactory(setOf("coap"), listOf("coap://"), CoapDeviceClients.create()),
        DeviceClientFactory(
            setOf("http-json", "mtconnect"),
            listOf("http-json:", "mtconnect:", "https://", "http://"),
            HttpDeviceClients.create(),
        ),
        DeviceClientFactory(setOf("mqtt"), listOf("mqtt:"), MessageDeviceClients.create()),
        DeviceClientFactory(setOf("opcua"), listOf("opcua:", "opc.tcp:"), NodeDeviceClients.create()),
    )

    /** PLC4X 是兜底驱动：连接串里没有可识别前缀时交给它按协议码再分派。 */
    fun industrial(): DeviceClient = IndustrialDeviceClient()
}
