package site.addzero.studio.server

import io.ktor.http.HttpHeaders
import io.ktor.http.HttpStatusCode
import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationCall
import io.ktor.server.application.call
import io.ktor.server.application.createRouteScopedPlugin
import io.ktor.server.application.log
import io.ktor.server.engine.ConnectorType
import io.ktor.server.engine.EngineConnectorConfig
import io.ktor.server.request.receive
import io.ktor.server.request.httpMethod
import io.ktor.server.request.path
import io.ktor.server.response.respond
import io.ktor.server.response.header
import io.ktor.server.response.respondRedirect
import io.ktor.server.response.respondResource
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import io.ktor.server.routing.routing
import kotlinx.coroutines.launch
import site.addzero.platform.web.Controller
import site.addzero.studio.contract.CommonResult
import site.addzero.studio.contract.AdministratorAccountUpdateCommand
import site.addzero.studio.contract.AdministratorAccountView
import site.addzero.security.administration.AdministratorAccount
import site.addzero.security.administration.AdministratorAccountChange
import site.addzero.studio.contract.StudioHostApplicationUpdateCommand
import site.addzero.studio.server.catalog.CatalogResources
import site.addzero.studio.server.catalog.JdbcCatalogOverrideReader
import site.addzero.studio.server.catalog.StudioCatalogProvider
import site.addzero.studio.server.catalog.StudioCatalogService
import site.addzero.studio.runtime.MetadataContributor
import site.addzero.studio.runtime.MetadataContributors
import site.addzero.studio.runtime.StudioAccessPolicy
import site.addzero.studio.runtime.StudioAccessRequest
import site.addzero.studio.runtime.StudioConfig
import site.addzero.studio.runtime.StudioHostApplicationUpdate
import site.addzero.studio.runtime.StudioPermissionPolicy
import java.net.URI
import javax.sql.DataSource

/** 在宿主应用中启动数据库迁移、AutoDDL 并安装 Studio Controller。 */
fun Application.installStudio(
    dataSource: DataSource,
    config: StudioConfig,
    accessPolicy: StudioAccessPolicy,
    classLoader: ClassLoader = environment.classLoader,
    metadataSchema: String = DEFAULT_STUDIO_SCHEMA,
    apiControllers: List<Controller> = emptyList(),
    permissionPolicy: StudioPermissionPolicy = StudioPermissionPolicy { _, _ -> false },
    consoleApiControllers: List<Controller> = emptyList(),
    schemaMigrations: List<StudioSchemaMigration> = emptyList(),
    features: List<StudioFeature> = emptyList(),
) {
    if (!config.enabled) {
        return
    }
    val contributors = MetadataContributors.load(classLoader)
    require(contributors.any { contributor -> contributor.id == config.contributorId }) {
        "Studio 宿主未声明元数据贡献: ${config.contributorId}"
    }
    StudioMigrator(dataSource, classLoader, metadataSchema).migrate(contributors)
    ApplicationSchemaMigrator(dataSource, metadataSchema).migrate(config.contributorId)
    val featureContext = StudioFeatureContext(dataSource, metadataSchema, classLoader)
    val featureContributions = features.map { feature -> feature.contribute(featureContext) }
    val contributedMigrations = featureContributions.flatMap(StudioFeatureContribution::schemaMigrations)
    (schemaMigrations + contributedMigrations).forEach(StudioSchemaMigration::migrate)
    val catalogProvider = StudioCatalogService(
        baseEntries = CatalogResources.load(classLoader),
        overrideReader = JdbcCatalogOverrideReader(dataSource, metadataSchema),
        permissionPolicy = permissionPolicy,
    )
    routing {
        featureContributions
            .flatMap(StudioFeatureContribution::rootControllers)
            .forEach { controller -> controller.install(this) }
        val controller = StudioController(
            config = config,
            accessPolicy = accessPolicy,
            contributors = contributors,
            apiControllers = apiControllers,
            catalogProvider = catalogProvider,
            consoleApiControllers = consoleApiControllers + featureContributions
                .flatMap(StudioFeatureContribution::consoleApiControllers),
        )
        controller.install(this)
    }
    launch {
        engine.resolvedConnectors()
            .mapNotNull { connector -> connector.consoleUrl(rootPath) }
            .forEach { url -> log.info("Console 管理页面: $url") }
    }
}

