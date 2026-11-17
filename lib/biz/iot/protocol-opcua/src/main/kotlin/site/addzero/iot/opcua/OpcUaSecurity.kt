package site.addzero.iot.opcua

import org.eclipse.milo.opcua.stack.core.security.CertificateValidator
import org.eclipse.milo.opcua.stack.core.security.DefaultClientCertificateValidator
import org.eclipse.milo.opcua.stack.core.security.MemoryCertificateQuarantine
import org.eclipse.milo.opcua.stack.core.security.MemoryTrustListManager
import org.eclipse.milo.opcua.stack.core.security.SecurityPolicy
import org.eclipse.milo.opcua.stack.core.types.enumerated.MessageSecurityMode
import java.io.File
import java.nio.file.Path
import java.security.KeyPair
import java.security.KeyStore
import java.security.PrivateKey
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import site.addzero.iot.device.DeviceCredentialStores

/**
 * 证书逻辑引用前缀。连接串里只保存 key：凭证内容由宿主的 [DeviceCredentialStores]
 * 从共享对象存储读取，因此配置不绑定任何一台机器的文件系统，多实例天然共享。
 */

internal const val OPCUA_CERT_REFERENCE_PREFIX = "cert://"
private val OPCUA_CERT_REFERENCE_NAME = Regex("[A-Za-z0-9][A-Za-z0-9._-]*")

/** 离线校验引用的文件名形态，不读文件、不依赖后端文件系统。 */
private fun validateCertificateLocation(value: String?) {
    if (value == null || !value.startsWith(OPCUA_CERT_REFERENCE_PREFIX)) return
    val name = value.removePrefix(OPCUA_CERT_REFERENCE_PREFIX)
    require(name.matches(OPCUA_CERT_REFERENCE_NAME) && !name.contains("..")) {
        "OPC UA 证书引用不合法：$value；应为 ${OPCUA_CERT_REFERENCE_PREFIX}<文件名>（纯文件名，不含路径分隔符）"
    }
}

/**
 * 按连接串里的证书位置取回字节。
 *
 * `cert://<key>` 优先交给宿主的共享凭证存储；未命中（升级前上传到本地目录的旧引用，
 * 或 CLI / 纯 JVM 单测未注册存储）时回退本地 `IOT_OPCUA_CERT_DIR`，其它取值按旧绝对路径读取。
 * 引用只允许纯文件名，杜绝 `..` 与路径穿越。
 */
private fun loadOpcUaCertificate(value: String): ByteArray {
    if (!value.startsWith(OPCUA_CERT_REFERENCE_PREFIX)) {
        return readLocalCertificate(File(value), value)
    }
    validateCertificateLocation(value)
    val key = value.removePrefix(OPCUA_CERT_REFERENCE_PREFIX)
    DeviceCredentialStores.current()?.load(key)?.let { return it }
    val configured = System.getenv("IOT_OPCUA_CERT_DIR")?.trim()?.takeIf(String::isNotEmpty)
        ?: throw IllegalStateException(
            "证书 $value 不在共享凭证存储中；这是升级前的本地文件引用，请在界面重新上传证书，" +
                "或临时配置 IOT_OPCUA_CERT_DIR 指向旧证书目录",
        )
    val directory = Path.of(configured)
    require(directory.isAbsolute) { "OPC UA 证书目录必须是绝对路径：$configured" }
    val file = directory.resolve(key).normalize()
    require(file.parent == directory.normalize()) { "OPC UA 证书引用越界：$value" }
    return readLocalCertificate(file.toFile(), value)
}

private fun readLocalCertificate(file: File, reference: String): ByteArray {
    require(file.isFile) { "证书不存在或不是文件：$reference（${file.absolutePath}）" }
    return file.readBytes()
}

/**
 * 原生 OPC UA 连接的安全参数。
 *
 * 这一层只做字符串解析与组合校验，不读证书文件：`validate()` 是离线语法校验，
 * 产品模板在没有后端文件系统的环境里也要能通过。真正加载密钥库发生在 [loadOpcUaCredentials]。
 */
internal data class OpcUaSecuritySettings(
    val policy: SecurityPolicy,
    val mode: MessageSecurityMode,
    val clientKeystore: String?,
    val clientKeystorePassword: String?,
    val clientKeyPassword: String?,
    val clientKeyAlias: String?,
    val clientKeystoreType: String,
    val trustCertificates: String?,
    val trustAll: Boolean,
) {
    /** None 策略不建安全通道，不需要客户端证书，也不做服务端证书校验。 */
    val secured: Boolean get() = policy != SecurityPolicy.None
}

/** 建连时加载完成的客户端凭证与服务端证书校验器。 */
internal data class OpcUaCredentials(
    val certificate: X509Certificate,
    val keyPair: KeyPair,
    val validator: CertificateValidator,
)

/** 连接 URL 里同时接受驼峰与连字符写法，保持与旧配置兼容。 */
private fun Map<String, String>.pick(vararg keys: String): String? = keys.firstNotNullOfOrNull { get(it) }

