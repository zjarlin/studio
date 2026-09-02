package site.addzero.starter.studio

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.lowcode.generator.LowcodeFieldMeta
import site.addzero.platform.lowcode.generator.LowcodeHttpMethod
import site.addzero.platform.lowcode.generator.LowcodeEnumStorage
import site.addzero.platform.lowcode.generator.LowcodeModelKind
import site.addzero.platform.lowcode.generator.LowcodeModelMeta
import site.addzero.platform.lowcode.generator.LsiLowcodeOrder
import site.addzero.platform.lowcode.generator.LsiLowcodeOrderDirection
import site.addzero.platform.lowcode.generator.LsiLowcodeQueryField
import site.addzero.platform.lowcode.generator.LsiLowcodeRoute
import site.addzero.platform.web.platformObjectMapper
import java.util.UUID

class DynamicCrudTest {
    @Test
    fun `matches only enabled metadata CRUD paths`() {
        val model = metadataModel()

        val page = model.matchDynamicCrud(LowcodeHttpMethod.GET, "/notes/page")
        val alias = model.matchDynamicCrud(LowcodeHttpMethod.GET, "/memo/simple-list")

        assertEquals(DynamicCrudOperation.PAGE, page?.operation)
        assertEquals(DynamicCrudOperation.SIMPLE_LIST, alias?.operation)
        assertNull(model.matchDynamicCrud(LowcodeHttpMethod.DELETE, "/notes/delete"))
    }

    @Test
    fun `exposes database CRUD models as metadata only controllers`() {
        val controller = dynamicCrudMetadataControllers(listOf(metadataModel())).single()

        assertEquals("/notes", controller.routeKey)
        assertEquals(setOf("CREATE", "PAGE", "SIMPLE_LIST"), controller.contract.enabledOperations)
        assertFalse(controller.installsRuntimeRoutes)
    }

    @Test
    fun `builds scoped query from declared fields and orders`() {
        val model = recordModel()
        val query = model.query(
            parameters = mapOf("keyword" to listOf("alpha"), "status" to listOf("1")),
            tenantId = 7,
        )

        assertEquals(listOf(7L, 1, "%alpha%"), query.where.values)
        assertEquals(" ORDER BY \"title\" ASC", query.orderSql)
        assertEquals(true, query.where.sql.contains("\"tenant_id\" = ?"))
        assertEquals(true, query.where.sql.contains("\"deleted\" = 0"))
        assertEquals(true, query.where.sql.contains("\"title\" ILIKE ?"))
    }

    @Test
    fun `uses physical delete only without logical delete metadata`() {
        val physical = recordModel().copy(
            columns = recordModel().columns.filterNot { column -> column.propertyName == "deleted" },
        )
        val logical = recordModel()

        assertEquals(emptyList<String>(), physical.deleteMutation(9).assignments)
        assertEquals(1, logical.deleteMutation(9).values.first())
    }

    @Test
    fun `uses enum database storage declared by metadata`() {
        val enumField = field(3, "priority", "priority", "example.Priority").copy(
            enumStorage = LowcodeEnumStorage.ORDINAL,
        )
        val model = metadataModel().copy(fields = metadataModel().fields + enumField).toDynamicCrudModel()

        assertEquals("Int", model.columnsByProperty.getValue("priority").kotlinType)
    }

