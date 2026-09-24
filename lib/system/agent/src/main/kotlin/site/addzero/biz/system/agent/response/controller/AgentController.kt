package site.addzero.biz.system.agent.response.controller

import io.ktor.server.application.ApplicationCall
import io.ktor.server.routing.Route
import io.ktor.server.routing.route
import site.addzero.biz.system.agent.context.generated.service.AgentContextSnapshotService
import site.addzero.biz.system.agent.context.controller.installAgentContextSnapshotEndpoints
import site.addzero.biz.system.agent.conversation.AgentActor
import site.addzero.biz.system.agent.conversation.generated.service.AgentConversationService
import site.addzero.biz.system.agent.definition.AgentDefinitionSettingsService
import site.addzero.biz.system.agent.definition.structured.ConfiguredStructuredOutputService
import site.addzero.biz.system.agent.formfill.PageFormFillService
import site.addzero.biz.system.agent.response.generated.service.AgentResponsesService
import site.addzero.platform.web.allowAnonymous
import site.addzero.platform.web.callContext

fun Route.installAgentController(
    service: AgentConversationService,
    definitionSettingsService: AgentDefinitionSettingsService? = null,
    structuredOutputService: ConfiguredStructuredOutputService? = null,
    pageFormFillService: PageFormFillService? = null,
    responsesService: AgentResponsesService? = null,
    contextSnapshotService: AgentContextSnapshotService? = null,
    path: String = "/agent",
    authenticationRequired: Boolean = true,
) {
    route(path) {
        if (authenticationRequired) {
            installAgentManagementEndpoints(
                service,
                definitionSettingsService,
                structuredOutputService,
                pageFormFillService,
            )
        } else {
            allowAnonymous {
                installAgentManagementEndpoints(
                    service,
                    definitionSettingsService,
                    structuredOutputService,
                    pageFormFillService,
                )
            }
        }
        contextSnapshotService?.let(::installAgentContextSnapshotEndpoints)
    }
    responsesService?.let { value ->
        route("/v1") {
            installAgentResponseEndpoints(value)
        }
    }
}

internal fun ApplicationCall.agentActor(): AgentActor {
    val context = callContext()
    return AgentActor(
        userId = context.userId,
        userType = context.principal?.userType,
        tenantId = context.visitTenantId,
        permissions = context.principal?.permissions.orEmpty(),
        roles = context.principal?.roles.orEmpty(),
    )
}
