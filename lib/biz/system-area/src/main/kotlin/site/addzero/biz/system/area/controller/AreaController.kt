package site.addzero.biz.system.area.controller

import io.ktor.http.content.NullBody
import io.ktor.server.application.call
import io.ktor.server.request.receive
import io.ktor.server.response.respond
import io.ktor.server.routing.Route
import io.ktor.server.routing.get
import io.ktor.server.routing.put
import io.ktor.server.routing.route
import io.ktor.server.util.getValue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.babyfish.jimmer.DraftObjects
import org.babyfish.jimmer.meta.ImmutableType
import org.babyfish.jimmer.runtime.Internal
import org.babyfish.jimmer.sql.ast.mutation.SaveMode
import org.babyfish.jimmer.sql.fetcher.Fetcher
import org.babyfish.jimmer.sql.fetcher.impl.FetcherImpl
import org.babyfish.jimmer.sql.kt.KSqlClient
import org.babyfish.jimmer.sql.kt.ast.expression.asc
import org.koin.core.annotation.Single
import site.addzero.biz.system.area.generated.dto.AreaChangeParentCommand
import site.addzero.biz.system.area.generated.dto.AreaMoveCommand
import site.addzero.biz.system.area.generated.entity.Area
import site.addzero.platform.core.ValidationException
import site.addzero.platform.web.Controller

@Single
class AreaController(
    private val sqlClient: KSqlClient,
) : Controller {
    override val routeKey: String = "/system/area"

    override fun install(route: Route) {
        route.installAreaEndpoints(sqlClient)
    }
}

internal fun Route.installAreaEndpoints(sqlClient: KSqlClient) {
    route("/system/area") {
        get("/tree") {
            val keyword: String? by call.queryParameters
            val areas = sqlClient.findAllAreas()
            val response = buildAreaTree(areas, keyword)
            call.respond(response)
        }
        get("/get-by-ip") {
            val ip: Long by call.queryParameters
            val areaId = ip
            val name = withContext(Dispatchers.IO) { sqlClient.findById(Area::class, areaId)?.name }
            val response = name ?: NullBody
            call.respond(response)
        }
        get("/breadcrumb") {
            val nodeId: Long by call.queryParameters
            val nodes = buildAreaBreadcrumb(sqlClient.findAllAreas(), nodeId)
            val breadcrumbText = nodes.joinToString(" / ") { area -> area.name.orEmpty() }
            val response = mapOf(
                "nodeId" to nodeId,
                "nodes" to nodes,
                "breadcrumbText" to breadcrumbText,
            )
            call.respond(response)
        }
        put("/change-parent") {
            val command = call.receive<AreaChangeParentCommand>()
            sqlClient.changeAreaParent(command.nodeId, command.parentId)
            call.respond(true)
        }
        put("/move") {
            val command = call.receive<AreaMoveCommand>()
            sqlClient.moveArea(command)
            call.respond(true)
        }
    }
}

internal fun buildAreaTree(areas: List<Area>, keyword: String? = null): List<Area> {
    val ids = areas.mapTo(hashSetOf(), Area::id)
    val childrenByParentId = areas.groupBy { area -> area.parent?.id }
    fun buildNode(area: Area): Area? {
        val children = childrenByParentId[area.id].orEmpty().mapNotNull(::buildNode)
        val matches = keyword == null || area.name?.contains(keyword, ignoreCase = true) == true
        if (!matches && children.isEmpty()) {
            return null
        }
        return area.withChildren(children)
    }
    return areas
        .filter { area ->
            val parentId = area.parent?.id
            parentId == null || parentId == 0L || parentId !in ids
        }
        .sortedBy(Area::id)
        .mapNotNull(::buildNode)
}

internal fun buildAreaBreadcrumb(areas: List<Area>, nodeId: Long): List<Area> {
    val byId = areas.associateBy(Area::id)
    val result = mutableListOf<Area>()
    val visited = hashSetOf<Long>()
    var current = byId[nodeId]
    while (current != null && visited.add(current.id)) {
        result += current.withChildren(emptyList())
        current = current.parent?.id?.let(byId::get)
    }
    return result.asReversed()
}

private suspend fun KSqlClient.findAllAreas(): List<Area> = withContext(Dispatchers.IO) {
    createQuery(Area::class) {
        orderBy(table.get<Long>("id").asc())
        select(table.fetch(AREA_TREE_FETCHER))
    }.execute()
}

private suspend fun KSqlClient.changeAreaParent(nodeId: Long, parentId: Long?) = withContext(Dispatchers.IO) {
    val areas = findAllAreas()
    validateParentChange(areas, nodeId, parentId)
    val entity = areaParentDraft(nodeId, parentId)
    save(entity) {
        setMode(SaveMode.UPDATE_ONLY)
    }
}

private suspend fun KSqlClient.moveArea(command: AreaMoveCommand) {
    if (command.dropType !in VALID_DROP_TYPES) {
        throw ValidationException("请求参数 dropType 只能是 before、after 或 inner")
    }
    val areas = findAllAreas()
    val source = areas.firstOrNull { area -> area.id == command.sourceId }
        ?: throw ValidationException("树节点不存在: ${command.sourceId}")
    val target = areas.firstOrNull { area -> area.id == command.targetId }
        ?: throw ValidationException("树节点不存在: ${command.targetId}")
    if (command.dropType == "inner") {
        changeAreaParent(source.id, target.id)
        return
    }
    if (source.parent?.id != target.parent?.id) {
        throw ValidationException("拖拽排序仅支持同级节点")
    }
}

private fun validateParentChange(areas: List<Area>, nodeId: Long, parentId: Long?) {
    val byId = areas.associateBy(Area::id)
    if (nodeId !in byId) {
        throw ValidationException("树节点不存在: $nodeId")
    }
    if (parentId == null || parentId == 0L) {
        return
    }
    if (nodeId == parentId) {
        throw ValidationException("不能设置自己为父节点")
    }
    var current = byId[parentId] ?: throw ValidationException("树节点不存在: $parentId")
    val visited = hashSetOf<Long>()
    while (visited.add(current.id)) {
        if (current.id == nodeId) {
            throw ValidationException("不能设置自己的子节点为父节点")
        }
        current = current.parent?.id?.let(byId::get) ?: break
    }
}

@Suppress("UNCHECKED_CAST")
private fun Area.withChildren(children: List<Area>): Area {
    val childrenProp = AREA_TYPE.props.getValue("children")
    return Internal.produce(AREA_TYPE, this) { draft ->
        DraftObjects.set(draft, childrenProp, children)
        DraftObjects.show(draft, childrenProp)
    } as Area
}

@Suppress("UNCHECKED_CAST")
private fun areaParentDraft(nodeId: Long, parentId: Long?): Area = Internal.produce(AREA_TYPE, null) { draft ->
    DraftObjects.set(draft, AREA_TYPE.idProp, nodeId)
    val parentProp = AREA_TYPE.props.getValue("parent")
    val parent = parentId?.takeIf { id -> id != 0L }?.let { id ->
        Internal.produce(AREA_TYPE, null) { parentDraft ->
            DraftObjects.set(parentDraft, AREA_TYPE.idProp, id)
        }
    }
    DraftObjects.set(draft, parentProp, parent)
} as Area

private val AREA_TYPE = ImmutableType.get(Area::class.java)
private val AREA_TREE_FETCHER: Fetcher<Area> = FetcherImpl<Area>(Area::class.java)
    .allScalarFields()
    .add("parent")
    .add("leafFlag")
private val VALID_DROP_TYPES = setOf("before", "after", "inner")
