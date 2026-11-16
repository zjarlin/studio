package site.addzero.iot.opcua

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runInterruptible
import kotlinx.coroutines.withContext
import org.eclipse.milo.opcua.sdk.client.OpcUaClient
import org.eclipse.milo.opcua.sdk.client.identity.UsernameProvider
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
        "opcua", "OPC UA（原生 · 方法/事件/签名加密）", "opcua",
        DeviceOperation.entries.filter { it != DeviceOperation.DISCOVER }.toSet(),
        listOf("tcp"), "tcp", options = listOf(
            DeviceOption(
                "security-policy", "STRING", defaultValue = "None",
                description = "None / Basic128Rsa15 / Basic256 / Basic256Sha256 / Aes128_Sha256_RsaOaep / Aes256_Sha256_RsaPss；也可填完整策略 URI（# 须写成 %23）；服务器不提供该端点时直接报错，不自动降级",
            ),
            DeviceOption(
                "security-mode", "STRING", defaultValue = "None",
                description = "None / Sign / SignAndEncrypt；策略非 None 时必须选 Sign 或 SignAndEncrypt",
            ),
            DeviceOption("username", "STRING", description = "可选的用户名身份"),
            DeviceOption("password", "STRING", description = "用户名身份的密码", secret = true),
            DeviceOption(
                "client-keystore", "STRING",
                description = "签名/加密时必需的客户端 PKCS12/JKS 证书库；推荐 cert://引用（内容为共享对象存储中的加密凭证），也兼容服务端绝对路径；可在界面上传后自动回填",
            ),
            DeviceOption("client-keystore-password", "STRING", description = "客户端证书库密码", secret = true),
            DeviceOption("client-key-password", "STRING", description = "私钥口令；留空时同证书库密码", secret = true),
            DeviceOption("client-key-alias", "STRING", description = "私钥条目别名；留空取第一个私钥条目"),
            DeviceOption("client-keystore-type", "STRING", defaultValue = "PKCS12", description = "证书库类型：PKCS12 或 JKS"),
            DeviceOption(
                "trust-certificates", "STRING",
                description = "服务端证书/CA 的 PEM（可含多张证书）；推荐 cert://引用（内容为共享对象存储中的加密凭证），也兼容绝对路径；与 trust-all 二选一，可在界面上传后自动回填",
            ),
            DeviceOption(
                "trust-all", "BOOLEAN", defaultValue = "false",
                description = "跳过服务端证书校验，仅限隔离测试环境；生产必须配置 trust-certificates",
            ),
        ), connectionExample = "opc.tcp://127.0.0.1:4840", addressExample = "ns=2;s=Temperature",
    ))

    override fun validate(connection: DeviceConnection, addresses: List<DeviceAddress>) {
        require(connection.driverId == null || connection.driverId == "opcua") { "OPC UA 驱动标识不匹配" }
        val uri = endpoint(connection.connectionString)
        require(uri.scheme == "opc.tcp" && uri.host != null) { "OPC UA 连接地址不合法" }
        // 只校验策略/模式的取值与组合，不读证书文件：离线校验不能依赖后端文件系统。
        parseOpcUaSecurity(parameters(uri))
        require(addresses.map { it.key }.distinct().size == addresses.size) { "属性标识不能重复" }
        addresses.forEach { NodeId.parse(it.address) }
    }

    override suspend fun connect(connection: DeviceConnection): DeviceSession = withContext(Dispatchers.IO) {
        validate(connection)
        val uri = endpoint(connection.connectionString)
        val parameters = parameters(uri)
        val security = parseOpcUaSecurity(parameters)
        // 证书文件只在这里加载；加载失败必须在建连前报出，不能退化成不加密连接。
        val credentials = loadOpcUaCredentials(security)
        val endpointUrl = URI(uri.scheme, null, uri.host, uri.port, uri.path, null, null).toString()
        val client = runInterruptible {
            OpcUaClient.create(endpointUrl,
                { endpoints ->
                    // 精确匹配策略 + 模式。绝不因为找不到就退回 None：那会把「配置了加密」
                    // 变成一条明文链路，且界面上看不出任何异常。
                    val matched = endpoints.firstOrNull { candidate ->
                        candidate.securityPolicyUri == security.policy.uri && candidate.securityMode == security.mode
                    }
                    if (matched == null) {
                        val available = endpoints.joinToString { "${it.securityPolicyUri}/${it.securityMode}" }.ifEmpty { "无" }
                        throw IllegalArgumentException(
                            "OPC UA 服务器未提供 ${security.policy.name}/${security.mode.name} 端点（可用：$available）；不会自动降级",
                        )
                    }
                    Optional.of(matched)
                },
                {},
                { config ->
                    config.setRequestTimeout(uint(connection.timeoutMillis))
                    parameters["username"]?.let { username -> config.setIdentityProvider(UsernameProvider(username, parameters["password"].orEmpty())) }
                    credentials?.let {
                        config.setCertificate(it.certificate)
                        config.setKeyPair(it.keyPair)
                        config.setCertificateValidator(it.validator)
                    }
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
