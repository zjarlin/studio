package site.addzero.platform.persistence

import org.babyfish.jimmer.sql.dialect.SQLiteDialect
import org.babyfish.jimmer.sql.transaction.TxConnectionManager
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertThrows
import org.flywaydb.core.api.FlywayException
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.platform.core.CallContext
import site.addzero.platform.core.CallContextProvider
import site.addzero.platform.core.LoginPrincipal
import java.lang.reflect.Proxy
import java.nio.file.Path
import java.nio.file.Files

class SQLiteRuntimeTest {
    @Test
    fun `SQLite 版本升级保留已有数据且失败的 DDL 事务回滚`(@TempDir directory: Path) {
        val migrations = Files.createDirectory(directory.resolve("migrations"))
        Files.writeString(
            migrations.resolve("V1__baseline.sql"),
            "CREATE TABLE probe (id INTEGER PRIMARY KEY, marker TEXT NOT NULL); INSERT INTO probe VALUES (1, 'original');",
        )
        val config = sqliteMigrationConfig(directory).copy(migrationLocations = listOf("filesystem:$migrations"))
        DatabaseRuntime.createDataSource(config).use { DatabaseRuntime.migrate(it, config) }
        Files.writeString(migrations.resolve("V2__add_note.sql"), "ALTER TABLE probe ADD COLUMN note TEXT NOT NULL DEFAULT 'upgraded';")
        DatabaseRuntime.createDataSource(config).use { dataSource ->
            DatabaseRuntime.migrate(dataSource, config)
            dataSource.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.executeQuery("SELECT marker, note FROM probe WHERE id = 1").use { rows ->
                        assertTrue(rows.next())
                        assertEquals("original", rows.getString("marker"))
                        assertEquals("upgraded", rows.getString("note"))
                    }
                }
            }
        }
        Files.writeString(
            migrations.resolve("V3__broken.sql"),
            "ALTER TABLE probe ADD COLUMN partial_change TEXT; INSERT INTO missing_table VALUES (1);",
        )
        DatabaseRuntime.createDataSource(config).use { dataSource ->
            assertThrows(FlywayException::class.java) { DatabaseRuntime.migrate(dataSource, config) }
            dataSource.connection.use { connection ->
                connection.metaData.getColumns(null, null, "probe", "partial_change").use { rows ->
                    assertFalse(rows.next())
                }
                connection.createStatement().use { statement ->
                    statement.executeQuery("SELECT marker, note FROM probe WHERE id = 1").use { rows ->
                        assertTrue(rows.next())
                        assertEquals("original", rows.getString("marker"))
                        assertEquals("upgraded", rows.getString("note"))
                    }
                    statement.executeQuery("SELECT COUNT(*) FROM flyway_schema_history").use { rows ->
                        assertTrue(rows.next())
                        assertEquals(2, rows.getInt(1))
                    }
                }
            }
        }
    }

    @Test
    fun `SQLite 缺少专用迁移时拒绝启动`(@TempDir directory: Path) {
        val config = sqliteConfig(directory).copy(migrationsEnabled = true)
        DatabaseRuntime.createDataSource(config).use { dataSource ->
            assertThrows(FlywayException::class.java) { DatabaseRuntime.migrate(dataSource, config) }
        }
    }

    @Test
    fun `SQLite 每个连接启用外键校验和忙等待`(@TempDir directory: Path) {
        val config = sqliteConfig(directory).copy(maximumPoolSize = 2)
        DatabaseRuntime.createDataSource(config).use { dataSource ->
            dataSource.connection.use { first ->
                dataSource.connection.use { second ->
                    listOf(first, second).forEach { connection ->
                        connection.createStatement().use { statement ->
                            statement.executeQuery("PRAGMA foreign_keys").use { rows ->
                                assertTrue(rows.next())
                                assertEquals(1, rows.getInt(1))
                            }
                            statement.executeQuery("PRAGMA busy_timeout").use { rows ->
                                assertTrue(rows.next())
                                assertEquals(5000, rows.getInt(1))
                            }
                        }
                    }
                }
            }
        }
    }

    @Test
    fun `SQLite 数据源可建连接并完成建表读写`(@TempDir directory: Path) {
        val config = sqliteConfig(directory)

        DatabaseRuntime.createDataSource(config).use { dataSource ->
            dataSource.connection.use { connection ->
                assertEquals(null, connection.schema)
                connection.createStatement().use { statement ->
                    statement.execute("CREATE TABLE probe (marker TEXT PRIMARY KEY)")
                    statement.execute("INSERT INTO probe VALUES ('sqlite-ok')")
                }
            }
            dataSource.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.executeQuery("SELECT marker FROM probe").use { rows ->
                        assertTrue(rows.next())
                        assertEquals("sqlite-ok", rows.getString(1))
                    }
                }
            }
        }
    }

    @Test
    fun `SQLite 上 Flyway 迁移可执行且不要求 schema`(@TempDir directory: Path) {
        val config = sqliteMigrationConfig(directory)

        DatabaseRuntime.createDataSource(config).use { dataSource ->
            DatabaseRuntime.migrate(dataSource, config)
            dataSource.connection.use { connection ->
                assertEquals(null, connection.schema)
                connection.createStatement().use { statement ->
                    statement.executeQuery("SELECT marker FROM probe WHERE id = 1").use { rows ->
                        assertTrue(rows.next())
                        assertEquals("flyway-sqlite", rows.getString(1))
                    }
                }
                connection.createStatement().use { statement ->
                    statement.executeQuery(
                        "SELECT COUNT(*) FROM flyway_schema_history WHERE success = 1",
                    ).use { rows ->
                        assertTrue(rows.next())
                        assertEquals(2, rows.getInt(1))
                    }
                }
            }
        }
    }

    /**
     * 回归：Flyway 13 的 ignoreMigrationPatterns 是「覆盖」而不是「追加」。
     * 只传 "*:missing" 会丢掉默认的 "*:future"，于是「数据库已应用、当前制品不再携带」的迁移
     * 会被报成校验失败，导致后端启动即退出（线上 2026-11-07 502 事故）。
     */
    @Test
    fun `开启忽略缺失迁移后仍兼容数据库中更新的历史`(@TempDir directory: Path) {
        val migrations = Files.createDirectory(directory.resolve("migrations"))
        Files.writeString(migrations.resolve("V1__baseline.sql"), "CREATE TABLE probe_ignore (id INTEGER PRIMARY KEY);")
        val config = sqliteMigrationConfig(directory).copy(
            migrationLocations = listOf("filesystem:$migrations"),
            migrationIgnoreMissing = true,
        )
        // 先应用两条迁移，模拟「本地构建产物比线上制品多一版」。
        Files.writeString(migrations.resolve("V2__newer.sql"), "CREATE TABLE probe_newer (id INTEGER PRIMARY KEY);")
        DatabaseRuntime.createDataSource(config).use { DatabaseRuntime.migrate(it, config) }
        // 再退回到只携带 V1 的制品：V2 在库中已应用但本地缺失，开启忽略后必须能启动。
        Files.delete(migrations.resolve("V2__newer.sql"))
        DatabaseRuntime.createDataSource(config).use { dataSource -> DatabaseRuntime.migrate(dataSource, config) }
    }

    @Test
    fun `开启忽略缺失迁移后仍拦截已应用迁移的内容改动`(@TempDir directory: Path) {
        val migrations = Files.createDirectory(directory.resolve("migrations"))
        val migration = migrations.resolve("V1__baseline.sql")
        Files.writeString(migration, "CREATE TABLE probe_checksum (id INTEGER PRIMARY KEY);")
        val config = sqliteMigrationConfig(directory).copy(
            migrationLocations = listOf("filesystem:$migrations"),
            migrationIgnoreMissing = true,
        )
        DatabaseRuntime.createDataSource(config).use { DatabaseRuntime.migrate(it, config) }
        Files.writeString(migration, "CREATE TABLE probe_checksum (id INTEGER PRIMARY KEY, extra TEXT);")
        DatabaseRuntime.createDataSource(config).use { dataSource ->
            assertThrows(FlywayException::class.java) { DatabaseRuntime.migrate(dataSource, config) }
        }
    }

    @Test
    fun `SQLite JDBC URL 解析为 SQLite 方言且保留默认 schema 配置`() {
        val config = sqliteConfig(Path.of(System.getProperty("java.io.tmpdir")))
        val sqlClient = DatabaseRuntime.createSqlClient(
            proxy<TxConnectionManager>(),
            config,
            NoopCallContextProvider,
        )

        assertTrue(sqlClient.javaClient.dialect is SQLiteDialect)
        assertEquals(DatabaseConfig.DEFAULT_SCHEMA, config.schema)
    }
}

