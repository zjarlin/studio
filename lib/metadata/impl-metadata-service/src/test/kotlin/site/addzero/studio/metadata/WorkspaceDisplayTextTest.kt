package site.addzero.studio.metadata

import io.ktor.client.HttpClient
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.serialization.jackson3.jackson
import io.ktor.server.application.install
import io.ktor.server.plugins.contentnegotiation.ContentNegotiation
import io.ktor.server.routing.route
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import tools.jackson.databind.JsonNode
import tools.jackson.module.kotlin.jacksonObjectMapper
import java.nio.file.Path

class WorkspaceDisplayTextTest {
    private val mapper = jacksonObjectMapper()

    @Test
    fun `工作区展示文本通过 HTTP 原子中文化且拒绝过期 Patch`(@TempDir resources: Path) {
        var modelSyncs = 0
        withPostgresFixture(resources, onModelSaved = { modelSyncs += 1 }) { fixture ->
            testApplication {
                application {
                    install(ContentNegotiation) {
                        jackson()
                    }
                    routing {
                        route("/studio/api") {
                            fixture.controller.install(this)
                        }
                    }
                }

                val modelId = client.postJson(
                    "/studio/api/lowcode/model/add",
                    modelCommand(fixture.editableFeatureId),
                ).result()["data"].asLong()
                val dtoId = client.postJson(
                    "/studio/api/lowcode/dto/add",
                    dtoCommand(fixture.editableFeatureId),
                ).result()["data"].asLong()
                val contractId = client.postJson(
                    "/studio/api/lowcode/contract/add",
                    contractCommand(fixture.editableFeatureId),
                ).result()["data"]["id"].asLong()

                val context = client.get(
                    "/studio/api/lowcode/agent/display-text/context",
                ).result()["data"]
                assertEquals("metadata.display-text:workspace", context["tableId"].asString())
                assertEquals("value", context["targetColumnKey"].asString())
                assertEquals(context["rows"].size(), context["selection"]["filteredRowCount"].asInt())
                assertTrue(context["rows"].size() >= 8)

                val rows = context["rows"].associateBy { row -> row["rowKey"].asString() }
                val translations = mapOf(
                    rowKey(rows, "model/$modelId/model/name") to "目录记录",
                    rowKeyContaining(rows, "model/$modelId/field/", "/label") to "标题",
                    rowKey(rows, "dto/$dtoId/dto/description") to "目录投影",
                    rowKeyContaining(rows, "contract/$contractId/contract-operation/", "/name") to "查询目录",
                )
                val command = patchCommand(context, rows, translations)
                val modelSyncsBeforeApply = modelSyncs
                val applied = client.postJson(
                    "/studio/api/lowcode/agent/display-text/apply",
                    command,
                ).result()
                assertEquals(translations.size, applied["data"].asInt())
                assertEquals(modelSyncsBeforeApply + 1, modelSyncs)

                val model = client.get("/studio/api/lowcode/model/detail?id=$modelId").result()["data"]
                val dto = client.get("/studio/api/lowcode/dto/detail?id=$dtoId").result()["data"]
                val contract = client.get("/studio/api/lowcode/contract/detail?id=$contractId").result()["data"]
                assertEquals("目录记录", model["name"].asString())
                assertEquals("标题", model["fields"][0]["label"].asString())
                assertEquals("目录投影", dto["description"].asString())
                assertEquals("查询目录", contract["operations"][0]["name"].asString())

                val stale = client.postJson("/studio/api/lowcode/agent/display-text/apply", command)
                assertEquals(HttpStatusCode.Conflict, stale.status)
                assertEquals(409, stale.result()["code"].asInt())

                val latest = client.get(
                    "/studio/api/lowcode/agent/display-text/context",
                ).result()["data"]
                val latestRows = latest["rows"].associateBy { row -> row["rowKey"].asString() }
                assertFalse(latestRows.containsKey("model/$modelId/model/name"))
                val dtoNameRow = rowKey(latestRows, "dto/$dtoId/dto/name")
                val invalid = patchCommand(
                    latest,
                    latestRows,
                    mapOf(dtoNameRow to "目录视图"),
                ) as tools.jackson.databind.node.ObjectNode
                invalid.withArray("patches").add(
                    mapper.readTree(
                        """
                        {
                          "rowKey":"model/$modelId/model/remark",
                          "columnKey":"value",
                          "expectedValue":"",
                          "edits":[{"path":null,"match":"missing","replacement":"说明"}]
                        }
                        """.trimIndent(),
                    ),
                )
                val rejected = client.postJson("/studio/api/lowcode/agent/display-text/apply", invalid)
                assertEquals(HttpStatusCode.BadRequest, rejected.status)
                val unchangedDto = client.get("/studio/api/lowcode/dto/detail?id=$dtoId").result()["data"]
                assertEquals("Catalog View", unchangedDto["name"].asString())
            }
        }
    }