internal fun EngineConnectorConfig.consoleUrl(rootPath: String = ""): String? {
    val scheme = when (type) {
        ConnectorType.HTTP -> "http"
        ConnectorType.HTTPS -> "https"
        else -> return null
    }
    val browserHost = host.takeUnless(WILDCARD_HOSTS::contains) ?: "localhost"
    val path = consolePath(rootPath)
    return URI(scheme, null, browserHost, port, path, null, null).toString()
}

/** 安装 Studio HTTP 传输边界。 */
class StudioController(
    private val config: StudioConfig,
    private val accessPolicy: StudioAccessPolicy,
    private val contributors: List<MetadataContributor>,
    private val apiControllers: List<Controller> = emptyList(),
    private val catalogProvider: StudioCatalogProvider = StudioCatalogProvider.EMPTY,
    private val consoleApiControllers: List<Controller> = emptyList(),
) : Controller {
    override val routeKey = "/studio"

    override fun install(route: Route) {
        if (!config.enabled) {
            return
        }
        route.route("/studio") {
            install(StudioAccess) {
                policy = accessPolicy
            }
            get {
                val location = consolePath(call.application.rootPath)
                call.respondRedirect(location)
            }
            get("/") {
                val location = consolePath(call.application.rootPath)
                call.respondRedirect(location)
            }
            get("/config") {
                val response = config.toClientConfig()
                call.respond(response)
            }
            route("/api") {
                get("/contributors") {
                    val response = contributors.map { contributor ->
                        contributor.toSummary(config.editableContributorId)
                    }
                    call.respond(response)
                }
                apiControllers.forEach { controller ->
                    controller.install(this)
                }
            }
        }
        route.route("/console") {
            get {
                respondConsoleIndex(call)
            }
            get("/") {
                respondConsoleIndex(call)
            }
            route("/api") {
                install(StudioAccess) {
                    policy = accessPolicy
                }
                get("/config") {
                    val clientConfig = config.toClientConfig()
                    val response = CommonResult(0, "", clientConfig)
                    call.respond(response)
                }
                get("/administrator") {
                    try {
                        val account = config.administratorAccountManager?.read()?.toView()
                        val response = CommonResult(0, "", account)
                        call.respond(response)
                    } catch (exception: IllegalArgumentException) {
                        val response = CommonResult<Nothing>(400, exception.message ?: "管理员配置无效")
                        call.respond(HttpStatusCode.BadRequest, response)
                    }
                }
                put("/administrator") {
                    val manager = config.administratorAccountManager
                    if (manager == null) {
                        val response = CommonResult<Nothing>(404, "当前认证方式不支持本地管理员配置")
                        call.respond(HttpStatusCode.NotFound, response)
                        return@put
                    }
                    val command = call.receive<AdministratorAccountUpdateCommand>()
                    try {
                        val change = AdministratorAccountChange(command.username, command.password)
                        val account = manager.update(change).toView()
                        val response = CommonResult(0, "", account)
                        call.respond(response)
                    } catch (exception: IllegalArgumentException) {
                        val response = CommonResult<Nothing>(400, exception.message ?: "管理员配置无效")
                        call.respond(HttpStatusCode.BadRequest, response)
                    }
                }
                put("/application-config") {
                    val applicationConfig = config.hostApplicationConfig
                    if (applicationConfig == null) {
                        val response = CommonResult<Nothing>(HttpStatusCode.NotFound.value, "当前宿主不支持应用配置")
                        call.respond(HttpStatusCode.NotFound, response)
                        return@put
                    }
                    val command = call.receive<StudioHostApplicationUpdateCommand>()
                    try {
                        val application = applicationConfig.update(
                            StudioHostApplicationUpdate(command.environment, command.values),
                        )
                        val response = CommonResult(0, "", application.toView())
                        call.respond(response)
                    } catch (exception: IllegalArgumentException) {
                        val response = CommonResult<Nothing>(HttpStatusCode.BadRequest.value, exception.message ?: "应用配置无效")
                        call.respond(HttpStatusCode.BadRequest, response)
                    }
                }
                get("/catalog") {
                    val request = call.toAccessRequest()
                    val entries = catalogProvider.entries(request)
                    val response = CommonResult(0, "", entries)
                    call.respond(response)
                }
                consoleApiControllers.forEach { controller ->
                    controller.install(this)
                }
                route("{path...}") {
                    handle {
                        val response = CommonResult<Nothing>(
                            code = HttpStatusCode.NotFound.value,
                            msg = "Not Found",
                        )
                        call.respond(HttpStatusCode.NotFound, response)
                    }
                }
            }
            get("{path...}") {
                respondConsoleResource(call)
            }
        }
    }
}

