package site.addzero.starter.cache

import com.zaxxer.hikari.HikariDataSource
import org.koin.core.annotation.Single
import site.addzero.platform.cache.KeyValueCacheStore

/** PostgreSQL 中带过期时间的字符串缓存。 */
@Single
class PostgresCacheStore(
    private val dataSource: HikariDataSource,
) : KeyValueCacheStore {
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

    override fun get(namespace: String, key: String): String? {
        dataSource.connection.use { connection ->
            connection.prepareStatement(GET_SQL).use { statement ->
                statement.setString(1, namespace)
                statement.setString(2, key)
                statement.executeQuery().use { result ->
                    return if (result.next()) result.getString(1) else null
                }
            }
        }
    }

    override fun exists(namespace: String, key: String): Boolean = get(namespace, key) != null

    override fun delete(namespace: String, key: String) {
        dataSource.connection.use { connection ->
            connection.prepareStatement(DELETE_SQL).use { statement ->
                statement.setString(1, namespace)
                statement.setString(2, key)
                statement.executeUpdate()
            }
        }
    }

    override fun increment(namespace: String, key: String, amount: Long): Long {
        dataSource.connection.use { connection ->
            connection.prepareStatement(INCREMENT_SQL).use { statement ->
                statement.setString(1, namespace)
                statement.setString(2, key)
                statement.setLong(3, amount)
                statement.executeQuery().use { result ->
                    check(result.next()) { "PostgreSQL 缓存计数失败: $namespace/$key" }
                    return result.getLong(1)
                }
            }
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
        connection.prepareStatement(DELETE_EXPIRED_SQL).use { statement ->
            statement.executeUpdate()
        }
    }
}

private const val UPSERT_SQL = """
    INSERT INTO platform_cache_entry(namespace, cache_key, cache_value, expires_at)
    VALUES (?, ?, ?, CASE WHEN ? > 0 THEN CURRENT_TIMESTAMP + (? * INTERVAL '1 second') ELSE NULL END)
    ON CONFLICT (namespace, cache_key) DO UPDATE
    SET cache_value = EXCLUDED.cache_value,
        expires_at = EXCLUDED.expires_at
"""

private const val GET_SQL = """
    SELECT cache_value
    FROM platform_cache_entry
    WHERE namespace = ?
      AND cache_key = ?
      AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)
"""

private const val DELETE_SQL = """
    DELETE FROM platform_cache_entry
    WHERE namespace = ? AND cache_key = ?
"""

private const val INCREMENT_SQL = """
    INSERT INTO platform_cache_entry(namespace, cache_key, cache_value, expires_at)
    VALUES (?, ?, ?::text, NULL)
    ON CONFLICT (namespace, cache_key) DO UPDATE
    SET cache_value = (platform_cache_entry.cache_value::bigint + EXCLUDED.cache_value::bigint)::text
    RETURNING cache_value::bigint
"""

private const val EXPIRE_SQL = """
    UPDATE platform_cache_entry
    SET expires_at = CASE WHEN ? > 0 THEN CURRENT_TIMESTAMP + (? * INTERVAL '1 second') ELSE NULL END
    WHERE namespace = ? AND cache_key = ?
"""

private const val DELETE_EXPIRED_SQL = """
    DELETE FROM platform_cache_entry
    WHERE expires_at IS NOT NULL AND expires_at <= CURRENT_TIMESTAMP
"""
