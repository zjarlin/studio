package site.addzero.biz.system.agent.response.configuration

import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationStopped
import io.ktor.server.config.ApplicationConfig
import io.ktor.server.routing.routing
import org.koin.core.annotation.Named
import org.koin.core.annotation.Single
import org.koin.ktor.ext.getKoin
import site.addzero.biz.system.agent.context.AgentContextSnapshotPolicy
import site.addzero.biz.system.agent.context.generated.service.AgentContextSnapshotService
import site.addzero.biz.system.agent.conversation.generated.service.AgentConversationService
import site.addzero.biz.system.agent.definition.AgentDefinitionSettingsService
import site.addzero.biz.system.agent.definition.structured.ConfiguredStructuredOutputService
import site.addzero.biz.system.agent.formfill.PageFormFillService
import site.addzero.biz.system.agent.response.AgentResponseTaskManager
import site.addzero.biz.system.agent.response.generated.service.AgentResponsesService
import site.addzero.biz.system.agent.response.controller.installAgentController
import site.addzero.starter.AppStarter
import site.addzero.starter.database.DatabaseConfigSpi
import site.addzero.starter.database.DatabaseStarter
import site.addzero.starter.security.SecurityStarter
import site.addzero.starter.web.ApiRoutingConfigSpi
import site.addzero.starter.web.installApiControllers

interface AgentConfigSpi {
    val enabled: Boolean
    val authenticationRequired: Boolean
    val path: String
}

@Single
class ApplicationConfigAgentConfigSpi(
    private val config: ApplicationConfig,
    private val databaseConfig: DatabaseConfigSpi,
) : AgentConfigSpi, AgentContextSnapshotPolicy {
    override val enabled: Boolean
        get() = databaseConfig.enabled && config.boolean("app.agent.enabled", true)

    override val authenticationRequired: Boolean
        get() = config.boolean("app.agent.authenticationRequired", true)

    override val path: String
        get() = normalizePath(config.valueOrNull("app.agent.path") ?: DEFAULT_AGENT_PATH)

    override val ttlSeconds: Long
        get() = config.positiveLong("app.agent.contextSnapshot.ttlSeconds", DEFAULT_CONTEXT_SNAPSHOT_TTL_SECONDS)

    override val maxBytes: Int
        get() = config.positiveInt("app.agent.contextSnapshot.maxBytes", DEFAULT_CONTEXT_SNAPSHOT_MAX_BYTES)

    override val maxSnapshotsPerActor: Int
        get() = config.positiveInt(
            "app.agent.contextSnapshot.maxSnapshotsPerActor",
            DEFAULT_CONTEXT_SNAPSHOT_MAX_PER_ACTOR,
        )

    private fun ApplicationConfig.valueOrNull(path: String): String? =
        propertyOrNull(path)?.getString()?.trim()?.takeIf(String::isNotEmpty)

    private fun ApplicationConfig.boolean(path: String, defaultValue: Boolean): Boolean {
        val value = valueOrNull(path) ?: return defaultValue
        return value.toBooleanStrictOrNull()
            ?: throw IllegalStateException("配置 $path 必须是 true 或 false")
    }

    private fun ApplicationConfig.positiveLong(path: String, defaultValue: Long): Long {
        val value = valueOrNull(path) ?: return defaultValue
        return value.toLongOrNull()?.takeIf { number -> number > 0 }
            ?: throw IllegalStateException("配置 $path 必须是正整数")
    }

    private fun ApplicationConfig.positiveInt(path: String, defaultValue: Int): Int {
        val value = valueOrNull(path) ?: return defaultValue
        return value.toIntOrNull()?.takeIf { number -> number > 0 }
            ?: throw IllegalStateException("配置 $path 必须是正整数")
    }

    private fun normalizePath(value: String): String {
        val normalized = "/${value.trim().trim('/')}"
        require(normalized.length > 1) { "配置 app.agent.path 不能为空" }
        return normalized
    }
}

@Named("agentStarter")
@Single
class AgentStarter(
    private val config: AgentConfigSpi,
    private val apiRoutingConfig: ApiRoutingConfigSpi,
) : AppStarter {
    override val order: Int
        get() = 91

    override val dependsOn = setOf(
        SecurityStarter::class,
        DatabaseStarter::class,
    )

    override val enabled: Boolean
        get() = config.enabled

    override fun install(target: Application) {
        val koin = target.getKoin()
        val service = koin.get<AgentConversationService>()
        val definitionSettingsService = koin.get<AgentDefinitionSettingsService>()
        val structuredOutputService = koin.get<ConfiguredStructuredOutputService>()
        val pageFormFillService = koin.get<PageFormFillService>()
        val responsesService = koin.get<AgentResponsesService>()
        val contextSnapshotService = koin.get<AgentContextSnapshotService>()
        val taskManager = koin.get<AgentResponseTaskManager>()
        target.monitor.subscribe(ApplicationStopped) {
            taskManager.close()
        }
        target.routing {
            installApiControllers(apiRoutingConfig.prefix) {
                installAgentController(
                    service = service,
                    definitionSettingsService = definitionSettingsService,
                    structuredOutputService = structuredOutputService,
                    pageFormFillService = pageFormFillService,
                    responsesService = responsesService,
                    contextSnapshotService = contextSnapshotService,
                    path = config.path,
                    authenticationRequired = config.authenticationRequired,
                )
            }
        }
    }
}

private const val DEFAULT_AGENT_PATH = "/agent"
private const val DEFAULT_CONTEXT_SNAPSHOT_TTL_SECONDS = 900L
private const val DEFAULT_CONTEXT_SNAPSHOT_MAX_BYTES = 256 * 1024
private const val DEFAULT_CONTEXT_SNAPSHOT_MAX_PER_ACTOR = 20
