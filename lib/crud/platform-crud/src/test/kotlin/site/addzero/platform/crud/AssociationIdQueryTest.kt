package site.addzero.platform.crud

import kotlinx.coroutines.runBlocking
import org.babyfish.jimmer.meta.ImmutableProp
import org.babyfish.jimmer.sql.kt.newKSqlClient
import org.babyfish.jimmer.sql.runtime.ConnectionManager
import org.babyfish.jimmer.sql.runtime.DefaultExecutor
import org.babyfish.jimmer.sql.runtime.ExecutionPurpose
import org.babyfish.jimmer.sql.runtime.Executor
import org.babyfish.jimmer.sql.runtime.JSqlClientImplementor
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.ValidationException
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.LoginPrincipal
import site.addzero.platform.crud.entity.enums.CrudQueryOperator
import site.addzero.platform.crud.entity.model.CrudQueryField
import site.addzero.platform.crud.entity.service.impl.PersistentCrudOperations
import site.addzero.platform.persistence.Transaction
import java.lang.reflect.Proxy
import java.sql.Connection
import java.sql.PreparedStatement
import java.sql.ResultSet

class AssociationIdQueryTest {
    @Test
    fun `引用关联名称在数据库筛选且空筛选不排除无关联记录`() = runBlocking {
        val executor = AssociationQueryRecordingExecutor()
        val operations = operations(
            executor,
            listOf(CrudQueryField("primaryCategory.name", "categoryName", CrudQueryOperator.LIKE)),
        )
        operations.simpleList(mapOf("categoryName" to listOf("pump")))
        operations.simpleList(emptyMap())
        val filtered = executor.sql[0].lowercase()
        assertTrue(filtered.contains(" join "), filtered)
        assertTrue(filtered.contains(".name") && filtered.contains("like ?"), filtered)
        assertFalse(executor.sql[1].lowercase().contains(" join "), executor.sql[1])
    }

    @Test
    fun `集合字段路径不能放大分页记录数`() {
        val operations = operations(
            AssociationQueryRecordingExecutor(),
            listOf(CrudQueryField("categories.name", "name", CrudQueryOperator.LIKE)),
        )
        assertThrows(ValidationException::class.java) {
            runBlocking { operations.simpleList(mapOf("name" to listOf("pump"))) }
        }
    }

    @Test
    fun `瞬态属性与不存在的字段必须显式报错而不是静默丢弃过滤条件`() {
        val transientOperations = operations(
            AssociationQueryRecordingExecutor(),
            listOf(CrudQueryField("displayLabel", "displayLabel", CrudQueryOperator.EQ)),
        )
        val transientError = assertThrows(ValidationException::class.java) {
            runBlocking { transientOperations.simpleList(mapOf("displayLabel" to listOf("record-1"))) }
        }
        assertTrue(transientError.message.contains("瞬态属性"), transientError.message)

        val missingOperations = operations(
            AssociationQueryRecordingExecutor(),
            listOf(CrudQueryField("noSuchField", "noSuchField", CrudQueryOperator.EQ)),
        )
        val missingError = assertThrows(ValidationException::class.java) {
            runBlocking { missingOperations.simpleList(mapOf("noSuchField" to listOf("1"))) }
        }
        assertTrue(missingError.message.contains("不存在"), missingError.message)
    }

    @Test
    fun `关联编号别名可作为等值条件下推`() = runBlocking {
        val executor = AssociationQueryRecordingExecutor()
        val operations = operations(
            executor,
            listOf(CrudQueryField("primaryCategoryId", "categoryId", CrudQueryOperator.EQ)),
        )

        operations.simpleList(mapOf("categoryId" to listOf("9")))

        val sql = executor.sql.single().lowercase()
        assertTrue(sql.contains("record.primary_category_id = ?") || sql.contains("= ?"), sql)
    }

    @Test
    fun `collection association id filters use implicit exists for equality and inclusion`() = runBlocking {
        val executor = AssociationQueryRecordingExecutor()
        val operations = operations(
            executor,
            listOf(
                CrudQueryField("categoryIds", "categoryId", CrudQueryOperator.EQ),
                CrudQueryField("categoryIds", "categoryIds", CrudQueryOperator.IN),
            ),
        )

        operations.simpleList(mapOf("categoryId" to listOf("7")))
        operations.simpleList(mapOf("categoryIds" to listOf("7", "8")))

        assertAssociationExists(executor.sql[0], "= ?")
        assertAssociationExists(executor.sql[1], "in (?, ?)")
    }

    @Test
    fun `collection association id filters reject unsupported operators`() {
        val operations = operations(
            AssociationQueryRecordingExecutor(),
            listOf(CrudQueryField("categoryIds", "categoryId", CrudQueryOperator.LIKE)),
        )

        val exception = assertThrows(IllegalArgumentException::class.java) {
            runBlocking {
                operations.simpleList(mapOf("categoryId" to listOf("7")))
            }
        }

        assertTrue(exception.message.orEmpty().contains("仅支持 EQ 和 IN"), exception.message)
    }

    private fun operations(
        executor: AssociationQueryRecordingExecutor,
        queryFields: List<CrudQueryField>,
    ): PersistentCrudOperations<AssociationQueryRecord> {
        val sqlClient = newKSqlClient {
            setExecutor(executor)
            setConnectionManager(ConnectionManager.singleConnectionManager(ASSOCIATION_QUERY_CONNECTION))
        }
        return PersistentCrudOperations(
            entityClass = AssociationQueryRecord::class,
            sqlClient = sqlClient,
            transaction = Transaction(associationQueryProxy()),
            callContextProvider = AssociationQueryCallContextProvider,
            queryFields = queryFields,
        )
    }

    private fun assertAssociationExists(sql: String, idPredicate: String) {
        val normalized = sql.lowercase()
        assertFalse(normalized.substringBefore(" where exists").contains(" join "), sql)
        assertTrue(normalized.contains("where exists(select 1"), sql)
        assertTrue(normalized.contains("record_category_mapping"), sql)
        assertTrue(Regex("\\.id ${Regex.escape(idPredicate)}").containsMatchIn(normalized), sql)
    }
}

private object AssociationQueryCallContextProvider : CallContextProvider {
    override val current = CallContext(principal = null)

    override suspend fun <T> withCallContext(
        principal: LoginPrincipal?,
        visitTenantId: Long?,
        block: suspend () -> T,
    ): T = block()
}

private class AssociationQueryRecordingExecutor : Executor {
    val sql = mutableListOf<String>()

    override fun <R> execute(args: Executor.Args<R>): R {
        sql += args.sql
        return args.block.apply(ASSOCIATION_QUERY_PREPARED_STATEMENT, args)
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

private val ASSOCIATION_QUERY_RESULT_SET = associationQueryProxy<ResultSet>(mapOf("next" to false))
private val ASSOCIATION_QUERY_PREPARED_STATEMENT =
    associationQueryProxy<PreparedStatement>(mapOf("executeQuery" to ASSOCIATION_QUERY_RESULT_SET))
private val ASSOCIATION_QUERY_CONNECTION = associationQueryProxy<Connection>()

private inline fun <reified T> associationQueryProxy(results: Map<String, Any?> = emptyMap()): T =
    Proxy.newProxyInstance(T::class.java.classLoader, arrayOf(T::class.java)) { _, method, _ ->
        results[method.name] ?: associationQueryPrimitiveDefault(method.returnType)
    } as T

private fun associationQueryPrimitiveDefault(type: Class<*>): Any? = when (type) {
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
