package site.addzero.biz.iot.assembly

import org.koin.core.annotation.Single
import site.addzero.iot.device.DeviceCredentialStore
import site.addzero.iot.device.DeviceCredentialStores
import site.addzero.objectstorage.ObjectStorage
import site.addzero.platform.crypto.SecretTextCipher
import java.io.ByteArrayOutputStream
import java.nio.charset.StandardCharsets
import java.util.Base64
import java.util.UUID

/** 连接串里的引用前缀；必须与 protocol-opcua/OpcUaSecurity.kt 的常量保持一致。 */
private const val CERT_REFERENCE_PREFIX = "cert://"
private const val KEY_PREFIX = "opcua-cert-"
private val STORED_KEY = Regex("opcua-cert-[A-Za-z0-9][A-Za-z0-9._-]*")

/**
 * OPC UA 证书凭证的共享存储实现。
 *
 * 证书字节经 base64 包装后用 `SecretTextCipher`（PBES2-HS512-A256KW + A256GCM）加密，
 * 写入平台 `ObjectStorage`（PostgreSQL BYTEA / MinIO）。加密密钥复用全平台一致且部署时
 * 强校验的 `JWT_SECRET`：不新增环境变量，也不再需要证书目录、挂载卷或共享文件系统。
 *
 * 密钥取环境变量而非构造注入 `JwtSettings`，是为了让协议层不必依赖 Koin 图（CLI 与
 * 纯 JVM 单测也走同一套代码）；`lazy` 保证不上传证书的环境不会因子系统未就绪而启动失败。
 * 对象键不带斜杠，三种存储后端（PG / MinIO / local）都能直接接受。
 */
@Single
class OpcUaCredentialStoreImpl(
    private val objectStorage: ObjectStorage,
) : DeviceCredentialStore {
    private val cipher by lazy {
        val secret = System.getenv("JWT_SECRET")?.trim()?.takeIf(String::isNotEmpty)
            ?: throw IllegalStateException(
                "OPC UA 证书加密需要环境变量 JWT_SECRET（与平台登录签发同源，所有实例必须一致）",
            )
        SecretTextCipher(secret)
    }

    init {
        DeviceCredentialStores.install(this)
    }

    /** 只认本实现生成的 key；升级前的本地文件名返回 null，交给协议层回退读取。 */
    override fun load(key: String): ByteArray? {
        if (!STORED_KEY.matches(key)) return null
        val output = ByteArrayOutputStream()
        if (!objectStorage.writeTo(key, output)) return null
        val encoded = try {
            cipher.decrypt(String(output.toByteArray(), StandardCharsets.UTF_8))
        } catch (error: Throwable) {
            throw IllegalStateException(
                "OPC UA 证书 $key 无法解密：所有实例的 JWT_SECRET 必须一致，且不可在证书有效期内轮换",
                error,
            )
        }
        return Base64.getDecoder().decode(encoded)
    }

    /** 保存证书并返回可直接写入连接串的引用。 */
    fun save(content: ByteArray): String {
        require(content.isNotEmpty()) { "证书内容为空" }
        val key = KEY_PREFIX + UUID.randomUUID()
        val payload = cipher.encrypt(Base64.getEncoder().encodeToString(content))
            .toByteArray(StandardCharsets.UTF_8)
        objectStorage.put(key, payload.size.toLong(), payload.inputStream())
        return "$CERT_REFERENCE_PREFIX$key"
    }
}
