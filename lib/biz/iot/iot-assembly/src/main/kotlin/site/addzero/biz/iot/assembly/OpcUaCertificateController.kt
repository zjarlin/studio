package site.addzero.biz.iot.assembly

import io.ktor.server.application.call
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.post
import io.ktor.server.util.getValue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.koin.core.annotation.Single
import site.addzero.platform.web.Controller

/**
 * 原生 OPC UA 客户端证书上传端点。
 *
 * 证书经 `OpcUaCredentialStoreImpl` 加密后写入平台共享对象存储，返回 `cert://<key>` 引用；
 * 连接串里既没有绝对路径也没有证书内容，多实例只需连同一个数据库/存储即可共享。
 * 这里刻意不写 `allowAnonymous`：上传私钥必须要求平台登录态，不能复用匿名的
 * `/infra/file/upload`。上传端点也不提供列举/删除，避免证书被当成普通附件分发。
 */
@Single
class OpcUaCertificateController(
    private val credentialStore: OpcUaCredentialStoreImpl,
) : Controller {
    override val routeKey = "/iot/opcua/certificates"

    override fun Route.installEndpoints() {
        install(AssemblyJson)
        post("/upload") {
            val kind: String by call.queryParameters
            val certificate = call.receiveOpcUaCertificate(kind)
            val reference = withContext(Dispatchers.IO) { credentialStore.save(certificate.content) }
            call.respond(
                mapOf(
                    "reference" to reference,
                    "fileName" to "opcua-certificate.${certificate.suffix}",
                ),
            )
        }
    }
}
