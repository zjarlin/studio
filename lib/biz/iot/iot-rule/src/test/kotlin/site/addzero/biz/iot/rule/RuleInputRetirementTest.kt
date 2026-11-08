package site.addzero.biz.iot.rule

import java.nio.file.Path
import java.sql.DriverManager
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertEquals

class RuleInputRetirementTest {
    @Test
    fun `retirement disables only active definitions using removed inputs and preserves versions`() {
        DriverManager.getConnection("jdbc:sqlite::memory:").use { connection ->
            connection.createStatement().use { statement ->
                statement.execute("CREATE TABLE iot_rule_definition(id INTEGER PRIMARY KEY, draft_dsl TEXT, published_version INTEGER, deleted INTEGER DEFAULT 0, status TEXT, validation TEXT, update_time TEXT)")
                statement.execute("CREATE TABLE iot_rule_version(id INTEGER PRIMARY KEY, rule_id INTEGER, version INTEGER, dsl TEXT)")
                statement.execute("CREATE TABLE iot_rule_episode(id INTEGER PRIMARY KEY, rule_version_id INTEGER, state TEXT, ended_at TEXT, end_reason TEXT, last_evaluated_at TEXT)")
                val generic = """{"scope":{"rootFact":"device"},"when":{"source":"device","predicate":{"left":"device.status","right":"ONLINE"}}}"""
                val retired = """{"scope":{"rootFact":"device"},"when":{"source":"device","predicate":{"left":"device.currentAmpere","right":10}}}"""
                statement.execute("INSERT INTO iot_rule_definition(id,draft_dsl,published_version,status) VALUES (1,'$retired',1,'PUBLISHED'),(2,'$generic',1,'PUBLISHED'),(3,'$retired',2,'PUBLISHED'),(4,'$retired',NULL,'ARCHIVED')")
                statement.execute("INSERT INTO iot_rule_version VALUES (11,1,1,'$retired'),(21,2,1,'$generic'),(31,3,1,'$retired'),(32,3,2,'$generic')")
                statement.execute("INSERT INTO iot_rule_episode(id,rule_version_id,state) VALUES (1,11,'ACTIVE'),(2,21,'ACTIVE'),(3,32,'ACTIVE')")
                val migration = Path.of("../iot-contracts/src/main/resources/db/migration-sqlite/V20261108_120000__retire_industry_rule_inputs.sql").readText()
                migration.split(';').filter { it.isNotBlank() }.forEach { sql -> statement.execute(sql) }
                statement.executeQuery("SELECT status FROM iot_rule_definition ORDER BY id").use { rows ->
                    val statuses = buildList { while (rows.next()) { add(rows.getString(1)) } }
                    assertEquals(listOf("DISABLED", "PUBLISHED", "PUBLISHED", "ARCHIVED"), statuses)
                }
                statement.executeQuery("SELECT state FROM iot_rule_episode ORDER BY id").use { rows ->
                    val states = buildList { while (rows.next()) { add(rows.getString(1)) } }
                    assertEquals(listOf("DISABLED", "ACTIVE", "ACTIVE"), states)
                }
                statement.executeQuery("SELECT dsl FROM iot_rule_version WHERE id=11").use { rows ->
                    rows.next()
                    assertEquals(retired, rows.getString(1))
                }
                statement.executeQuery("SELECT count(*) FROM iot_rule_version").use { rows ->
                    rows.next()
                    assertEquals(4, rows.getInt(1))
                }
            }
        }
    }
}
