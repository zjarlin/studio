package site.addzero.starter.cache

import com.zaxxer.hikari.HikariDataSource
import site.addzero.platform.cache.KeyValueCacheStore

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

    override fun increment(namespace: String, key: String, amount: Long): Long = dataSource.connection.use { connection ->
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
