package site.addzero.iot.opcua

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.withContext
import org.eclipse.milo.opcua.sdk.client.OpcUaClient
import org.eclipse.milo.opcua.sdk.client.identity.UsernameProvider
import org.eclipse.milo.opcua.stack.core.security.SecurityPolicy
import org.eclipse.milo.opcua.stack.core.types.builtin.NodeId
import org.eclipse.milo.opcua.stack.core.types.builtin.unsigned.Unsigned.uint
import site.addzero.iot.device.*
import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.util.Optional

object NodeDeviceClients {
    fun create(): DeviceClient = NodeDeviceClient()
}

internal class NodeDeviceClient : DeviceClient {
    override fun protocols(): List<DeviceProtocol> = listOf(DeviceProtocol(
        "opcua", "OPC UA", "opcua", DeviceOperation.entries.filter { it != DeviceOperation.DISCOVER }.toSet(),
        listOf("tcp"), "tcp", options = listOf(
            DeviceOption("security-policy", "STRING", defaultValue = "None", description = "当前适配器支持 None；其他策略会被拒绝"),
            DeviceOption("security-mode", "STRING", defaultValue = "None", description = "当前适配器支持 None；不自动降级"),
            DeviceOption("username", "STRING", description = "可选的用户名身份"),
            DeviceOption("password", "STRING", description = "用户名身份的密码", secret = true),
        ), connectionExample = "opc.tcp://127.0.0.1:4840", addressExample = "ns=2;s=Temperature",
    ))

    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) {
        require(connection.driverId == null || connection.driverId == "opcua") { "OPC UA 驱动标识不匹配" }
        val uri = endpoint(connection.connectionString)
        require(uri.scheme == "opc.tcp" && uri.host != null) { "OPC UA 连接地址不合法" }
        val parameters = parameters(uri)
        val policy = parameters["securityPolicy"] ?: parameters["security-policy"] ?: "None"
        val mode = parameters["securityMode"] ?: parameters["security-mode"] ?: parameters["message-security"] ?: "None"
        require(policy.equals("None", true) && mode.equals("None", true)) { "当前原生 OPC UA 适配器仅支持 None 安全策略和模式，不能自动降级" }
        require(addresses.map { it.key }.distinct().size == addresses.size) { "属性标识不能重复" }
        addresses.forEach { NodeId.parse(it.address) }
    }

    override suspend fun connect(connection: DeviceConnection): DeviceSession = withContext(Dispatchers.IO) {
        validate(connection)
        val uri = endpoint(connection.connectionString)
        val parameters = parameters(uri)
        val endpointUrl = URI(uri.scheme, null, uri.host, uri.port, uri.path, null, null).toString()
        val client = runInterruptible {
            OpcUaClient.create(endpointUrl,
                { endpoints -> Optional.ofNullable(endpoints.firstOrNull { it.securityPolicyUri == SecurityPolicy.None.uri }) },
                {},
                { config ->
                    config.setRequestTimeout(uint(connection.timeoutMillis))
                    parameters["username"]?.let { username -> config.setIdentityProvider(UsernameProvider(username, parameters["password"].orEmpty())) }
                },
            )
        }
        try {
            runInterruptible { client.connect() }
            NodeDeviceSession(client, connection.timeoutMillis)
        } catch (error: Throwable) {
            runCatching { client.disconnect() }
            throw error
        }
    }
}

private fun endpoint(value: String): URI = URI(if (value.startsWith("opcua:tcp://")) value.replaceFirst("opcua:tcp://", "opc.tcp://") else value)
private fun decode(value: String): String = URLDecoder.decode(value, StandardCharsets.UTF_8)
private fun parameters(uri: URI): Map<String, String> = uri.rawQuery.orEmpty().split('&').filter(String::isNotBlank).associate {
    decode(it.substringBefore('=')) to decode(it.substringAfter('=', ""))
}
