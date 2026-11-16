@file:OptIn(io.ktor.utils.io.ExperimentalKtorApi::class)

package site.addzero.biz.iot.assembly

import io.ktor.http.content.PartData
import io.ktor.http.content.forEachPart
import io.ktor.server.application.ApplicationCall
import io.ktor.server.request.receiveMultipart
import io.ktor.utils.io.jvm.javaio.toInputStream
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream

/** 证书文件很小，1 MiB 足够装下证书链；限制上限避免把上传端点当通用文件中转。 */
private const val MAX_CERTIFICATE_BYTES = 1024L * 1024L

private enum class OpcUaCertificateKind(val suffixes: Set<String>) {
    KEYSTORE(setOf("p12", "pfx", "jks", "keystore")),
    TRUST(setOf("pem", "crt", "cer"));

    companion object {
        fun of(value: String): OpcUaCertificateKind = when (value.trim().lowercase()) {
            "keystore", "client-keystore" -> KEYSTORE
            "trust", "trust-certificates" -> TRUST
            else -> throw IllegalArgumentException("不支持的 OPC UA 证书类型：$value；可用 keystore 或 trust")
        }
    }
}

internal data class ReceivedOpcUaCertificate(val content: ByteArray, val suffix: String)

/**
 * 只做 multipart 读取与内容校验，把字节交给 [OpcUaCredentialStoreImpl] 加密后写入共享存储。
 *
 * 服务端不再落任何证书文件：凭证进平台统一对象存储（PostgreSQL BYTEA / MinIO），多实例
 * 直接共享，不需要证书目录、挂载卷或专用环境变量。客户端文件名只用来判断扩展名，服务端
 * 生成的 key 与它无关，从根本上避免路径穿越与覆盖已有证书。
 */
internal suspend fun ApplicationCall.receiveOpcUaCertificate(kind: String): ReceivedOpcUaCertificate {
    val category = OpcUaCertificateKind.of(kind)
    var received: ReceivedOpcUaCertificate? = null
    receiveMultipart().forEachPart { part ->
        try {
            if (part is PartData.FileItem && part.name == "file") {
                require(received == null) { "一次只能上传一个证书文件" }
                received = withContext(Dispatchers.IO) { readCertificate(part, category) }
            }
        } finally {
            part.release()
        }
    }
    return requireNotNull(received) { "缺少名为 file 的证书文件" }
}

private fun readCertificate(
    part: PartData.FileItem,
    category: OpcUaCertificateKind,
): ReceivedOpcUaCertificate {
    val rawName = part.originalFileName.orEmpty().substringAfterLast('/').substringAfterLast('\\')
    val suffix = rawName.substringAfterLast('.', "").lowercase()
    require(suffix in category.suffixes) {
        "证书文件扩展名不支持：.$suffix；允许 ${category.suffixes.joinToString { ".$it" }}"
    }
    val output = ByteArrayOutputStream()
    part.provider().toInputStream().use { input ->
        var size = 0L
        val buffer = ByteArray(8192)
        while (true) {
            val count = input.read(buffer)
            if (count < 0) break
            size += count
            require(size <= MAX_CERTIFICATE_BYTES) { "证书文件超过 ${MAX_CERTIFICATE_BYTES / 1024} KiB 上限" }
            output.write(buffer, 0, count)
        }
        require(size > 0) { "证书文件内容为空" }
    }
    return ReceivedOpcUaCertificate(output.toByteArray(), suffix)
}