    private fun patchCommand(
        context: JsonNode,
        rows: Map<String, JsonNode>,
        translations: Map<String, String>,
    ): JsonNode = mapper.createObjectNode().apply {
        put("tableId", context["tableId"].asString())
        put("revision", context["revision"].asString())
        putArray("questions")
        val patches = putArray("patches")
        translations.forEach { (rowKey, replacement) ->
            val expected = rows.getValue(rowKey)["values"]["value"].asString()
            patches.addObject().apply {
                put("rowKey", rowKey)
                put("columnKey", "value")
                put("expectedValue", expected)
                putArray("edits").addObject().apply {
                    putNull("path")
                    put("match", expected)
                    put("replacement", replacement)
                }
            }
        }
    }

    private fun rowKey(rows: Map<String, JsonNode>, expected: String): String {
        assertTrue(rows.containsKey(expected), "缺少展示文本行: $expected")
        return expected
    }

    private fun rowKeyContaining(rows: Map<String, JsonNode>, prefix: String, suffix: String): String =
        rows.keys.single { rowKey -> rowKey.startsWith(prefix) && rowKey.endsWith(suffix) }

    private fun modelCommand(featureId: Long): JsonNode = mapper.readTree(
        """
        {
          "featureId":$featureId,"modelCode":"catalogRecord","name":"Catalog Record",
          "className":"CatalogRecord","tableName":"catalog_record","modelType":"ENTITY",
          "status":1,"version":1,"entityConfig":{},"routeConfig":null,"remark":null,
          "fields":[{"orderNo":1,"fieldCode":"title","label":"Title","kotlinType":"kotlin.String",
            "dbColumn":"title","required":true,"listVisible":true,"formVisible":true,
            "formControl":"INPUT","serialized":false,"key":false,"createWritable":true,"updateWritable":true}],
          "queries":[],"relations":[]
        }
        """.trimIndent(),
    )

    private fun dtoCommand(featureId: Long): JsonNode = mapper.readTree(
        """
        {
          "featureId":$featureId,"dtoCode":"catalogView","name":"Catalog View","className":"CatalogView",
          "kind":"STRUCTURE","visibility":"PUBLIC","sourceModelCode":null,"selectionMode":"EXPLICIT",
          "excludedPaths":[],"fields":[{"name":"title","sourcePath":"title","description":"Title",
            "nullability":"NON_NULL","schema":null,"kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false},
            "validations":[],"annotations":[]}],"annotations":[],"superTypes":[],"status":1,"version":1,
          "description":"Catalog projection"
        }
        """.trimIndent(),
    )

    private fun contractCommand(featureId: Long): JsonNode = mapper.readTree(
        """
        {
          "featureId":$featureId,"contractCode":"catalogService","name":"Catalog Service",
          "className":"CatalogService","path":"/catalog","status":1,"version":1,
          "description":"Catalog operations","operations":[{"operationCode":"findCatalog","name":"Find Catalog",
            "description":"Find catalog records","path":"/find","method":"GET","transport":"HTTP",
            "implementation":"GENERATED","parameters":[],"requestBody":null,"responseBody":null,
            "responseEnvelope":true}],"agentExposure":{"operations":{}}
        }
        """.trimIndent(),
    )

    private suspend fun HttpClient.postJson(path: String, body: Any): HttpResponse = post(path) {
        contentType(ContentType.Application.Json)
        setBody(mapper.writeValueAsString(body))
    }

    private suspend fun HttpResponse.result(): JsonNode = mapper.readTree(bodyAsText())
}
