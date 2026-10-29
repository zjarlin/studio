package site.addzero.biz.iot.assembly

import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.server.routing.routing
import io.ktor.server.testing.testApplication
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import site.addzero.iot.runtime.PropertySample
import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import site.addzero.platform.web.configurePlatformWeb
import java.nio.file.Path
import java.time.Instant
import java.time.LocalDateTime
import site.addzero.biz.iot.product.generated.entity.*
import site.addzero.biz.iot.device.generated.entity.*

class SqliteAssemblyIntegrationTest {
    @Test
    fun `桌面迁移支持物模型装配遥测幂等操作和重启读取`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("application.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val services = AssemblyTestServices(source)
            services.context.tenant = 1
            val client = DatabaseRuntime.createSqlClient(DatabaseRuntime.createConnectionManager(source), config,
                services.context, draftInterceptors = listOf(IotNodeDraftInterceptor()))
            val product = IotProduct { id = 1; name = "Example product"; createTime = LocalDateTime.now() }
            val deviceAsset = IotDevice { id = 2; name = "Example device"; status = 1; createTime = LocalDateTime.now() }
            assertEquals("PRODUCT", client.save(product).modifiedEntity.nodeType)
            assertEquals("DEVICE", client.save(deviceAsset).modifiedEntity.nodeType)
            val model = services.models.publish(ModelPublishInput("meter", """{"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"Example meter","properties":{"temperature":{"type":"number","readOnly":false}}}"""))
            val device = AssemblyOwner(AssemblyKind.DEVICE, "2")
            val view = services.writer.save(device, AssemblyConfiguration("0", model.id, "1",
                connections = listOf(ConnectionConfiguration("draft:main", "Example", "example", "example", "example://localhost")),
                properties = listOf(PropertyConfiguration(key = "temperature", connectionId = "draft:main", readAddress = "temperature", writeAddress = "temperature")),
                enabled = true,
            ))
            assertEquals("1", view.revision)
            assertThrows(Exception::class.java) { services.database.transaction { it.execute("UPDATE iot_model_document SET title='changed'") } }
            val at = Instant.now()
            val property = view.configuration.properties.single()
            services.telemetry.append(view, requireNotNull(view.configuration.connections.single().id),
                listOf(PropertySample(requireNotNull(property.id), property.key, 42L, 42L, "OK")), at.plusSeconds(10), 0)
            assertEquals(42, (services.queries.latest(device).single().sample.value as Number).toInt())
            assertEquals(1L, services.queries.historyPage(device, at.minusSeconds(1), at.plusSeconds(1), 1, 10).total)
            assertEquals("RUNNING", services.queries.status(device).single().state)
            val command = DeviceOperationInput("request-1", view.revision, "temperature", mapOf("b" to 2, "a" to 1))
            val claim = services.records.claim(view, "WRITE", command)
            assertTrue(claim.created)
            assertFalse(services.records.claim(view, "WRITE", command.copy(value = mapOf("a" to 1, "b" to 2))).created)
            assertThrows(IllegalArgumentException::class.java) { services.records.claim(view, "WRITE", command.copy(value = 99)) }
            services.writer.save(device, view.configuration.copy(modelId = null, properties = emptyList(), enabled = false))
            assertTrue(services.queries.latest(device).isEmpty())
            assertEquals(1L, services.queries.historyPage(device, at.minusSeconds(1), at.plusSeconds(1), 1, 10).total)
        }
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val services = AssemblyTestServices(source)
            services.context.tenant = 1
            assertEquals("2", services.reader.get(AssemblyOwner(AssemblyKind.DEVICE, "2")).revision)
            assertEquals(1, services.models.list().size)
        }
    }

    @Test
    fun `模型库跨产品共享且支持关键词检索与只看最新版`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("library.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val services = AssemblyTestServices(source)
            services.context.tenant = 1
            val client = DatabaseRuntime.createSqlClient(DatabaseRuntime.createConnectionManager(source), config,
                services.context, draftInterceptors = listOf(IotNodeDraftInterceptor()))
            // 两个产品各自发布模型：模型库是租户级共享库，不挂在产品下面。
            client.save(IotProduct { id = 21; name = "产品甲"; createTime = LocalDateTime.now() })
            client.save(IotProduct { id = 22; name = "产品乙"; createTime = LocalDateTime.now() })
            val meterDocument = """{"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"三相电表","properties":{"current":{"type":"number"}}}"""
            val gatewayDocument = """{"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"采集网关","properties":{"online":{"type":"boolean"}}}"""
            val meter1 = services.models.publish(ModelPublishInput("shared-meter", meterDocument))
            val meter2 = services.models.publish(ModelPublishInput("shared-meter", meterDocument))
            val gateway = services.models.publish(ModelPublishInput("shared-gateway", gatewayDocument))

            // 产品甲引用电表 v1、产品乙引用网关；两条装配互不干扰，模型库对两者是同一份。
            val first = services.writer.save(AssemblyOwner(AssemblyKind.PRODUCT, "21"),
                AssemblyConfiguration("0", meter1.id, null, enabled = false))
            val second = services.writer.save(AssemblyOwner(AssemblyKind.PRODUCT, "22"),
                AssemblyConfiguration("0", gateway.id, null, enabled = false))
            // 装配视图只带自身引用的模型版本；模型库列表则是全租户共享的 3 个版本。
            assertEquals(listOf(meter1.id), services.reader.get(AssemblyOwner(AssemblyKind.PRODUCT, "21")).models.map { it.id })
            assertEquals(3, services.models.list().size)
            assertEquals(meter1.id, first.configuration.modelId)
            assertEquals(gateway.id, second.configuration.modelId)

            // 关键词按模型键或标题模糊匹配，大小写不敏感。
            assertEquals(listOf("shared-meter"), services.models.list("METER").map { it.key }.distinct())
            assertEquals(listOf("shared-gateway"), services.models.list("网关").map { it.key })
            assertTrue(services.models.list("不存在的模型").isEmpty())

            // 只看最新版：同一模型键的历史版本不进入选择器。
            val latest = services.models.list(latestOnly = true)
            assertEquals(setOf(meter2.id, gateway.id), latest.map { it.id }.toSet())

            // limit 收敛返回条数，避免把整个库灌进下拉。
            assertEquals(1, services.models.list(limit = 1).size)
        }
    }

    @Test
    fun `模型库检索参数在真实路由上生效`(@TempDir directory: Path) = testApplication {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("models-route.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val services = AssemblyTestServices(source)
            services.models.publish(ModelPublishInput("route-meter", """{"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"路由电表","properties":{"current":{"type":"number"}}}"""))
            val meterV2 = services.models.publish(ModelPublishInput("route-meter", """{"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"路由电表","properties":{"current":{"type":"number"},"voltage":{"type":"number"}}}"""))
            val gateway = services.models.publish(ModelPublishInput("route-gateway", """{"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"路由网关","properties":{"online":{"type":"boolean"}}}"""))
            application {
                configurePlatformWeb()
                routing { services.controller().install(this, AssemblyKind.PRODUCT) }
            }
            // 直接读 JSON 数组的下标，避免 Jackson 树节点与 Kotlin 集合重载混淆。
            suspend fun field(query: String, name: String): List<String> {
                val body = services.mapper.readTree(client.get("/assembly/models$query").bodyAsText())
                assertEquals(0, body["code"].asInt(), "查询 $query 应成功")
                val data = body["data"]
                return (0 until data.size()).map { index -> data[index][name].asString() }
            }
            // 不带参数时保持原行为：整个租户模型库都在。
            assertEquals(3, field("", "id").size)
            // keyword 在真实路由上按模型键或标题过滤，大小写不敏感。
            assertEquals(listOf("route-gateway"), field("?keyword=网关", "key"))
            assertEquals(setOf("route-meter"), field("?keyword=ROUTE-METER", "key").toSet())
            assertEquals(0, field("?keyword=不存在的模型", "id").size)
            // latestOnly 只保留每个模型键的最新版本，limit 收敛条数。
            assertEquals(setOf(meterV2.id, gateway.id), field("?latestOnly=true", "id").toSet())
            assertEquals(1, field("?limit=1", "id").size)
            // 非布尔开关按 false 处理，超范围的 limit 收敛到上限内，二者都不应让路由 500。
            assertEquals(3, field("?latestOnly=maybe&limit=5000", "id").size)
        }
    }

    @Test
    fun `统计查询只聚合数值样本`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("stats.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val services = AssemblyTestServices(source)
            services.context.tenant = 1
            val client = DatabaseRuntime.createSqlClient(DatabaseRuntime.createConnectionManager(source), config,
                services.context, draftInterceptors = listOf(IotNodeDraftInterceptor()))
            client.save(IotProduct { id = 11; name = "Stats product"; createTime = LocalDateTime.now() })
            client.save(IotDevice { id = 12; name = "Stats device"; status = 1; createTime = LocalDateTime.now() })
            val model = services.models.publish(ModelPublishInput("stats", """{"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"Stats","properties":{"temperature":{"type":"number","readOnly":false}}}"""))
            val device = AssemblyOwner(AssemblyKind.DEVICE, "12")
            val view = services.writer.save(device, AssemblyConfiguration("0", model.id, "11",
                connections = listOf(ConnectionConfiguration("draft:main", "Example", "example", "example", "example://localhost")),
                properties = listOf(PropertyConfiguration(key = "temperature", connectionId = "draft:main", readAddress = "temperature", writeAddress = "temperature")),
                enabled = true,
            ))
            val connectionId = requireNotNull(view.configuration.connections.single().id)
            val propertyId = requireNotNull(view.configuration.properties.single().id)
            val now = Instant.now()
            services.telemetry.append(view, connectionId, listOf(PropertySample(propertyId, "temperature", 10L, 10L, "OK")), now.plusSeconds(60), 0)
            services.telemetry.append(view, connectionId, listOf(PropertySample(propertyId, "temperature", 30L, 30L, "OK")), now.plusSeconds(61), 0)
            services.telemetry.append(view, connectionId, listOf(PropertySample(propertyId, "temperature", null, null, "BAD")), now.plusSeconds(62), 0)
            val window = services.queries.statistics(device, now.minusSeconds(5), now.plusSeconds(120))
            val stats = window.single()
            assertEquals("temperature", stats.key)
            assertEquals(2L, stats.count)
            assertEquals(10.0, stats.min)
            assertEquals(30.0, stats.max)
            assertEquals(20.0, stats.average)
            assertTrue(services.queries.statistics(device, now.plusSeconds(200), now.plusSeconds(300)).isEmpty())
        }
    }

    @Test
    fun `分组统计按时间桶聚合数值`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("bucket.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val services = AssemblyTestServices(source)
            services.context.tenant = 1
            val client = DatabaseRuntime.createSqlClient(DatabaseRuntime.createConnectionManager(source), config,
                services.context, draftInterceptors = listOf(IotNodeDraftInterceptor()))
            client.save(IotProduct { id = 21; name = "Bucket product"; createTime = LocalDateTime.now() })
            client.save(IotDevice { id = 22; name = "Bucket device"; status = 1; createTime = LocalDateTime.now() })
            val model = services.models.publish(ModelPublishInput("bucket", """{"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"Bucket","properties":{"temperature":{"type":"number","readOnly":false}}}"""))
            val device = AssemblyOwner(AssemblyKind.DEVICE, "22")
            val view = services.writer.save(device, AssemblyConfiguration("0", model.id, "21",
                connections = listOf(ConnectionConfiguration("draft:main", "Example", "example", "example", "example://localhost")),
                properties = listOf(PropertyConfiguration(key = "temperature", connectionId = "draft:main", readAddress = "temperature", writeAddress = "temperature")),
                enabled = true,
            ))
            val connectionId = requireNotNull(view.configuration.connections.single().id)
            val propertyId = requireNotNull(view.configuration.properties.single().id)
            val now = Instant.now()
            services.telemetry.append(view, connectionId, listOf(PropertySample(propertyId, "temperature", 5L, 5L, "OK")), now.plusSeconds(60), 0)
            services.telemetry.append(view, connectionId, listOf(PropertySample(propertyId, "temperature", 15L, 15L, "OK")), now.plusSeconds(61), 0)
            services.telemetry.append(view, connectionId, listOf(PropertySample(propertyId, "temperature", null, null, "BAD")), now.plusSeconds(62), 0)
            val buckets = services.queries.bucketStatistics(device, propertyId, now.minusSeconds(5), now.plusSeconds(120), 1000)
            // append 使用真实当前时刻，可能跨秒边界；断言跨桶汇总与窗口归属，避免抖动。
            assertTrue(buckets.isNotEmpty(), "应至少有一个分桶")
            assertEquals("temperature", buckets.first().key)
            assertEquals(2L, buckets.sumOf { it.count }, "数值样本总数应为 2")
            val windowStart = now.minusSeconds(5).toEpochMilli()
            val windowEnd = now.plusSeconds(120).toEpochMilli()
            for (bucket in buckets) {
                assertTrue(bucket.bucketAt >= windowStart && bucket.bucketAt < windowEnd, "桶起点应在查询窗口内")
            }
            assertEquals(5.0, buckets.mapNotNull { it.min }.min())
            assertEquals(15.0, buckets.mapNotNull { it.max }.max())
            assertThrows(IllegalArgumentException::class.java) {
                services.queries.bucketStatistics(device, propertyId, now.minusSeconds(5), now.plusSeconds(120), 100)
            }
        }
    }

    @Test
    fun `报警统计给出总条数时长与尖峰`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("alarm.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val services = AssemblyTestServices(source)
            services.context.tenant = 1
            val client = DatabaseRuntime.createSqlClient(DatabaseRuntime.createConnectionManager(source), config,
                services.context, draftInterceptors = listOf(IotNodeDraftInterceptor()))
            val context = AssemblyTestContext(1)
            val queries = site.addzero.biz.iot.alarm.report.AlarmStatisticsQueries(source, context)
            val base = Instant.now().minusSeconds(7200)
            fun insert(id: Long, start: Instant, recover: Instant?, metric: String = "temp", level: String = "HIGH") {
                source.connection.use { connection ->
                    connection.prepareStatement(
                        "INSERT INTO iot_fault_alarm(id,create_time,deleted,tenant_id,alarm_time,recover_time,alarm_status,metric_code,metric_name,alarm_level,alarm_type) VALUES(?,?,0,1,?,?,?,?,?,?,?)"
                    ).use { statement ->
                        statement.setLong(1, id)
                        statement.setTimestamp(2, java.sql.Timestamp.from(start))
                        statement.setTimestamp(3, java.sql.Timestamp.from(start))
                        if (recover == null) statement.setNull(4, java.sql.Types.TIMESTAMP) else statement.setTimestamp(4, java.sql.Timestamp.from(recover))
                        statement.setString(5, if (recover == null) "ACTIVE" else "RECOVERED")
                        statement.setString(6, metric)
                        statement.setString(7, metric)
                        statement.setString(8, level)
                        statement.setString(9, "THRESHOLD")
                        statement.executeUpdate()
                    }
                }
            }
            // 三条告警：两条落在同一桶（其中一条未恢复），一条落在窗口外。
            insert(1, base.plusSeconds(60), base.plusSeconds(660))      // 10 分钟
            insert(2, base.plusSeconds(120), null)                       // 未恢复，按窗口末端
            insert(3, base.plusSeconds(3700), base.plusSeconds(4300))    // 下一桶，落在窗口外
            val report = queries.summary(base, base.plusSeconds(3600), 3_600_000)
            assertEquals(2L, report.total, "落在窗口内的告警应计入")
            assertEquals(4_080_000L, report.durationMillis)
            assertEquals(base.toEpochMilli(), report.peakBucketAt, "尖峰桶以窗口起点对齐")
            assertEquals(2L, report.peakCount)
            assertEquals(1, report.buckets.size)
            assertThrows(IllegalArgumentException::class.java) { queries.summary(base, base.plusSeconds(3600), 1000) }

            // 按位号分组：温度 2 条累计 10 分钟 + 未恢复部分，压力 1 条落窗外不计。
            insert(4, base.plusSeconds(200), base.plusSeconds(500), metric = "pressure")
            insert(5, base.plusSeconds(260), null, metric = "pressure")
            val byMetric = queries.byMetric(base, base.plusSeconds(3600), 3_600_000)
            assertEquals(listOf("pressure", "temp"), byMetric.map { it.metricCode }.sorted())
            val pressure = byMetric.single { it.metricCode == "pressure" }
            assertEquals(2L, pressure.total)
            // 300 秒 + (3600-260)=3340 秒 = 3640 秒。
            assertEquals(3_640_000L, pressure.durationMillis)
            assertEquals("pressure", pressure.metricName)

            // 级别过滤：只保留 HIGH。
            insert(6, base.plusSeconds(400), base.plusSeconds(700), metric = "level", level = "LOW")
            val highOnly = queries.summary(base, base.plusSeconds(3600), 3_600_000, site.addzero.biz.iot.alarm.report.AlarmFilter(levels = listOf("HIGH")))
            val lowOnly = queries.summary(base, base.plusSeconds(3600), 3_600_000, site.addzero.biz.iot.alarm.report.AlarmFilter(levels = listOf("LOW")))
            assertEquals(1L, lowOnly.total, "LOW 只有 id=6 一条")
            assertTrue(highOnly.total > lowOnly.total, "HIGH 组应多于 LOW 组")
        }
    }

    @Test
    fun `报警记录可分页过滤排序`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("alarm-records.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val context = AssemblyTestContext(1)
            val queries = site.addzero.biz.iot.alarm.report.AlarmRecordQueries(source, context)
            val base = Instant.now().minusSeconds(7200)
            fun insert(id: Long, at: Instant, metric: String, level: String, type: String) {
                source.connection.use { connection ->
                    connection.prepareStatement(
                        "INSERT INTO iot_fault_alarm(id,create_time,deleted,tenant_id,alarm_time,alarm_status,metric_code,metric_name,alarm_level,alarm_type,alarm_content,process_status) VALUES(?,?,0,1,?,'ACTIVE',?,?,?,?,?,'PENDING')"
                    ).use { statement ->
                        statement.setLong(1, id)
                        statement.setTimestamp(2, java.sql.Timestamp.from(at))
                        statement.setTimestamp(3, java.sql.Timestamp.from(at))
                        statement.setString(4, metric)
                        statement.setString(5, metric)
                        statement.setString(6, level)
                        statement.setString(7, type)
                        statement.setString(8, "$metric alarm")
                        statement.executeUpdate()
                    }
                }
            }
            // 三条告警：级别/类型/位号各异，时间递增。
            insert(1, base.plusSeconds(10), "temp", "HIGH", "THRESHOLD")
            insert(2, base.plusSeconds(20), "pressure", "LOW", "THRESHOLD")
            insert(3, base.plusSeconds(30), "flow", "HIGH", "RATE")

            val filter = site.addzero.biz.iot.alarm.report.AlarmFilter()
            val all = queries.page(base, base.plusSeconds(60), filter, pageNo = 1, pageSize = 2)
            assertEquals(3L, all.total, "总数应为 3")
            assertEquals(2, all.list.size, "首页应受 pageSize 限制")
            // 默认按告警时刻倒序：最新一条是 flow。
            assertEquals("flow", all.list.first().metricCode)
            assertEquals("RATE", all.list.first().type)

            // 第二页取剩余一条。
            val second = queries.page(base, base.plusSeconds(60), filter, pageNo = 2, pageSize = 2)
            assertEquals(1, second.list.size)
            assertEquals("temp", second.list.single().metricCode)

            // 级别过滤：HIGH 仅两条。
            val high = queries.page(base, base.plusSeconds(60), site.addzero.biz.iot.alarm.report.AlarmFilter(levels = listOf("HIGH")))
            assertEquals(2L, high.total)
            assertTrue(high.list.all { it.level == "HIGH" })

            // 类型过滤：THRESHOLD 两条。
            val threshold = queries.page(base, base.plusSeconds(60), site.addzero.biz.iot.alarm.report.AlarmFilter(types = listOf("THRESHOLD")))
            assertEquals(2L, threshold.total)

            // 升序排序：最早一条是 temp。
            val asc = queries.page(base, base.plusSeconds(60), filter, sortField = site.addzero.biz.iot.alarm.report.AlarmSortField.ALARM_TIME, descending = false)
            assertEquals("temp", asc.list.first().metricCode)

            // 白名单排序字段：按位号升序，flow < pressure < temp。
            val byMetric = queries.page(base, base.plusSeconds(60), filter, sortField = site.addzero.biz.iot.alarm.report.AlarmSortField.METRIC, descending = false)
            assertEquals(listOf("flow", "pressure", "temp"), byMetric.list.map { it.metricCode })

            // 点名过滤：位号编码/名称子串匹配（白皮书「点名…过滤条件」）。
            val byName = queries.page(base, base.plusSeconds(60), site.addzero.biz.iot.alarm.report.AlarmFilter(metric = "press"))
            assertEquals(1L, byName.total)
            assertEquals("pressure", byName.list.single().metricCode)
            val byCode = queries.page(base, base.plusSeconds(60), site.addzero.biz.iot.alarm.report.AlarmFilter(metric = "fl"))
            assertEquals(1L, byCode.total)
            assertEquals("flow", byCode.list.single().metricCode)
            // 未命中返回空。
            assertEquals(0L, queries.page(base, base.plusSeconds(60), site.addzero.biz.iot.alarm.report.AlarmFilter(metric = "nope")).total)

            // 目录（设备分类）过滤：只保留归属该分类的设备报警。
            source.connection.use { connection ->
                connection.execute("INSERT INTO iot_device_category(id,name,namespace,node_type) VALUES(1,'变电站','iot','DEVICE_CATEGORY')")
                connection.execute("INSERT INTO device_category_mapping(device_id,iot_device_category_do_id) VALUES(962000004101,1)")
            }
            insert(7, base.plusSeconds(5), "temp", "HIGH", "THRESHOLD")
            source.connection.use { connection ->
                connection.execute("UPDATE iot_fault_alarm SET device_id=962000004101 WHERE id=7")
            }
            val inCategory = queries.page(base, base.plusSeconds(60), site.addzero.biz.iot.alarm.report.AlarmFilter(categoryId = 1))
            assertEquals(1L, inCategory.total, "目录过滤应只命中归属设备")
            assertEquals("temp", inCategory.list.single().metricCode)
            assertEquals(0L, queries.page(base, base.plusSeconds(60), site.addzero.biz.iot.alarm.report.AlarmFilter(categoryId = 99)).total)

            // 窗口外为空；非法分页被拒绝。
            assertTrue(queries.page(base.plusSeconds(3600), base.plusSeconds(7200), filter).list.isEmpty())
            assertThrows(IllegalArgumentException::class.java) { queries.page(base, base.plusSeconds(60), filter, pageSize = 999) }
        }
    }

    @Test
    fun `历史保存精度按变量压缩历史行并保留最新值`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("compression.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val services = AssemblyTestServices(source)
            services.context.tenant = 1
            // 装配校验要求设备资产真实存在，与既有用例一致先落一行 IotDevice。
            val client = DatabaseRuntime.createSqlClient(DatabaseRuntime.createConnectionManager(source), config,
                services.context, draftInterceptors = listOf(IotNodeDraftInterceptor()))
            // 图身份（iot_node）由 draft 拦截器在保存往返时建立，必须走完整的 client.save 结果。
            // 装配要求启用采集的设备必须关联产品，因此先落一行产品资产，与既有用例一致。
            assertEquals("PRODUCT", client.save(IotProduct { id = 1; name = "Compression product"; createTime = LocalDateTime.now() }).modifiedEntity.nodeType)
            assertEquals("DEVICE", client.save(IotDevice { id = 9; name = "Compression device"; status = 1; createTime = LocalDateTime.now() }).modifiedEntity.nodeType)
            val model = services.models.publish(
                ModelPublishInput("meter", """{"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"Meter","properties":{"flat":{"type":"number","readOnly":false},"raw":{"type":"number","readOnly":false}}}"""),
            )
            val device = AssemblyOwner(AssemblyKind.DEVICE, "9")
            // flat 设 0.5% 精度，raw 不设精度。
            val view = services.writer.save(device, AssemblyConfiguration("0", model.id, "1",
                connections = listOf(ConnectionConfiguration("draft:main", "Example", "example", "example", "example://localhost")),
                properties = listOf(
                    PropertyConfiguration(key = "flat", connectionId = "draft:main", readAddress = "flat", historyPrecision = 0.5),
                    PropertyConfiguration(key = "raw", connectionId = "draft:main", readAddress = "raw"),
                ),
                enabled = true,
            ))
            val connectionId = requireNotNull(view.configuration.connections.single().id)
            val flat = view.configuration.properties.first { it.key == "flat" }
            val raw = view.configuration.properties.first { it.key == "raw" }
            // 精度随装配持久化并可回读。
            val reloaded = services.reader.get(device).configuration.properties.first { it.key == "flat" }
            assertEquals(0.5, reloaded.historyPrecision)

            val start = Instant.now()
            val samples = (0 until 60).map { index ->
                val at = start.plusSeconds(index.toLong())
                // flat 为恒定信号（可完全拟合），raw 每点变化（无法拟合）。
                services.telemetry.append(view, connectionId, listOf(
                    PropertySample(requireNotNull(flat.id), "flat", 10L, 10L, "OK"),
                    PropertySample(requireNotNull(raw.id), "raw", index.toLong(), index.toLong(), "OK"),
                ), at.plusSeconds(1), 0)
                at
            }
            val historyTotal = services.queries.historyPage(device, start.minusSeconds(1), start.plusSeconds(120), 1, 100).total
            // raw 的 60 个点全部落库；flat 被压缩到远少于 60 行。
            assertTrue(historyTotal >= 60, "未设精度的变量必须逐点落库，实际 $historyTotal")
            val flatStored = storedHistory(source, device, "flat")
            assertTrue(flatStored < 60, "恒定信号设 0.5% 精度后应压缩，实际 $flatStored")
            // 最新值不压缩：实时画面必须看到最后一个采样。
            val latest = services.queries.latest(device).first { it.sample.key == "flat" }
            assertEquals(10, (latest.sample.value as Number).toInt())
            void(samples)
        }
    }

    /** 直接从历史表统计某变量的行数，避免用分页口径反推。 */
    private fun storedHistory(source: javax.sql.DataSource, device: AssemblyOwner, key: String): Int {
        return source.connection.use { connection ->
            connection.prepareStatement(
                "SELECT count(*) FROM iot_aggregate_telemetry t JOIN iot_node n ON n.id=t.device_node_id WHERE n.source_id=? AND t.identifier=?",
            ).use { statement ->
                statement.setLong(1, device.id.toLong())
                statement.setString(2, key)
                statement.executeQuery().use { rows -> rows.next(); rows.getInt(1) }
            }
        }
    }

    private fun void(value: Any?) {
        if (value == null) error("占位参数不应为空")
    }

    @Test
    fun `自定义点类型与参数随装配持久化`(@TempDir directory: Path) {
        val config = DatabaseConfig("jdbc:sqlite:${directory.resolve("points.db")}", "", "", "org.sqlite.JDBC", maximumPoolSize = 1)
        DatabaseRuntime.createDataSource(config).use { source ->
            DatabaseRuntime.migrate(source, config)
            val services = AssemblyTestServices(source)
            services.context.tenant = 1
            val client = DatabaseRuntime.createSqlClient(DatabaseRuntime.createConnectionManager(source), config,
                services.context, draftInterceptors = listOf(IotNodeDraftInterceptor()))
            client.save(IotProduct { id = 31; name = "Point product"; createTime = LocalDateTime.now() })
            client.save(IotDevice { id = 32; name = "Point device"; status = 1; createTime = LocalDateTime.now() })
            val model = services.models.publish(ModelPublishInput("point", """{"@context":"https://www.w3.org/2022/wot/td/v1.1","@type":"tm:ThingModel","title":"Point","properties":{"temperature":{"type":"number","readOnly":false}}}"""))
            val device = AssemblyOwner(AssemblyKind.DEVICE, "32")
            // 自定义点类型 + 常用与特殊参数（浮点/字符串/枚举/复选）。
            val view = services.writer.save(device, AssemblyConfiguration("0", model.id, "31",
                connections = listOf(ConnectionConfiguration("draft:main", "Example", "example", "example", "example://localhost")),
                properties = listOf(
                    PropertyConfiguration(
                        key = "temperature", connectionId = "draft:main",
                        readAddress = "temperature", writeAddress = "temperature",
                        pointType = "CUSTOM:boiler_temp",
                        parameters = mapOf(
                            "precision" to 0.5,
                            "unit" to "℃",
                            "mode" to "AUTO",
                            "tags" to listOf("hot", "critical"),
                        ),
                    ),
                ),
                enabled = true,
            ))
            assertEquals("1", view.revision)
            // 回读：自定义点类型与参数应完整保留。
            val reloaded = services.reader.get(device).configuration.properties.single()
            assertEquals("temperature", reloaded.key)
            assertEquals("CUSTOM:boiler_temp", reloaded.pointType)
            assertEquals(0.5, (reloaded.parameters["precision"] as Number).toDouble())
            assertEquals("℃", reloaded.parameters["unit"])
            assertEquals("AUTO", reloaded.parameters["mode"])
            assertEquals(listOf("hot", "critical"), reloaded.parameters["tags"])

            // 未声明自定义内容时（默认点位）回读为默认值。
            val plain = services.writer.save(device, AssemblyConfiguration("1", model.id, "31",
                connections = listOf(ConnectionConfiguration("draft:main", "Example", "example", "example", "example://localhost")),
                properties = listOf(PropertyConfiguration(key = "temperature", connectionId = "draft:main", readAddress = "temperature")),
                enabled = true,
            ))
            assertEquals("2", plain.revision)
            val back = services.reader.get(device).configuration.properties.single()
            assertEquals("NUMERIC", back.pointType)
            assertTrue(back.parameters.isEmpty())
        }
    }
}
