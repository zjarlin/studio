package site.addzero.starter.cache

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import java.nio.file.Path
import java.util.concurrent.Callable
import java.util.concurrent.Executors

class SqliteCacheStoreTest {
    @Test
    fun `SQLite 缓存迁移和重启保留值且隔离命名空间`(@TempDir directory: Path) {
        val config = config(directory)
        DatabaseRuntime.createDataSource(config).use { dataSource ->
            DatabaseRuntime.migrate(dataSource, config)
            val store = CacheStarterKoinModule().cacheStore(dataSource, config)
            assertTrue(store is SqliteCacheStore)
            store.set("captcha", "key", "first", 0)
            store.set("captcha", "key", "updated", 60)
            store.set("token", "key", "other", 0)
            assertEquals("updated", store.get("captcha", "key"))
            store.delete("captcha", "key")
            assertFalse(store.exists("captcha", "key"))
            assertEquals("other", store.get("token", "key"))
        }
        DatabaseRuntime.createDataSource(config).use { dataSource ->
            DatabaseRuntime.migrate(dataSource, config)
            assertEquals("other", SqliteCacheStore(dataSource).get("token", "key"))
        }
    }

    @Test
    fun `SQLite 缓存到期隐藏并清理而取消 TTL 保留记录`(@TempDir directory: Path) {
        val config = config(directory)
        DatabaseRuntime.createDataSource(config).use { dataSource ->
            DatabaseRuntime.migrate(dataSource, config)
            val store = SqliteCacheStore(dataSource)
            store.set("test", "expired", "value", 60)
            store.set("test", "permanent", "value", 60)
            store.expire("test", "permanent", 0)
            store.expire("test", "missing", 60)
            dataSource.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.executeUpdate("UPDATE platform_cache_entry SET expires_at = unixepoch() - 1 WHERE expires_at IS NOT NULL")
                }
            }
            assertNull(store.get("test", "expired"))
            assertEquals("value", store.get("test", "permanent"))
            assertEquals(1, store.deleteExpired())
            assertEquals(0, store.deleteExpired())
            store.expire("test", "permanent", 60)
            dataSource.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.executeQuery("SELECT expires_at > unixepoch() FROM platform_cache_entry").use { rows ->
                        assertTrue(rows.next())
                        assertTrue(rows.getBoolean(1))
                    }
                }
            }
        }
    }

    @Test
    fun `SQLite 并发计数无丢失且失败回滚保留 TTL`(@TempDir directory: Path) {
        val config = config(directory)
        DatabaseRuntime.createDataSource(config).use { dataSource ->
            DatabaseRuntime.migrate(dataSource, config)
            val store = SqliteCacheStore(dataSource)
            store.set("test", "count", "0", 600)
            val executor = Executors.newFixedThreadPool(4)
            try {
                executor.invokeAll((1..4).map {
                    Callable { repeat(25) { store.increment("test", "count", 1) } }
                }).forEach { it.get() }
            } finally {
                executor.shutdownNow()
            }
            assertEquals("100", store.get("test", "count"))
            assertEquals(98, store.increment("test", "count", -2))
            assertEquals(3, store.increment("test", "new", 3))
            dataSource.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.executeQuery("SELECT expires_at > unixepoch() FROM platform_cache_entry WHERE cache_key = 'count'").use { rows ->
                        assertTrue(rows.next())
                        assertTrue(rows.getBoolean(1))
                    }
                }
            }
            store.set("test", "bad", "not-a-number", 0)
            assertThrows(NumberFormatException::class.java) { store.increment("test", "bad", 1) }
            assertEquals("not-a-number", store.get("test", "bad"))
            store.set("test", "max", Long.MAX_VALUE.toString(), 0)
            assertThrows(ArithmeticException::class.java) { store.increment("test", "max", 1) }
            assertEquals(Long.MAX_VALUE.toString(), store.get("test", "max"))
            assertEquals(99, store.increment("test", "count", 1))
        }
    }

    @Test
    fun `SQLite 写锁被占时等待锁释放而非立即失败`(@TempDir directory: Path) {
        val config = config(directory)
        DatabaseRuntime.createDataSource(config).use { dataSource ->
            DatabaseRuntime.migrate(dataSource, config)
            val store = SqliteCacheStore(dataSource)
            store.set("test", "count", "1", 0)
            // 另一个连接持有写锁；并发的 increment 应排队等待，锁释放后成功。
            val blocker = dataSource.connection
            blocker.createStatement().use { it.execute("BEGIN IMMEDIATE") }
            blocker.createStatement().use { it.execute("UPDATE platform_cache_entry SET cache_value = cache_value") }
            val executor = Executors.newSingleThreadExecutor()
            try {
                val future = executor.submit(Callable { store.increment("test", "count", 1) })
                Thread.sleep(200)
                blocker.createStatement().use { it.execute("COMMIT") }
                blocker.close()
                assertEquals(2L, future.get(15, java.util.concurrent.TimeUnit.SECONDS))
            } finally {
                executor.shutdownNow()
            }
        }
    }

    private fun config(directory: Path) = DatabaseConfig(
        jdbcUrl = "jdbc:sqlite:${directory.resolve("cache.db")}", username = "", password = "",
        driverClassName = "org.sqlite.JDBC", maximumPoolSize = 4, minimumIdle = 0,
    )
}
