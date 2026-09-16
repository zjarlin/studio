package site.addzero.biz.iot.assembly

import org.koin.core.annotation.Single
import site.addzero.iot.model.*
import tools.jackson.databind.node.ObjectNode
import java.net.URLEncoder
import java.nio.charset.StandardCharsets

@Single
class ThingDescriptionService(private val database: AssemblyDatabase, private val reader: AssemblyReader) {
    fun describe(owner: AssemblyOwner, baseUrl: String): String {
        require(owner.kind == AssemblyKind.DEVICE) { "产品请导出物模型，设备实例才能导出 Thing Description" }
        val view = reader.get(owner)
        val effective = reader.plan(view).model
        val root = database.mapper.createObjectNode()
        root.put("@context", "https://www.w3.org/2022/wot/td/v1.1")
        root.put("@type", "tm:ThingModel")
        root.put("id", "urn:iot:assembly:${view.nodeId}:${view.revision}")
        val title = database.read { connection ->
            val table = if (owner.kind == AssemblyKind.DEVICE) "iot_device" else "iot_product"
            connection.rows("SELECT name FROM $table WHERE id=?", owner.id.toLong()) { it.getString(1) }.single()
        }
        root.put("title", title)
        val endpoints = mutableListOf<ThingEndpoint>()
        for (definition in effective.interactions) {
            val section = when (definition.kind) { InteractionKind.PROPERTY -> "properties"; InteractionKind.ACTION -> "actions"; InteractionKind.EVENT -> "events" }
            val value = database.mapper.readTree(definition.schema) as ObjectNode
            val href = "$baseUrl/thing/$section/${encode(definition.key)}?id=${encode(owner.id)}"
            val operations = when (definition.kind) {
                InteractionKind.PROPERTY -> {
                    val binding = view.configuration.properties.find { it.key == definition.key } ?: continue
                    value.put("readOnly", binding.writeAddress == null)
                    value.put("writeOnly", binding.readAddress == null)
                    listOfNotNull("readproperty".takeIf { binding.readAddress != null }, "writeproperty".takeIf { binding.writeAddress != null })
                }
                InteractionKind.ACTION -> if (view.configuration.actions.none { it.key == definition.key }) continue else listOf("invokeaction")
                InteractionKind.EVENT -> if (view.configuration.events.none { it.key == definition.key }) continue else listOf("subscribeevent")
            }
            value.remove("forms")
            root.withObject("/$section").set(definition.key, value)
            endpoints += ThingEndpoint(definition.kind, definition.key, href, operations,
                if (definition.kind == InteractionKind.EVENT) "text/event-stream" else "application/json",
                if (definition.kind == InteractionKind.EVENT) "sse" else null)
        }
        val links = view.models.map { ThingInstanceLink("urn:iot:model:${it.id}", "type", "${it.title} v${it.version}") }
        return ThingDescriptions.create(ThingModels.parse(root.toString()), "urn:iot:device:${view.nodeId}", title, endpoints,
            """{"bearer":{"scheme":"bearer","format":"jwt","in":"header"}}""", listOf("bearer"), links).document
    }
}

private fun encode(value: String): String = URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20")
