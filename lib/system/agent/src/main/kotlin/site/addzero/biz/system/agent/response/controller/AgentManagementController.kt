package site.addzero.biz.system.agent.response.controller

import io.ktor.server.application.call
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.delete
import io.ktor.server.routing.get
import io.ktor.server.routing.post
import io.ktor.server.routing.put
import io.ktor.server.util.getValue
import site.addzero.biz.system.agent.conversation.AgentConversationCreateCommand
import site.addzero.biz.system.agent.conversation.AgentConversationModelCommand
import site.addzero.biz.system.agent.conversation.AgentProviderSettingsCommand
import site.addzero.biz.system.agent.conversation.generated.service.AgentConversationService
import site.addzero.biz.system.agent.definition.AgentDefinitionSettingsCommand
import site.addzero.biz.system.agent.definition.AgentDefinitionSettingsService
import site.addzero.biz.system.agent.definition.structured.ConfiguredStructuredOutputRequest
import site.addzero.biz.system.agent.definition.structured.ConfiguredStructuredOutputService
import site.addzero.biz.system.agent.formfill.PageFormFillRequest
import site.addzero.biz.system.agent.formfill.PageFormFillService

/** 供应商设置和会话管理，执行统一走 Responses。 */
internal fun Route.installAgentManagementEndpoints(
    service: AgentConversationService,
    definitionSettingsService: AgentDefinitionSettingsService? = null,
    structuredOutputService: ConfiguredStructuredOutputService? = null,
    pageFormFillService: PageFormFillService? = null,
) {
    get("/settings") {
        val response = service.settings()
        call.respond(response)
    }
    put("/settings") {
        val command = call.receive<AgentProviderSettingsCommand>()
        val actor = call.agentActor()
        val response = service.updateSettings(command, actor)
        call.respond(response)
    }
    get("/models") {
        val response = service.models()
        call.respond(response)
    }
    get("/conversations") {
        val actor = call.agentActor()
        val response = service.conversations(actor)
        call.respond(response)
    }
    post("/conversations") {
        val command = call.receive<AgentConversationCreateCommand>()
        val actor = call.agentActor()
        val response = service.createConversation(command, actor)
        call.respond(response)
    }
    put("/conversations/model") {
        val command = call.receive<AgentConversationModelCommand>()
        val actor = call.agentActor()
        val response = service.updateConversationModel(command, actor)
        call.respond(response)
    }
    delete("/conversations") {
        val ids = call.receive<List<Long>>()
        val actor = call.agentActor()
        val response = service.deleteConversations(ids, actor)
        call.respond(response)
    }
    get("/messages") {
        val id: Long by call.queryParameters
        val actor = call.agentActor()
        val response = service.messages(id, actor)
        call.respond(response)
    }
    if (definitionSettingsService != null) {
        get("/definitions/{agentCode}") {
            val agentCode: String by call.pathParameters
            val response = definitionSettingsService.settings(agentCode)
            call.respond(response)
        }
        put("/definitions/{agentCode}") {
            val agentCode: String by call.pathParameters
            val command = call.receive<AgentDefinitionSettingsCommand>()
            val response = definitionSettingsService.update(agentCode, command)
            call.respond(response)
        }
    }
    if (structuredOutputService != null) {
        post("/structured-output") {
            val request = call.receive<ConfiguredStructuredOutputRequest>()
            val response = structuredOutputService.generate(request)
            call.respond(response)
        }
    }
    if (pageFormFillService != null) {
        post("/form-fill") {
            val request = call.receive<PageFormFillRequest>()
            val response = pageFormFillService.fill(request)
            call.respond(response)
        }
    }
}
