package site.addzero.biz.system.agent.context.controller

import io.ktor.server.application.call
import io.ktor.server.routing.Route
import io.ktor.server.routing.post
import site.addzero.biz.system.agent.context.generated.service.AgentContextSnapshotService
import site.addzero.biz.system.agent.response.AgentResponseProtocol
import site.addzero.biz.system.agent.response.controller.agentActor
import site.addzero.biz.system.agent.response.controller.receiveProtocolJson
import site.addzero.biz.system.agent.response.controller.respondProtocol

internal fun Route.installAgentContextSnapshotEndpoints(service: AgentContextSnapshotService) {
    post("/context-snapshots") {
        call.respondProtocol {
            val root = call.receiveProtocolJson()
            val request = AgentResponseProtocol.parseContextSnapshotCreateRequest(root)
            service.create(request, call.agentActor())
        }
    }
}
