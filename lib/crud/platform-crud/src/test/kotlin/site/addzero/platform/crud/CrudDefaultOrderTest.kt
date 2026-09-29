package site.addzero.platform.crud

import kotlinx.coroutines.runBlocking
import org.babyfish.jimmer.meta.ImmutableProp
import org.babyfish.jimmer.sql.Entity
import org.babyfish.jimmer.sql.Id
import org.babyfish.jimmer.sql.kt.newKSqlClient
import org.babyfish.jimmer.sql.runtime.DefaultExecutor
import org.babyfish.jimmer.sql.runtime.ExecutionPurpose
import org.babyfish.jimmer.sql.runtime.Executor
import org.babyfish.jimmer.sql.runtime.JSqlClientImplementor
import org.babyfish.jimmer.sql.runtime.ConnectionManager
import org.babyfish.jimmer.sql.transaction.TxConnectionManager
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.crud.entity.enums.CrudOrderDirection
import site.addzero.platform.crud.entity.model.CrudOrder
import site.addzero.platform.crud.entity.service.impl.PersistentCrudOperations
import site.addzero.platform.persistence.Transaction
import java.lang.reflect.Proxy
import java.sql.Connection
import java.sql.PreparedStatement
import java.sql.ResultSet

class CrudDefaultOrderTest {
    @Test
    fun `page applies configured orders in declaration order`() = runBlocking {
        val executor = OrderRecordingExecutor()
        val sqlClient = newKSqlClient {
            setExecutor(executor)
            setConnectionManager(ConnectionManager.singleConnectionManager(TEST_CONNECTION))
        }
        val operations = PersistentCrudOperations(
            entityClass = OrderedRecord::class,
            sqlClient = sqlClient,
            transaction = Transaction(proxy()),
            callContextProvider = EmptyCallContextProvider,
            defaultOrders = listOf(
                CrudOrder("sortOrder", CrudOrderDirection.ASC),
                CrudOrder("id", CrudOrderDirection.DESC),
            ),
        )

        operations.page(pageNo = 1, pageSize = -1, conditions = emptyMap())

        assertTrue(
            Regex("order by .*sort_order asc, .*id desc").containsMatchIn(executor.sql.lowercase()),
            executor.sql,
        )
    }
}

@Entity
interface OrderedRecord {
    @Id
    val id: Long

    val sortOrder: Int
}

private object EmptyCallContextProvider : CallContextProvider {
    override val current = CallContext(principal = null)

    override suspend fun <T> withCallContext(
        principal: LoginPrincipal?,
        visitTenantId: Long?,
        block: suspend () -> T,
    ): T = block()
}

private class OrderRecordingExecutor : Executor {
    lateinit var sql: String

    override fun <R> execute(args: Executor.Args<R>): R {
        sql = args.sql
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

private val TEST_RESULT_SET = proxy<ResultSet>(mapOf("next" to false))
private val TEST_PREPARED_STATEMENT = proxy<PreparedStatement>(mapOf("executeQuery" to TEST_RESULT_SET))
private val TEST_CONNECTION = proxy<Connection>()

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
