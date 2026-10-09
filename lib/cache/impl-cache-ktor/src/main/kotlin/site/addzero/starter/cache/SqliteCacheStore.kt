package site.addzero.starter.cache

import com.zaxxer.hikari.HikariDataSource
import site.addzero.platform.cache.KeyValueCacheStore
import java.sql.SQLException

/** SQLite 文件库缓存，过期时间使用数据库时钟的 Unix 秒。 */
class SqliteCacheStore(private val dataSource: HikariDataSource) : KeyValueCacheStore {
    override fun set(namespace: String, key: String, value: String, expiresInSeconds: Long) {
        dataSource.connection.use { connection ->
            connection.prepareStatement(UPSERT_SQL).use { statement ->
                statement.setString(1, namespace)
                statement.setString(2, key)
                statement.setString(3, value)
                statement.setLong(4, expiresInSeconds)
                statement.setLong(5, expiresInSeconds)
                statement.executeUpdate()
            }
        }
    }

    override fun get(namespace: String, key: String): String? = dataSource.connection.use { connection ->
        connection.prepareStatement(GET_SQL).use { statement ->
            statement.setString(1, namespace)
            statement.setString(2, key)
            statement.executeQuery().use { result -> if (result.next()) result.getString(1) else null }
        }
    }

    override fun exists(namespace: String, key: String): Boolean = get(namespace, key) != null

    override fun delete(namespace: String, key: String) {
        dataSource.connection.use { connection ->
            connection.prepareStatement("DELETE FROM platform_cache_entry WHERE namespace = ? AND cache_key = ?").use { statement ->
                statement.setString(1, namespace)
                statement.setString(2, key)
                statement.executeUpdate()
            }
        }
    }

    override fun increment(namespace: String, key: String, amount: Long): Long {
        // SQLite 在并发写入时可能瞬时返回 SQLITE_BUSY（database is locked）。共享构建机上
        // 多进程争用会超过 busy_timeout，这里对「瞬时锁」做有限重试，保证并发计数不丢失。
        // 取值解析（NumberFormatException）与溢出（ArithmeticException）不是瞬时错误，直接抛出。
        var attempt = 0
        while (true) {
            try {
                return incrementOnce(namespace, key, amount)
            } catch (error: SQLException) {
                if (attempt >= MAX_LOCK_RETRIES || !isTransientLock(error)) throw error
                attempt += 1
                Thread.sleep(LOCK_RETRY_BACKOFF_MILLIS * attempt)
            }
        }
    }

    private fun incrementOnce(namespace: String, key: String, amount: Long): Long = dataSource.connection.use { connection ->
        // 共享构建机上 SQLite 写锁争用可能超过连接池默认的 busy_timeout（5s）。这里为本次
        // 事务显式放宽等待上限：写入会排队等待而不是直接报 SQLITE_BUSY。
        connection.createStatement().use { it.execute("PRAGMA busy_timeout = $INCREMENT_BUSY_TIMEOUT_MILLIS") }
        // 在读取前取得写锁，避免连接池中的并发读改写丢失计数。显式提交/回滚释放写锁。
        connection.createStatement().use { it.execute("BEGIN IMMEDIATE") }
        try {
            val previous = connection.prepareStatement("SELECT cache_value FROM platform_cache_entry WHERE namespace = ? AND cache_key = ?").use { statement ->
                statement.setString(1, namespace)
                statement.setString(2, key)
                statement.executeQuery().use { result -> if (result.next()) result.getString(1).toLong() else 0L }
            }
            val value = Math.addExact(previous, amount)
            connection.prepareStatement(INCREMENT_SQL).use { statement ->
                statement.setString(1, namespace)
                statement.setString(2, key)
                statement.setString(3, value.toString())
                statement.executeUpdate()
            }
            connection.createStatement().use { it.execute("COMMIT") }
            value
        } catch (error: Throwable) {
            try {
                connection.createStatement().use { it.execute("ROLLBACK") }
            } catch (rollbackError: Exception) {
                error.addSuppressed(rollbackError)
            }
            throw error
        }
    }

    override fun expire(namespace: String, key: String, expiresInSeconds: Long) {
        dataSource.connection.use { connection ->
            connection.prepareStatement(EXPIRE_SQL).use { statement ->
                statement.setLong(1, expiresInSeconds)
                statement.setLong(2, expiresInSeconds)
                statement.setString(3, namespace)
                statement.setString(4, key)
                statement.executeUpdate()
            }
        }
    }

    override fun deleteExpired(): Int = dataSource.connection.use { connection ->
        connection.prepareStatement("DELETE FROM platform_cache_entry WHERE expires_at <= unixepoch()").use { it.executeUpdate() }
    }
}

private const val INCREMENT_BUSY_TIMEOUT_MILLIS = 15000L
private const val MAX_LOCK_RETRIES = 8
private const val LOCK_RETRY_BACKOFF_MILLIS = 25L

/** 判定是否为 SQLite 的瞬时写锁冲突（SQLITE_BUSY / SQLITE_LOCKED），可安全重试。 */
private fun isTransientLock(error: SQLException): Boolean {
    val message = error.message?.lowercase() ?: return false
    return message.contains("database is locked") || message.contains("database table is locked") || message.contains("sqlite_busy")
}

private const val UPSERT_SQL = """
    INSERT INTO platform_cache_entry(namespace, cache_key, cache_value, expires_at)
    VALUES (?, ?, ?, CASE WHEN ? > 0 THEN unixepoch() + ? ELSE NULL END)
    ON CONFLICT (namespace, cache_key) DO UPDATE
    SET cache_value = EXCLUDED.cache_value, expires_at = EXCLUDED.expires_at
"""

private const val GET_SQL = """
    SELECT cache_value FROM platform_cache_entry
    WHERE namespace = ? AND cache_key = ? AND (expires_at IS NULL OR expires_at > unixepoch())
"""

private const val INCREMENT_SQL = """
    INSERT INTO platform_cache_entry(namespace, cache_key, cache_value, expires_at)
    VALUES (?, ?, ?, NULL)
    ON CONFLICT (namespace, cache_key) DO UPDATE SET cache_value = EXCLUDED.cache_value
"""

private const val EXPIRE_SQL = """
    UPDATE platform_cache_entry
    SET expires_at = CASE WHEN ? > 0 THEN unixepoch() + ? ELSE NULL END
    WHERE namespace = ? AND cache_key = ?
"""
