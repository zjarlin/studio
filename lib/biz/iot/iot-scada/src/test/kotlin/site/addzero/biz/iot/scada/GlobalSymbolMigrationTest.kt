package site.addzero.biz.iot.scada

import org.junit.jupiter.api.Test
import java.sql.DriverManager
import java.sql.SQLException
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class GlobalSymbolMigrationTest {
    @Test
    fun `同标识旧图元阻止迁移且所有身份来源内容保持不变`() {
        DriverManager.getConnection("jdbc:sqlite::memory:").use { connection ->
            connection.createStatement().use { statement ->
                statement.execute("CREATE TABLE iot_scada_asset(id BIGINT PRIMARY KEY,tenant_id BIGINT,code TEXT,kind TEXT,content TEXT,deleted INTEGER)")
                statement.execute("INSERT INTO iot_scada_asset VALUES(11,1,'custom_duplicate','SYMBOL','first',0),(22,2,'custom_duplicate','SYMBOL','second',0)")
                val sql = requireNotNull(javaClass.getResourceAsStream("/db/migration-sqlite/V20261114_010000__global_symbols.sql"))
                    .bufferedReader().use { it.readText() }
                assertFailsWith<SQLException> { statement.execute(sql) }
                statement.executeQuery("SELECT id,tenant_id,content FROM iot_scada_asset ORDER BY id").use { rows ->
                    val preserved = buildList {
                        while (rows.next()) add(Triple(rows.getLong(1), rows.getLong(2), rows.getString(3)))
                    }
                    assertEquals(listOf(Triple(11L, 1L, "first"), Triple(22L, 2L, "second")), preserved)
                }
                // 归档冲突项不会删除原内容；有效目录唯一，业务资产仍可以租户内同名。
                statement.execute("UPDATE iot_scada_asset SET deleted=1 WHERE id=22")
                statement.execute(sql)
                statement.execute("INSERT INTO iot_scada_asset VALUES(33,2,'custom_duplicate','VARIABLE','business',0)")
                assertFailsWith<SQLException> {
                    statement.execute("INSERT INTO iot_scada_asset VALUES(44,3,'custom_duplicate','SYMBOL','third',0)")
                }
            }
        }
    }
}
