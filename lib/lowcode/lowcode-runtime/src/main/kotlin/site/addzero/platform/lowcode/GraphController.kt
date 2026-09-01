package site.addzero.platform.lowcode

import io.ktor.server.application.call
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.util.getValue
import org.koin.mp.KoinPlatform
import site.addzero.platform.core.ValidationException
import site.addzero.platform.crud.CrudRouteOperation
import site.addzero.platform.crud.GraphOperations
import site.addzero.platform.crud.GraphQuery
import site.addzero.platform.crud.JimmerGraphOperations
import site.addzero.platform.crud.filterTree
import site.addzero.platform.crud.toTree
import site.addzero.platform.persistence.model.BaseNode
import site.addzero.platform.web.allowAnonymous

/** 为通用关系图节点同时提供 CRUD、图和树形投影接口。 */
interface GraphController<E : BaseNode> : CrudController<E> {
    val graphOperations: GraphOperations<E>
        get() {
            val runtime = KoinPlatform.getKoin().get<LowcodeRouteRuntimeProvider>().runtime
            return JimmerGraphOperations(service.entityClass, runtime.sqlClient)
        }

    override val enabledCrudOperations: Set<CrudRouteOperation>
        get() = super.enabledCrudOperations - CrudRouteOperation.TREE

    override fun Route.installCapabilities() {
        val operations = graphOperations
        if (!contract.authenticated) {
            allowAnonymous {
                installGraphEndpoints(operations)
            }
            return
        }
        installGraphEndpoints(operations)
    }

    private fun Route.installGraphEndpoints(operations: GraphOperations<E>) {
        get("/graph") {
            val namespace: String? by call.queryParameters
            val graphId: Long? by call.queryParameters
            val graphVersion: Int? by call.queryParameters
            val relation: String? by call.queryParameters
            val query = GraphQuery(namespace, graphId, graphVersion.validated(), relation)
            val response = operations.findGraph(query)
            call.respond(response)
        }
        get("/tree") {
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
    }
}

private fun Int?.validated(): Int? {
    if (this != null && this <= 0) {
        throw ValidationException("关系图版本必须大于 0")
    }
    return this
}
