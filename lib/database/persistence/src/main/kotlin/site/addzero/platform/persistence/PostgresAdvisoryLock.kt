package site.addzero.platform.persistence

import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import javax.sql.DataSource

/**
 * 跨实例互斥执行单实例任务：拿到锁执行并返回结果，未拿到锁返回 null。
 *
 * PostgreSQL 用 advisory lock 实现跨进程互斥；单文件 SQLite 等单实例运行环境用进程内锁实现。
 */
interface DatabaseLock {
    suspend fun <T> tryExecute(key: String, block: suspend () -> T): T?
}

/** 使用 PostgreSQL 会话级 advisory lock 执行单实例任务。 */
class PostgresAdvisoryLock(
    private val dataSource: DataSource,
    private val dispatcher: CoroutineDispatcher = Dispatchers.IO,
) : DatabaseLock {
    override suspend fun <T> tryExecute(key: String, block: suspend () -> T): T? = withContext(dispatcher) {
        dataSource.connection.use { connection ->
            val acquired = connection.prepareStatement(TRY_LOCK_SQL).use { statement ->
                statement.setString(1, key)
                statement.executeQuery().use { result ->
                    check(result.next()) { "PostgreSQL advisory lock 未返回结果: $key" }
                    result.getBoolean(1)
                }
            }
            if (!acquired) {
                return@withContext null
            }
            try {
                block()
            } finally {
                connection.prepareStatement(UNLOCK_SQL).use { statement ->
                    statement.setString(1, key)
                    statement.execute()
                }
            }
        }
    }
}

private const val TRY_LOCK_SQL = "SELECT pg_try_advisory_lock(hashtextextended(?, 0))"
private const val UNLOCK_SQL = "SELECT pg_advisory_unlock(hashtextextended(?, 0))"
