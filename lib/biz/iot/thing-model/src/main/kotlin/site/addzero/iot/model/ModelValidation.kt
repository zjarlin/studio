package site.addzero.iot.model

import com.networknt.schema.InputFormat
import com.networknt.schema.SchemaRegistry
import com.networknt.schema.SpecificationVersion
import tools.jackson.databind.JsonNode
import tools.jackson.module.kotlin.jacksonObjectMapper

internal val modelMapper = jacksonObjectMapper()
private val schemas = SchemaRegistry.withDefaultDialect(SpecificationVersion.DRAFT_7)
private val standardSchemas = ThingDocumentKind.entries.associateWith { kind ->
    val name = if (kind == ThingDocumentKind.MODEL) "tm" else "td"
    val document = requireNotNull(ThingModels::class.java.getResourceAsStream("/wot/$name-schema.json"))
        .bufferedReader().use { it.readText() }
    schemas.getSchema(document, InputFormat.JSON)
}

internal fun validateStandard(value: JsonNode, kind: ThingDocumentKind) {
    val errors = standardSchemas.getValue(kind).validate(value)
    require(errors.isEmpty()) { errors.take(20).joinToString("；") { "${it.instanceLocation}: ${it.message}" } }
}

internal fun validateSchema(schema: String, value: JsonNode) {
    val errors = schemas.getSchema(schema, InputFormat.JSON).validate(value)
    require(errors.isEmpty()) { errors.take(20).joinToString("；") { "${it.instanceLocation}: ${it.message}" } }
}
