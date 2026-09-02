package site.addzero.starter.studio

import com.zaxxer.hikari.HikariDataSource
import io.ktor.client.HttpClient
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.client.request.post
import io.ktor.client.request.put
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
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.lowcode.LowcodeRuntimeController
import site.addzero.platform.lowcode.StoredFunctionExecutor
import site.addzero.platform.lowcode.installDynamicOperations
import site.addzero.starter.openapi.installOpenApiController
import site.addzero.starter.web.ApiRoutePrefix
import site.addzero.studio.metadata.StudioMetadataController
import site.addzero.studio.server.ApplicationSchemaMigrator
import site.addzero.studio.server.DEFAULT_STUDIO_SCHEMA
import site.addzero.studio.server.StudioMigrator
import tools.jackson.databind.JsonNode
import tools.jackson.databind.node.ObjectNode
import tools.jackson.module.kotlin.jacksonObjectMapper
import java.util.UUID

class LowcodePlatformIntegrationTest {
    private val mapper = jacksonObjectMapper()

    @Test
    fun `应用元数据保存后立即提供 AutoDDL 动态 CRUD 和 OpenAPI`() {
        val suffix = UUID.randomUUID().toString().replace("-", "").take(10)
        val contributorId = "integration-probe-$suffix"
        val modelCode = "probeRecord$suffix"
        val className = "ProbeRecord${suffix.replaceFirstChar(Char::uppercase)}"
        val tableName = "integration_probe_$suffix"
        val routePath = "/integration-probe-$suffix"

        postgresIntegrationDataSource().use { dataSource ->
            assumeTrue(dataSource.relationExists("$DEFAULT_STUDIO_SCHEMA.lowcode_definition"))
            StudioMigrator(dataSource).migrate(emptyList())
            dataSource.registerContributor(contributorId)
            try {
                exercisePlatformFlow(dataSource, contributorId, modelCode, className, tableName, routePath)
            } finally {
                dataSource.removeProbe(contributorId, tableName)
            }
        }
    }

    private fun exercisePlatformFlow(
        dataSource: HikariDataSource,
        contributorId: String,
        modelCode: String,
        className: String,
        tableName: String,
        routePath: String,
    ) {
        val migrator = ApplicationSchemaMigrator(dataSource, DEFAULT_STUDIO_SCHEMA)
        val metadataController = StudioMetadataController(
            dataSource = dataSource,
            schema = DEFAULT_STUDIO_SCHEMA,
            editableContributorId = contributorId,
            targetProfile = integrationTargetProfile(),
            onModelSaved = { migrator.migrate(contributorId) },
        )
        val resolver = DatabaseDynamicCrudResolver(dataSource, FixedCallContextProvider())
        val executor = object : StoredFunctionExecutor {
            override fun invoke(functionCode: String, arguments: Map<String, Any?>): Any? =
                error("该流程不应执行存储函数")
        }

        testApplication {
            application {
                install(ContentNegotiation) {
                    jackson()
                }
                routing {
                    route("/studio/api") {
                        metadataController.install(this)
                    }
                    route("/api") {
                        installOpenApiController(
                            lowcodeContractProvider = {
                                resolver.controllers().map(LowcodeRuntimeController::contract)
                            },
                            apiPrefix = ApiRoutePrefix.parse("/api"),
                        )
                        installDynamicOperations(
                            resolvers = emptyList(),
                            executor = executor,
                            httpResolvers = listOf(resolver),
                        )
                    }
                }
            }

            val openApiPath = "/api$routePath/create"
            val before = client.get("/api/v3/api-docs").json()
            assertFalse(before["paths"].has(openApiPath))

            val libraryId = client.postJson(
                "/studio/api/lowcode/library/add",
                libraryCommand(contributorId),
            ).successData().asLong()
            val featureId = client.postJson(
                "/studio/api/lowcode/library-feature/create",
                featureCommand(libraryId),
            ).successData()["id"].asLong()
            val model = modelCommand(featureId, modelCode, className, tableName, routePath)
            val validation = client.postJson(
                "/studio/api/lowcode/model/validate",
                model,
            ).successData()
            assertTrue(validation["valid"].asBoolean(), validation.toString())
            val modelId = client.postJson(
                "/studio/api/lowcode/model/add",
                model,
            ).successData().asLong()

            assertTrue(dataSource.relationExists("public.$tableName"))
            assertTrue(modelId > 0)

            val after = client.get("/api/v3/api-docs").json()
            assertTrue(after["paths"].has(openApiPath))
            assertTrue(after["paths"].has("/api$routePath/page"))

            val created = client.postJson(
                "/api$routePath/create",
                mapper.createObjectNode().put("title", "alpha"),
            ).json()
            val id = created["id"].asLong()
            assertEquals("alpha", created["title"].asString())

            val found = client.get("/api$routePath/get?id=$id").json()
            assertEquals("alpha", found["title"].asString())

            val page = client.get("/api$routePath/page?pageNo=1&pageSize=10&keyword=alp").json()
            assertEquals(1, page["list"].size())
            assertEquals("1", page["total"].asString())

            val update = mapper.createObjectNode().put("id", id).put("title", "beta")
            assertEquals(1, client.putJson("/api$routePath/update", update).json().asInt())
            assertEquals("beta", client.get("/api$routePath/get?id=$id").json()["title"].asString())

            assertTrue(client.delete("/api$routePath/delete?id=$id").json().asBoolean())
            assertEquals(0, dataSource.rowCount(tableName))
        }
    }

