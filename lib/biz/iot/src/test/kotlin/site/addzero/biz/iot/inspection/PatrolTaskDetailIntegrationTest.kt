package site.addzero.biz.iot.inspection

import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.AssemblyTestContext
import site.addzero.biz.iot.inspection.task.service.PatrolTaskViews
import site.addzero.platform.core.BusinessException
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import java.nio.file.Path

class PatrolTaskDetailIntegrationTest {
    @Test
    fun `详情读取任务点位并隔离租户和删除记录`(@TempDir directory: Path) = runBlocking<Unit> {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("inspection.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    listOf(
                        "INSERT INTO iot_patrol_route(id,create_time,route_name,tenant_id) VALUES(10,CURRENT_TIMESTAMP,'日常路线',9)",
                        "INSERT INTO iot_patrol_plan(id,create_time,plan_name,route_id,tenant_id) VALUES(11,CURRENT_TIMESTAMP,'日常计划',10,9)",
                        "INSERT INTO iot_work_order(id,create_time,tenant_id,work_order_type,order_no,status) VALUES(9007199254740993,CURRENT_TIMESTAMP,9,'PATROL','XJ-001',2)",
                        "INSERT INTO iot_patrol_task(id,patrol_plan_id,patrol_route_id,handler_name,handle_content) VALUES(9007199254740993,11,10,'巡检员','任务完成')",
                        "INSERT INTO iot_patrol_point(id,create_time,point_name,point_no,point_type,location_name,tenant_id) VALUES(12,CURRENT_TIMESTAMP,'一号点位','P-001','device','一号车间',9)",
                        "INSERT INTO iot_patrol_point_iot_patrol_task(iot_patrol_task_id,iot_patrol_point_id) VALUES(9007199254740993,12)",
                    ).forEach { statement.execute(it) }
                }
            }
            val context = AssemblyTestContext(9)
            val client = DatabaseRuntime.createSqlClient(DatabaseRuntime.createConnectionManager(source), config, context)
            val views = PatrolTaskViews(client, context)
            val detail = views.detail(9007199254740993)
            assertEquals("9007199254740993", detail.id)
            assertEquals("XJ-001", detail.orderNo)
            assertEquals("日常计划", detail.planName)
            assertEquals("日常路线", detail.routeName)
            assertEquals("已完成", detail.statusName)
            assertEquals("P-001", detail.points.single().pointNo)
            assertNull(detail.handleTime)
            context.tenant = 10
            assertThrows(BusinessException::class.java) { runBlocking { views.detail(9007199254740993) } }
            context.tenant = 9
            assertThrows(BusinessException::class.java) { runBlocking { views.detail(99) } }
            source.connection.use { connection ->
                connection.createStatement().use { it.execute("UPDATE iot_work_order SET deleted=1 WHERE id=9007199254740993") }
            }
            assertThrows(BusinessException::class.java) { runBlocking { views.detail(9007199254740993) } }
        }
    }
}
