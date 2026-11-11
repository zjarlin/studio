package site.addzero.biz.iot.maintenance

import kotlinx.coroutines.runBlocking
import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.server.routing.route
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import site.addzero.biz.iot.maintenance.task.generated.controller.installMaintenanceTaskViewOperations
import site.addzero.platform.web.configurePlatformWeb
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.biz.iot.assembly.AssemblyTestContext
import site.addzero.biz.iot.maintenance.task.service.MaintenanceTaskViews
import site.addzero.platform.core.BusinessException
import site.addzero.platform.core.ValidationException
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import java.nio.file.Path
import java.sql.Timestamp

/** 使用独立 SQLite 数据库验证真实查询、分页及租户隔离。 */
class MaintenanceTaskViewsIntegrationTest {
    @Test
    fun `详情历史分页和筛选遵守任务身份与租户边界`(@TempDir directory: Path): Unit = runBlocking {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("maintenance.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        val context = AssemblyTestContext(1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            source.connection.use { connection ->
                connection.createStatement().use { statement ->
                    // 设备已由 TENANT 基模型按租户隔离：fixture 必须给出 tenant_id，否则联表取设备名会被租户过滤器挡掉。
                    statement.executeUpdate("""INSERT INTO iot_device(id,node_type,name,address,status,create_time,deleted,tenant_id) VALUES(2,'DEVICE','包装机','一号车间三号线',1,'2026-10-01 08:00:00',0,1)""")
                    statement.executeUpdate("""INSERT INTO iot_maintenance_plan(id,create_time,maintenance_type,item_checklist,period_days,status,tenant_id,device_id) VALUES(11,'2026-10-01 08:00:00','日常保养','["清洁"]',30,1,1,2)""")
                    for (id in 20..24) {
                        val tenant = if (id == 23) 2 else 1
                        val deleted = if (id == 24) 1 else 0
                        statement.executeUpdate("""INSERT INTO iot_work_order(id,create_time,tenant_id,deleted,work_order_type,order_no,status,device_id) VALUES($id,'2026-10-01 08:00:00',$tenant,$deleted,'MAINTENANCE','BY-$id',2,2)""")
                        statement.executeUpdate("""INSERT INTO iot_maintenance_task(id,handler_name,handler_mobile,maintenance_result,planned_time,overdue_time,complete_time,images,item_checklist,version,maintenance_plan_id) VALUES($id,'何艳丽','15070534314','机身无油污','2026-10-02 08:00:00','2026-10-03 08:00:00','2026-10-02 09:00:00','["/maintenance.png"]','["清洁"]',0,11)""")
                    }
                }
                // SQLite JDBC 与 Jimmer 均以时间戳参数存储时间，测试数据采用相同格式。
                connection.prepareStatement("UPDATE iot_work_order SET create_time = ?").use { statement ->
                    statement.setTimestamp(1, Timestamp.valueOf("2026-10-01 08:00:00"))
                    statement.executeUpdate()
                }
            }
            val client = DatabaseRuntime.createSqlClient(DatabaseRuntime.createConnectionManager(source), config, context)
            val views = MaintenanceTaskViews(client, context)
            val detail = views.detail(21)
            assertEquals("21", detail.id)
            assertEquals("BY-21", detail.orderNo)
            assertEquals("11", detail.maintenancePlanId)
            assertEquals("包装机", detail.deviceName)
            assertEquals("一号车间三号线", detail.deviceLocation)
            assertEquals("何艳丽", detail.handlerName)
            assertEquals("2", detail.workOrderStatus)
            assertEquals(listOf("/maintenance.png"), detail.images)
            val history = views.history(22, 1, 1)
            assertEquals(2L, history.total)
            assertEquals(listOf("21"), history.list.map { it.id })
            assertEquals(listOf("20"), views.history(22, 2, 1).list.map { it.id })
            assertEquals(0L, views.history(20, 1, 10).total)
            assertEquals(3L, views.page("包装机", "2", 1, 10).total)
            assertEquals(0L, views.page(null, "0", 1, 10).total)
            assertThrows(BusinessException::class.java) { runBlocking { views.detail(23) } }
            assertThrows(BusinessException::class.java) { runBlocking { views.history(23, 1, 10) } }
            assertThrows(BusinessException::class.java) { runBlocking { views.detail(24) } }
            assertThrows(ValidationException::class.java) { runBlocking { views.history(21, 0, 10) } }
            assertThrows(ValidationException::class.java) { runBlocking { views.page(null, "invalid", 1, 10) } }
            assertThrows(ValidationException::class.java) { runBlocking { views.page(null, null, Int.MAX_VALUE, 100) } }
            testApplication {
                application {
                    configurePlatformWeb()
                    routing {
                        route("/iot/maintenance-task") { installMaintenanceTaskViewOperations(views) }
                    }
                }
                val detailBody = this.client.get("/iot/maintenance-task/detail?id=21").bodyAsText()
                assertTrue(detailBody.contains("\"id\":\"21\""), detailBody)
                val historyBody = this.client.get("/iot/maintenance-task/history-page?id=22&pageNo=1&pageSize=1").bodyAsText()
                assertTrue(historyBody.contains("\"total\":\"2\""), historyBody)
                assertTrue(historyBody.contains("\"id\":\"21\""), historyBody)
                val invalidBody = this.client.get("/iot/maintenance-task/history-page?id=22&pageNo=0").bodyAsText()
                assertTrue(invalidBody.contains("页码必须大于"), invalidBody)
                val unavailableBody = this.client.get("/iot/maintenance-task/detail?id=23").bodyAsText()
                assertTrue(unavailableBody.contains("保养任务不存在或无权访问"), unavailableBody)
            }
        }
    }
}
