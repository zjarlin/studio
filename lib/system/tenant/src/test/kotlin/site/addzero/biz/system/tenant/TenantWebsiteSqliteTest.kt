package site.addzero.biz.system.tenant

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import java.sql.DriverManager

class TenantWebsiteSqliteTest {
    @Test
    fun `SQLite 站点匹配保持去空白大小写和末尾点语义`() {
        DriverManager.getConnection("jdbc:sqlite::memory:").use { connection ->
            connection.createStatement().use { it.execute("CREATE TABLE tenant (id INTEGER, websites TEXT)") }
            connection.prepareStatement("INSERT INTO tenant VALUES (?, ?)").use { statement ->
                listOf("[\" Example.COM. \"]", "[\"other.example\"]", "[]", null).forEachIndexed { index, websites ->
                    statement.setInt(1, index + 1)
                    statement.setString(2, websites)
                    statement.executeUpdate()
                }
            }
            val predicate = tenantWebsiteMatchSql("jdbc:sqlite::memory:").replace("%e", "websites").replace("%v", "?")
            connection.prepareStatement("SELECT id FROM tenant WHERE $predicate ORDER BY id LIMIT 2").use { statement ->
                statement.setString(1, normalizeTenantWebsite("EXAMPLE.com."))
                val ids = statement.executeQuery().use { result -> buildList { while (result.next()) add(result.getInt(1)) } }
                assertEquals(listOf(1), ids)
            }
        }
    }
}
