package site.addzero.platform.persistence

import org.babyfish.jimmer.meta.ImmutableProp
import org.babyfish.jimmer.sql.kt.newKSqlClient
import org.babyfish.jimmer.sql.runtime.ConnectionManager
import org.babyfish.jimmer.sql.runtime.DefaultExecutor
import org.babyfish.jimmer.sql.runtime.ExecutionPurpose
import org.babyfish.jimmer.sql.runtime.Executor
import org.babyfish.jimmer.sql.runtime.JSqlClientImplementor
import org.babyfish.jimmer.sql.transaction.TxConnectionManager
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.persistence.model.ExampleTenantRecord
import site.addzero.platform.persistence.model.id
import java.lang.reflect.Proxy
import java.sql.Connection
import java.sql.PreparedStatement
import java.sql.ResultSet

class TenantFilterTest {
    @Test
    fun `数据库运行时注册租户过滤器`() {
        val sqlClient = DatabaseRuntime.createSqlClient(
            proxy<TxConnectionManager>(),
            DatabaseConfig(
                jdbcUrl = "jdbc:postgresql://localhost/example",
                username = "example",
                password = "example",
                driverClassName = "org.postgresql.Driver",
            ),
            FixedCallContextProvider(9L),
        )

        assertNotNull(sqlClient.filters.getFilter(ExampleTenantRecord::class))
    }

    @Test
    fun `当前访问租户自动进入查询条件`() {
        val executor = RecordingExecutor()
        val filter = TenantFilter(FixedCallContextProvider(9L))
        val sqlClient = newKSqlClient {
            addFilters(filter)
            setExecutor(executor)
            setConnectionManager(ConnectionManager.singleConnectionManager(TEST_CONNECTION))
        }

        sqlClient.createQuery(ExampleTenantRecord::class) {
            select(table.id)
        }.execute(TEST_CONNECTION)

        assertTrue(executor.sql.lowercase().contains("tenant_id = ?"))
        assertEquals(listOf(9L), executor.variables)

        sqlClient.findById(ExampleTenantRecord::class, 1L)

        assertTrue(executor.sql.lowercase().contains("tenant_id = ?"))
        assertTrue(executor.variables.containsAll(listOf(1L, 9L)))
    }

    @Test
    fun `按过滤器类型禁用后身份查询不再追加租户条件`() {
        val executor = RecordingExecutor()
        val sqlClient = newKSqlClient {
            addFilters(TenantFilter(FixedCallContextProvider(9L)))
            setExecutor(executor)
            setConnectionManager(ConnectionManager.singleConnectionManager(TEST_CONNECTION))
        }.filters { disableByTypes(TenantFilter::class) }

        sqlClient.createQuery(ExampleTenantRecord::class) {
            select(table.id)
        }.execute(TEST_CONNECTION)

        assertFalse(executor.sql.lowercase().contains("tenant_id"))
        assertEquals(emptyList<Any>(), executor.variables)
    }

    @Test
    fun `未指定访问租户时不添加租户条件`() {
        val executor = RecordingExecutor()
        val sqlClient = newKSqlClient {
            addFilters(TenantFilter(FixedCallContextProvider(null)))
            setExecutor(executor)
        }

        sqlClient.createQuery(ExampleTenantRecord::class) {
            select(table.id)
        }.execute(TEST_CONNECTION)

        assertFalse(executor.sql.lowercase().contains("tenant_id"))
        assertEquals(emptyList<Any>(), executor.variables)
    }
}

private class FixedCallContextProvider(
    tenantId: Long?,
) : CallContextProvider {
    override val current = CallContext(principal = null, visitTenantId = tenantId)

    override suspend fun <T> withCallContext(
        principal: LoginPrincipal?,
        visitTenantId: Long?,
        block: suspend () -> T,
    ): T = block()
}

private class RecordingExecutor : Executor {
    lateinit var sql: String
    lateinit var variables: List<Any>

    override fun <R> execute(args: Executor.Args<R>): R {
        sql = args.sql
        variables = args.variables
        return args.block.apply(TEST_PREPARED_STATEMENT, args)
    }

    override fun executeBatch(
        con: Connection,
        sql: String,
        generatedIdProp: ImmutableProp?,
        purpose: ExecutionPurpose,
        sqlClient: JSqlClientImplementor,
        constraintViolationTranslatable: Boolean,
    ): Executor.BatchContext = DefaultExecutor.INSTANCE.executeBatch(
        con,
        sql,
        generatedIdProp,
        purpose,
        sqlClient,
        constraintViolationTranslatable,
    )
}

private val TEST_CONNECTION = proxy<Connection>()
private val TEST_RESULT_SET = proxy<ResultSet>(mapOf("next" to false))
private val TEST_PREPARED_STATEMENT = proxy<PreparedStatement>(mapOf("executeQuery" to TEST_RESULT_SET))

private inline fun <reified T> proxy(results: Map<String, Any?> = emptyMap()): T =
    Proxy.newProxyInstance(T::class.java.classLoader, arrayOf(T::class.java)) { _, method, _ ->
        results[method.name] ?: primitiveDefault(method.returnType)
    } as T

private fun primitiveDefault(type: Class<*>): Any? = when (type) {
    Boolean::class.javaPrimitiveType -> false
    Byte::class.javaPrimitiveType -> 0.toByte()
    Short::class.javaPrimitiveType -> 0.toShort()
    Int::class.javaPrimitiveType -> 0
    Long::class.javaPrimitiveType -> 0L
    Float::class.javaPrimitiveType -> 0F
    Double::class.javaPrimitiveType -> 0.0
    Char::class.javaPrimitiveType -> 0.toChar()
    else -> null
}
