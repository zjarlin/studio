package site.addzero.studio.scada.internal

import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import site.addzero.studio.scada.contract.ScadaFlowDocument
import site.addzero.studio.scada.contract.ScadaFlowSaveCommand
import site.addzero.studio.scada.contract.ScadaProjectCreateCommand
import site.addzero.studio.scada.contract.ScadaProjectUpdateCommand
import site.addzero.studio.scada.contract.ScadaScreenDocument
import site.addzero.studio.scada.contract.ScadaScreenSaveCommand

internal object ScadaJson {
    val json = Json {
        encodeDefaults = true
        explicitNulls = true
        ignoreUnknownKeys = false
        prettyPrint = false
    }

    fun decodeProjectCreate(content: String): ScadaProjectCreateCommand = json.decodeFromString(content)

    fun decodeProjectUpdate(content: String): ScadaProjectUpdateCommand = json.decodeFromString(content)

    fun decodeScreenSave(content: String): ScadaScreenSaveCommand = json.decodeFromString(content)

    fun decodeFlowSave(content: String): ScadaFlowSaveCommand = json.decodeFromString(content)

    fun encodeScreen(document: ScadaScreenDocument): String = json.encodeToString(document.normalized())

    fun decodeScreen(content: String): ScadaScreenDocument = json.decodeFromString(content)

    fun encodeFlow(document: ScadaFlowDocument): String = json.encodeToString(document.normalized())

    fun decodeFlow(content: String): ScadaFlowDocument = json.decodeFromString(content)

    fun encodeElement(value: JsonElement): String = json.encodeToString(JsonElement.serializer(), value)

    fun decodeElement(content: String): JsonElement = json.decodeFromString(JsonElement.serializer(), content)

    fun encodeMap(value: Map<String, JsonElement>): String = json.encodeToString(value)
}

private fun ScadaScreenDocument.normalized(): ScadaScreenDocument = copy(
    elements = elements.map { element ->
        element.copy(
            dataBindings = element.dataBindings.sortedBy { it.target },
            eventBindings = element.eventBindings.sortedBy { it.event.name },
            styleBindings = element.styleBindings.sortedBy { it.property },
        )
    }.sortedBy { it.elementId },
    variables = variables.sortedBy { it.variableKey },
)

private fun ScadaFlowDocument.normalized(): ScadaFlowDocument = copy(
    nodes = nodes.sortedBy { it.nodeId },
    connections = connections.sortedBy { it.connectionId },
    variables = variables.sortedBy { it.variableKey },
)

internal fun ScadaJson.invalid(message: String): Nothing = scadaBadRequest(message)