private fun AdministratorAccount.toView(): AdministratorAccountView = AdministratorAccountView(
    username, passwordConfigured, providerId, editable, restartRequired,
)

private suspend fun respondConsoleResource(call: ApplicationCall) {
    val relativePath = call.request.path()
        .removePrefix(CONSOLE_PATH)
        .trimStart('/')
    val isApiPath = relativePath == "api" || relativePath.startsWith("api/")
    val hasUnsafeSegment = relativePath.split('/').any { segment -> segment == "." || segment == ".." }
    if (isApiPath || hasUnsafeSegment) {
        call.respond(HttpStatusCode.NotFound)
        return
    }

    val isStaticResource = relativePath.substringAfterLast('/').contains('.')
    if (!isStaticResource) {
        respondConsoleIndex(call)
        return
    }

    val resource = "console/$relativePath"
    val exists = call.application.environment.classLoader.getResource(resource) != null
    if (!exists) {
        call.respond(HttpStatusCode.NotFound)
        return
    }
    if (relativePath.startsWith("assets/")) {
        call.response.header(HttpHeaders.CacheControl, IMMUTABLE_CACHE_CONTROL)
    }
    call.respondResource(resource)
}

private suspend fun respondConsoleIndex(call: ApplicationCall) {
    call.response.header(HttpHeaders.CacheControl, NO_STORE_CACHE_CONTROL)
    call.respondResource(CONSOLE_INDEX_RESOURCE)
}

private const val CONSOLE_ENTRY_PATH = "/console/"
private const val CONSOLE_PATH = "/console"
private const val CONSOLE_INDEX_RESOURCE = "console/index.html"
private const val IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable"
private const val NO_STORE_CACHE_CONTROL = "no-store"
private val WILDCARD_HOSTS = setOf("", "0.0.0.0", "::", "0:0:0:0:0:0:0:0")

private fun consolePath(rootPath: String): String {
    val root = rootPath.trim().trim('/')
    return if (root.isEmpty()) CONSOLE_ENTRY_PATH else "/$root$CONSOLE_ENTRY_PATH"
}

private class StudioAccessConfig {
    lateinit var policy: StudioAccessPolicy
}

private val StudioAccess = createRouteScopedPlugin(
    name = "StudioAccess",
    createConfiguration = ::StudioAccessConfig,
) {
    val policy = pluginConfig.policy
    onCall { call ->
        val request = call.toAccessRequest()
        val allowed = policy.isAllowed(request)
        if (!allowed) {
            val response = CommonResult<Nothing>(
                code = HttpStatusCode.Forbidden.value,
                msg = "Forbidden",
            )
            call.respond(HttpStatusCode.Forbidden, response)
        }
    }
}

private fun ApplicationCall.toAccessRequest(): StudioAccessRequest {
    val headers = request.headers.entries().associate { entry -> entry.key to entry.value }
    return StudioAccessRequest(
        method = request.httpMethod.value,
        path = request.path(),
        headers = headers,
    )
}