    @Test
    fun `executes scalar CRUD against PostgreSQL`() {
        val jdbcUrl = System.getenv("CODE_STUDIO_TEST_DB_JDBC_URL")
        val username = System.getenv("CODE_STUDIO_TEST_DB_USERNAME")
        val password = System.getenv("CODE_STUDIO_TEST_DB_PASSWORD")
        assumeTrue(!jdbcUrl.isNullOrBlank(), "未配置 PostgreSQL 集成测试数据源")
        assumeTrue(!username.isNullOrBlank(), "未配置 PostgreSQL 集成测试用户")
        assumeTrue(password != null, "未配置 PostgreSQL 集成测试密码")
        val tableName = "dynamic_crud_${UUID.randomUUID().toString().replace("-", "").take(12)}"
        val config = HikariConfig().apply {
            this.jdbcUrl = jdbcUrl
            this.username = username
            this.password = password
            maximumPoolSize = 2
        }
        HikariDataSource(config).use { dataSource ->
            dataSource.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.execute(
                        """
                        CREATE TABLE public."$tableName" (
                            id BIGINT PRIMARY KEY,
                            create_time TIMESTAMP NOT NULL,
                            update_time TIMESTAMP,
                            tenant_id BIGINT,
                            deleted INTEGER NOT NULL,
                            version INTEGER NOT NULL,
                            status INTEGER,
                            title TEXT NOT NULL
                        )
                        """.trimIndent(),
                    )
                }
            }
            try {
                val model = recordModel(tableName)
                val store = DynamicRecordStore(dataSource, FixedCallContextProvider(), platformObjectMapper())
                runBlocking {
                    val created = store.create(model, platformObjectMapper().createObjectNode().put("title", "alpha"))
                    val id = created.getValue("id") as Long
                    assertEquals(7L, created["tenantId"])

                    val page = store.page(model, 1, 10, mapOf("keyword" to listOf("alp")))
                    assertEquals(1L, page.total)

                    val update = platformObjectMapper().createObjectNode().put("id", id).put("title", "beta")
                    assertEquals(1, store.update(model, update))
                    assertEquals("beta", store.find(model, id)?.get("title"))

                    val upsertId = id + 1
                    val upsert = platformObjectMapper().createObjectNode().put("id", upsertId).put("title", "upsert")
                    assertEquals(upsertId, store.upsert(model, upsert)["id"])

                    assertEquals(true, store.delete(model, id))
                    assertNull(store.find(model, id))
                }
            } finally {
                dataSource.connection.use { connection ->
                    connection.createStatement().use { statement -> statement.execute("DROP TABLE public.\"$tableName\"") }
                }
            }
        }
    }
}

private fun metadataModel(): LowcodeModelMeta = LowcodeModelMeta(
    id = 1,
    modelCode = "note",
    name = "Note",
    packageName = "example.note",
    className = "Note",
    tableName = "note",
    kind = LowcodeModelKind.ENTITY,
    status = 1,
    version = 1,
    routeConfig = LsiLowcodeRoute(
        packageName = "example.note",
        qualifiedName = "example.note.generated.entity.Note",
        className = "Note",
        description = null,
        path = "/notes",
        aliasPaths = listOf("/memo"),
        enabledOperations = setOf("CREATE", "PAGE", "SIMPLE_LIST"),
        properties = emptyList(),
        queryFields = listOf(
            LsiLowcodeQueryField("title", "keyword", "KEYWORD", "string", null),
            LsiLowcodeQueryField("status", "status", "EQ", "integer", null),
        ),
        defaultOrders = listOf(LsiLowcodeOrder("title", LsiLowcodeOrderDirection.ASC)),
    ),
    fields = listOf(
        field(1, "title", "title", "String"),
        field(2, "status", "status", "Int"),
    ),
    queries = emptyList(),
    relations = emptyList(),
)

private fun field(id: Long, name: String, column: String, type: String) = LowcodeFieldMeta(
    id = id,
    modelId = 1,
    orderNo = id.toInt(),
    fieldCode = name,
    label = name,
    kotlinType = type,
    dbColumn = column,
    required = true,
    listVisible = true,
    formVisible = true,
    formControl = "INPUT",
    dictCode = null,
    defaultValue = null,
    remark = null,
)

private fun recordModel(tableName: String = "dynamic_record"): DynamicCrudModel {
    val columns = listOf(
        DynamicColumn("id", "id", "Long", true, false, false),
        DynamicColumn("createTime", "create_time", "LocalDateTime", true, false, false),
        DynamicColumn("updateTime", "update_time", "LocalDateTime", false, false, false),
        DynamicColumn("tenantId", "tenant_id", "Long", false, true, true),
        DynamicColumn("deleted", "deleted", "Int", true, true, true, defaultValue = "0"),
        DynamicColumn("version", "version", "Int", true, true, true),
        DynamicColumn("status", "status", "Int", false, true, true),
        DynamicColumn("title", "title", "String", true, true, true),
    )
    return DynamicCrudModel(
        modelCode = "dynamicRecord",
        tableName = tableName,
        columns = columns,
        idColumn = columns.first(),
        queryFields = listOf(
            DynamicQueryField("title", "keyword", "KEYWORD", null, false),
            DynamicQueryField("status", "status", "EQ", null, false),
        ),
        orders = listOf(DynamicOrder("title", ascending = true)),
    )
}

private class FixedCallContextProvider : CallContextProvider {
    override val current = CallContext(
        principal = LoginPrincipal(
            userId = 9,
            userType = 1,
            tenantId = 7,
            permissions = emptySet(),
            roles = emptySet(),
        ),
    )

    override suspend fun <T> withCallContext(
        principal: LoginPrincipal?,
        visitTenantId: Long?,
        block: suspend () -> T,
    ): T = block()
}
