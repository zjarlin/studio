package site.addzero.platform.crud

import kotlinx.coroutines.runBlocking
import org.babyfish.jimmer.meta.ImmutableProp
import org.babyfish.jimmer.sql.kt.newKSqlClient
import org.babyfish.jimmer.sql.runtime.ConnectionManager
import org.babyfish.jimmer.sql.runtime.DefaultExecutor
import org.babyfish.jimmer.sql.runtime.ExecutionPurpose
import org.babyfish.jimmer.sql.runtime.Executor
import org.babyfish.jimmer.sql.runtime.JSqlClientImplementor
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.crud.entity.enums.CrudQueryOperator
import site.addzero.platform.crud.entity.model.CrudQueryField
import site.addzero.platform.crud.entity.service.impl.PersistentCrudOperations
import site.addzero.platform.persistence.Transaction
import java.lang.reflect.Proxy
import java.sql.Connection
import java.sql.PreparedStatement
import java.sql.ResultSet

/** 覆盖「外键在中间表」的单值关联按编号筛选（IoT 设备所属产品就是这种形状）。 */
class LinkedAssociationIdQueryTest {
    @Test
    fun `中间表关联的编号别名必须生成可用 SQL`() = runBlocking {
        val executor = RecordingExecutor()
        val operations = operations(
            executor,
            listOf(CrudQueryField("ownerId", "ownerId", CrudQueryOperator.EQ)),
        )

        operations.simpleList(mapOf("ownerId" to listOf("9")))

        val sql = executor.sql.single()
        println("LINKED-SQL: $sql")
        assertTrue(
            sql.lowercase().contains("linked_record_owner"),
            "中间表关联的编号条件必须落到中间表上：$sql",
        )
    }

    private fun operations(
        executor: RecordingExecutor,
        queryFields: List<CrudQueryField>,
    ): PersistentCrudOperations<LinkedQueryRecord> {
        val sqlClient = newKSqlClient {
            setExecutor(executor)
            setConnectionManager(ConnectionManager.singleConnectionManager(connection))
        }
        return PersistentCrudOperations(
            entityClass = LinkedQueryRecord::class,
            sqlClient = sqlClient,
            transaction = Transaction(proxy()),
            callContextProvider = LinkedQueryCallContextProvider,
            queryFields = queryFields,
        )
    }
}

private object LinkedQueryCallContextProvider : site.addzero.platform.core.CallContextProvider {
    override val current = site.addzero.platform.core.CallContext(principal = null)

    override suspend fun <T> withCallContext(
        principal: site.addzero.platform.core.LoginPrincipal?,
        visitTenantId: Long?,
        block: suspend () -> T,
    ): T = block()
}

private class RecordingExecutor : Executor {
    val sql = mutableListOf<String>()

    override fun <R> execute(args: Executor.Args<R>): R {
        sql += args.sql
        return args.block.apply(preparedStatement, args)
    }

    override fun executeBatch(
        con: Connection,
        sql: String,
        generatedIdProp: ImmutableProp?,
        purpose: ExecutionPurpose,
        sqlClient: JSqlClientImplementor,
        constraintViolationTranslatable: Boolean,
    ): Executor.BatchContext = DefaultExecutor.INSTANCE.executeBatch(
        con, sql, generatedIdProp, purpose, sqlClient, constraintViolationTranslatable,
    )
}

private val resultSet = proxy<ResultSet>(mapOf("next" to false))
private val preparedStatement = proxy<PreparedStatement>(mapOf("executeQuery" to resultSet))
private val connection: Connection = proxy()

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
