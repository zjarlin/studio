package site.addzero.starter.curllog

import io.ktor.server.application.Application
import io.ktor.server.application.install
import org.koin.core.annotation.ComponentScan
import org.koin.core.annotation.Configuration
import org.koin.core.annotation.Module
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import site.addzero.starter.AppStarter
import site.addzero.starter.web.WebConfigSpi
import site.addzero.starter.web.WebStarter
import java.net.http.HttpClient
import java.time.Duration

/** curl 日志 starter 的 Koin 自动装配入口。 */
@Module
@Configuration
@ComponentScan("site.addzero.starter.curllog")
class CurlLogStarterKoinModule {
    /** 创建仅供 curl 通知使用的 HTTP 客户端。 */
    @Single
    internal fun curlLogHttpClient(): CurlLogHttpClient = CurlLogHttpClient(
        HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(3))
            .build(),
    )
}

/** 安装 Ktor 请求体捕获与异常 curl 通知插件。 */
@Named("curlLogStarter")
@Single
class CurlLogStarter(
    private val config: CurlLogConfigSpi,
    private val webConfig: WebConfigSpi,
    private val renderer: CurlCommandRenderer,
    private val exceptionFilter: CurlLogExceptionFilter,
    private val notificationSinks: List<CurlLogNotificationSink>,
) : AppStarter {
    override val order: Int
        get() = 10

    override val dependsOn = setOf(WebStarter::class)

    override val enabled: Boolean
        get() = config.enabled

    override fun install(target: Application) {
        // 在安装阶段校验通知目标，避免首个异常发生后才暴露配置错误。
        config.weCom
        target.install(KtorCurlLogPlugin) {
            applicationName = webConfig.applicationName
            renderer = this@CurlLogStarter.renderer
            exceptionFilter = this@CurlLogStarter.exceptionFilter
            notificationSinks = this@CurlLogStarter.notificationSinks
            maxBodyBytes = config.maxBodyBytes
        }
    }
}
