package site.addzero.biz.iot.inspection

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.AssemblyTestContext
import site.addzero.biz.iot.inspection.plan.generated.service.PatrolPlanServiceImpl
import site.addzero.biz.iot.inspection.task.service.impl.PatrolTaskMutationImpl
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import site.addzero.platform.persistence.Transaction
import site.addzero.platform.persistence.model.BaseCreateTimeDraftInterceptor
import site.addzero.platform.persistence.model.BaseUpdateTimeDraftInterceptor
import java.nio.file.Path

/** 回归：工单 JOINED 子类必须能写入根表、子表与点位关联（历史 deleted 列缺失会在此暴露）。 */
class PatrolTaskGenerationIntegrationTest {
    @Test
    fun `按计划生成巡检任务并写入点位关联`(@TempDir directory: Path) = runBlocking<Unit> {
        val jdbc = System.getenv("PROBE_PG_URL")
        val config = if (jdbc != null) {
            DatabaseConfig(jdbc, System.getenv("PROBE_PG_USER") ?: "", System.getenv("PROBE_PG_PASSWORD") ?: "", "org.postgresql.Driver", maximumPoolSize = 2)
        } else {
            DatabaseConfig("jdbc:sqlite:${directory.resolve("generate.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        }
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    listOf(
                        "INSERT INTO iot_patrol_route(id,create_time,route_name,tenant_id) VALUES(300,CURRENT_TIMESTAMP,'回归路线',1)",
                        "INSERT INTO iot_patrol_point(id,create_time,point_name,point_no,point_type,location_name,tenant_id) VALUES(302,CURRENT_TIMESTAMP,'回归点位','REG-P-001','1','一号车间',1)",
                        "INSERT INTO iot_patrol_plan(id,create_time,plan_name,route_id,tenant_id) VALUES(301,CURRENT_TIMESTAMP,'回归计划',300,1)",
                        "INSERT INTO patrol_route_route_point_mapping(patrol_route_id,iot_patrol_point_id) VALUES(300,302)",
                    ).forEach { statement.execute(it) }
                }
            }
            val context = AssemblyTestContext(1L)
            val manager = DatabaseRuntime.createConnectionManager(source)
            val client = DatabaseRuntime.createSqlClient(
                manager, config, context,
                draftInterceptors = listOf(BaseCreateTimeDraftInterceptor(), BaseUpdateTimeDraftInterceptor()),
            )
            val transaction = Transaction(manager)
            val service = PatrolPlanServiceImpl(client, transaction, PatrolTaskMutationImpl(client, context), context)
            val taskId = service.generateTask(301)
            assertTrue(taskId > 0, "应生成巡检任务")
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    statement.executeQuery("SELECT count(*) FROM iot_work_order WHERE id=$taskId AND work_order_type='PATROL'").use {
                        it.next(); assertEquals(1, it.getInt(1), "根表应有 PATROL 工单")
                    }
                    statement.executeQuery("SELECT count(*) FROM iot_patrol_task WHERE id=$taskId").use {
                        it.next(); assertEquals(1, it.getInt(1), "子表应有巡检任务")
                    }
                    statement.executeQuery("SELECT count(*) FROM iot_patrol_point_iot_patrol_task WHERE iot_patrol_task_id=$taskId").use {
                        it.next(); assertEquals(1, it.getInt(1), "应关联巡检点位")
                    }
                }
            }
        }
    }
}
