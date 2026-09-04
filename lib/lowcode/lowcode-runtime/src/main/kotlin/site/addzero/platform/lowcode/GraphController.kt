package site.addzero.platform.lowcode

import io.ktor.server.application.call
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.put
import io.ktor.server.util.getValue
import org.koin.mp.KoinPlatform
import site.addzero.platform.core.ValidationException
import site.addzero.platform.crud.routing.enums.CrudRouteOperation
import site.addzero.platform.crud.graph.service.GraphOperations
import site.addzero.platform.crud.graph.model.GraphQuery
import site.addzero.platform.crud.graph.service.impl.PersistentGraphOperations
import site.addzero.platform.crud.graph.assist.filterTree
import site.addzero.platform.crud.routing.assist.receiveCrudJson
import site.addzero.platform.crud.routing.assist.receiveCrudTreeMoveCommand
import site.addzero.platform.crud.graph.assist.toTree
import site.addzero.platform.crud.tree.model.CrudTreeChangeParentCommand
import site.addzero.platform.persistence.model.BaseNode
import site.addzero.platform.web.allowAnonymous

/** 为通用关系图节点同时提供 CRUD、图和树形投影接口。 */
interface GraphController<E : BaseNode> : CrudController<E> {
    val graphOperations: GraphOperations<E>
        get() {
            val runtime = KoinPlatform.getKoin().get<LowcodeRouteRuntimeProvider>().runtime
            return PersistentGraphOperations(service.entityClass, runtime.sqlClient, runtime.transaction)
        }

    override val enabledCrudOperations: Set<CrudRouteOperation>
        get() = super.enabledCrudOperations - CrudRouteOperation.TREE

    override fun Route.installCapabilities() {
        if (!contract.authenticated) {
            allowAnonymous {
                installGraphEndpoints()
            }
            return
        }
        installGraphEndpoints()
    }

    private fun Route.installGraphEndpoints() {
        get("/graph") {
            val operations = graphOperations
            val namespace: String? by call.queryParameters
            val graphId: Long? by call.queryParameters
            val graphVersion: Int? by call.queryParameters
            val relation: String? by call.queryParameters
            val query = GraphQuery(namespace, graphId, graphVersion.validated(), relation)
            val response = operations.findGraph(query)
            call.respond(response)
        }
        get("/tree") {
            val operations = graphOperations
            val namespace: String? by call.queryParameters
            val graphId: Long? by call.queryParameters
            val graphVersion: Int? by call.queryParameters
            val relation: String? by call.queryParameters
            val nodeTypeFlow: List<String>? by call.queryParameters
            val keyword: String? by call.queryParameters
            val query = GraphQuery(namespace, graphId, graphVersion.validated(), relation)
            val graph = operations.findGraph(query)
            val response = graph.toTree(nodeTypeFlow.orEmpty()).filterTree(keyword)
            call.respond(response)
        }
        put("/move") {
            val command = call.receiveCrudTreeMoveCommand()
            val response = graphOperations.move(command)
            call.respond(response)
        }
        put("/change-parent") {
            val command = call.receiveCrudJson(CrudTreeChangeParentCommand::class.java)
            val response = graphOperations.changeParent(command)
            call.respond(response)
        }
    }
}

private fun Int?.validated(): Int? {
    if (this != null && this <= 0) {
        throw ValidationException("关系图版本必须大于 0")
    }
    return this
}