internal fun parseOpcUaSecurity(parameters: Map<String, String>): OpcUaSecuritySettings {
    val policyText = parameters.pick("securityPolicy", "security-policy")?.trim()?.takeIf { it.isNotEmpty() } ?: "None"
    val modeText = parameters.pick("securityMode", "security-mode", "message-security")?.trim()?.takeIf { it.isNotEmpty() } ?: "None"

    // 按枚举名或完整策略 URI 精确匹配；写错就直接报出来，绝不悄悄退回 None。
    // Milo 的这两个枚举是 Java 枚举，用 values() 而不是 Kotlin enum 的 entries。
    val policy = SecurityPolicy.values().firstOrNull {
        it.name.equals(policyText, ignoreCase = true) || it.uri.equals(policyText, ignoreCase = true)
    } ?: throw IllegalArgumentException(
        "不支持的 OPC UA 安全策略 $policyText；可用 ${SecurityPolicy.values().joinToString { it.name }}，或填完整策略 URI（# 须写成 %23）",
    )
    val mode = MessageSecurityMode.values().firstOrNull {
        it != MessageSecurityMode.Invalid && it.name.equals(modeText, ignoreCase = true)
    } ?: throw IllegalArgumentException("不支持的 OPC UA 安全模式 $modeText；可用 None、Sign、SignAndEncrypt")

    require((policy == SecurityPolicy.None) == (mode == MessageSecurityMode.None)) {
        "OPC UA 安全策略与安全模式不匹配：None 策略只能配 None 模式，签名/加密策略必须配 Sign 或 SignAndEncrypt"
    }

    val keystore = parameters["client-keystore"]?.trim()?.takeIf(String::isNotEmpty)
    val trust = parameters["trust-certificates"]?.trim()?.takeIf(String::isNotEmpty)
    val trustAll = parameters["trust-all"]?.equals("true", ignoreCase = true) == true
    require(!(trustAll && trust != null)) { "trust-all 与 trust-certificates 只能配置其一" }
    // 引用格式属于字符串语法，离线校验就要拦住；文件是否存在留给 connect() 判断。
    validateCertificateLocation(keystore)
    validateCertificateLocation(trust)
    if (policy != SecurityPolicy.None) {
        require(keystore != null) { "签名/加密策略必须配置 client-keystore（cert://引用或服务端绝对路径）" }
        require(trust != null || trustAll) {
            "签名/加密策略必须配置 trust-certificates（服务端证书/CA 的 PEM），或显式开启 trust-all（仅限隔离测试环境）"
        }
    }

    return OpcUaSecuritySettings(
        policy = policy,
        mode = mode,
        clientKeystore = keystore,
        clientKeystorePassword = parameters["client-keystore-password"],
        clientKeyPassword = parameters["client-key-password"],
        clientKeyAlias = parameters["client-key-alias"]?.trim()?.takeIf(String::isNotEmpty),
        clientKeystoreType = parameters["client-keystore-type"]?.trim()?.takeIf(String::isNotEmpty) ?: "PKCS12",
        trustCertificates = trust,
        trustAll = trustAll,
    )
}

/**
 * 加载客户端密钥库与信任证书。
 *
 * 证书内容不进连接串（4096 字符上限、入库并在界面回显），只按 `cert://<key>` 从共享凭证
 * 存储取字节；`KeyStore` 与 `CertificateFactory` 都能直接读 `ByteArrayInputStream`，无需落盘。
 */
internal fun loadOpcUaCredentials(settings: OpcUaSecuritySettings): OpcUaCredentials? {
    if (!settings.secured) return null

    val password = settings.clientKeystorePassword.orEmpty().toCharArray()
    val keyPassword = (settings.clientKeyPassword ?: settings.clientKeystorePassword.orEmpty()).toCharArray()
    val keystoreReference = requireNotNull(settings.clientKeystore) { "缺少 client-keystore" }
    val store = KeyStore.getInstance(settings.clientKeystoreType)
    loadOpcUaCertificate(keystoreReference).inputStream().use { store.load(it, password) }

    val aliases = store.aliases()
    val alias = settings.clientKeyAlias
        ?: generateSequence { if (aliases.hasMoreElements()) aliases.nextElement() else null }
            .firstOrNull { store.isKeyEntry(it) }
        ?: throw IllegalArgumentException("客户端证书库里没有私钥条目：$keystoreReference")
    val certificate = store.getCertificate(alias) as? X509Certificate
        ?: throw IllegalArgumentException("别名 $alias 下没有 X.509 证书：$keystoreReference")
    val privateKey = store.getKey(alias, keyPassword) as? PrivateKey
        ?: throw IllegalArgumentException("别名 $alias 下没有可用私钥（检查 client-key-password）：$keystoreReference")

    val validator: CertificateValidator = if (settings.trustAll) {
        // 显式开关，只在隔离测试环境用；生产配置必须走下面的信任列表。
        CertificateValidator.InsecureCertificateValidator()
    } else {
        val reference = requireNotNull(settings.trustCertificates) { "缺少 trust-certificates" }
        val trusted = loadOpcUaCertificate(reference).inputStream().use { stream ->
            CertificateFactory.getInstance("X.509").generateCertificates(stream)
                .filterIsInstance<X509Certificate>()
        }
        require(trusted.isNotEmpty()) { "服务端信任证书里没有可解析的 X.509 证书：$reference" }
        val trustList = MemoryTrustListManager()
        trusted.forEach { trustList.addTrustedCertificate(it) }
        DefaultClientCertificateValidator(trustList, MemoryCertificateQuarantine())
    }

    return OpcUaCredentials(certificate, KeyPair(certificate.publicKey, privateKey), validator)
}