private fun sqliteMigrationConfig(directory: Path): DatabaseConfig = DatabaseConfig(
    jdbcUrl = "jdbc:sqlite:${directory.resolve("migrated.db").toAbsolutePath()}",
    username = "",
    password = "",
    driverClassName = "org.sqlite.JDBC",
    maximumPoolSize = 1,
    minimumIdle = 0,
    migrationsEnabled = true,
    migrationLocations = listOf("classpath:db/sqlite-migration"),
)

private fun sqliteConfig(directory: Path): DatabaseConfig = DatabaseConfig(
    jdbcUrl = "jdbc:sqlite:${directory.resolve("application.db").toAbsolutePath()}",
    username = "",
    password = "",
    driverClassName = "org.sqlite.JDBC",
    maximumPoolSize = 1,
    minimumIdle = 0,
    migrationsEnabled = false,
)

private object NoopCallContextProvider : CallContextProvider {
    override val current = CallContext(principal = null, visitTenantId = null)

    override suspend fun <T> withCallContext(
        principal: LoginPrincipal?,
        visitTenantId: Long?,
        block: suspend () -> T,
    ): T = block()
}

private inline fun <reified T> proxy(): T =
    Proxy.newProxyInstance(T::class.java.classLoader, arrayOf(T::class.java)) { _, _, _ -> null } as T