    private fun libraryCommand(contributorId: String): ObjectNode = mapper.readTree(
        """
        {
          "code": "$contributorId",
          "displayName": "Integration Probe",
          "version": 1,
          "status": 1,
          "spec": {
            "schemaVersion": 3,
            "description": "临时低代码集成验证",
            "contributorId": "$contributorId",
            "packagePrefix": "integration.probe",
            "scanPackage": "integration.probe",
            "dependency": null,
            "kind": "BUSINESS",
            "runtimeDependencies": [],
            "supportedIdentityModes": ["LOCAL"],
            "applicationSelectable": true,
            "dataScope": {"tenantScoped": false, "userScoped": false, "departmentScoped": false}
          }
        }
        """.trimIndent(),
    ) as ObjectNode

    private fun featureCommand(libraryId: Long): ObjectNode = mapper.readTree(
        """
        {
          "libraryId": $libraryId,
          "parentId": null,
          "featureCode": "probe",
          "name": "Probe",
          "description": "临时低代码集成验证"
        }
        """.trimIndent(),
    ) as ObjectNode

    private fun modelCommand(
        featureId: Long,
        modelCode: String,
        className: String,
        tableName: String,
        routePath: String,
    ): ObjectNode = mapper.readTree(
        """
        {
          "featureId": $featureId,
          "modelCode": "$modelCode",
          "name": "Probe Record",
          "className": "$className",
          "tableName": "$tableName",
          "modelType": "ENTITY",
          "status": 1,
          "version": 1,
          "entityConfig": {
            "sourceMode": "GENERATED",
            "baseMode": "DEFAULT",
            "baseModels": ["BASE_ENTITY"]
          },
          "routeConfig": {
            "packageName": "integration.probe",
            "qualifiedName": "integration.probe.generated.entity.$className",
            "className": "$className",
            "modelCode": "$modelCode",
            "path": "$routePath",
            "aliasPaths": [],
            "fetchPaths": [],
            "excludePaths": [],
            "authenticated": true,
            "enabledOperations": ["CREATE", "GET", "PAGE", "UPDATE", "DELETE"],
            "properties": [
              {"name": "id", "type": "integer", "format": "int64", "identifier": true, "createWritable": false, "updateWritable": false},
              {"name": "title", "type": "string", "required": true, "createWritable": true, "updateWritable": true}
            ],
            "queryFields": [
              {"propertyName": "title", "parameterName": "keyword", "operator": "KEYWORD", "type": "string", "required": false, "stateCases": []}
            ],
            "defaultOrders": [{"propertyName": "title", "direction": "ASC"}],
            "customOperations": [],
            "dtoSchemas": [],
            "agentExposure": {"operations": {}}
          },
          "remark": null,
          "fields": [{
            "orderNo": 1,
            "fieldCode": "title",
            "label": "Title",
            "kotlinType": "String",
            "dbColumn": "title",
            "required": true,
            "listVisible": true,
            "formVisible": true,
            "formControl": "INPUT",
            "serialized": false,
            "key": false,
            "createWritable": true,
            "updateWritable": true
          }],
          "queries": [{
            "orderNo": 1,
            "queryCode": "keyword",
            "label": "Keyword",
            "logic": "AND",
            "items": [{"orderNo": 1, "fieldCode": "title", "operator": "LIKE", "valueType": "SINGLE", "paramName": "keyword"}]
          }],
          "relations": []
        }
        """.trimIndent(),
    ) as ObjectNode

    private suspend fun HttpClient.postJson(path: String, body: JsonNode): HttpResponse = post(path) {
        contentType(ContentType.Application.Json)
        setBody(mapper.writeValueAsString(body))
    }

    private suspend fun HttpClient.putJson(path: String, body: JsonNode): HttpResponse = put(path) {
        contentType(ContentType.Application.Json)
        setBody(mapper.writeValueAsString(body))
    }

    private suspend fun HttpResponse.successData(): JsonNode {
        val body = json()
        assertEquals(HttpStatusCode.OK, status, body.toString())
        assertEquals(0, body["code"].asInt(), body.toString())
        return body["data"]
    }

    private suspend fun HttpResponse.json(): JsonNode = mapper.readTree(bodyAsText())
}
