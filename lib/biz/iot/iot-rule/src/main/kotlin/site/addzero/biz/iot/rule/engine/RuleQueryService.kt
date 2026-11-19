package site.addzero.biz.iot.rule.engine

import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.AssemblyDatabase
import site.addzero.biz.iot.assembly.ObservationSample
import site.addzero.biz.iot.assembly.instant
import site.addzero.biz.iot.assembly.rows
import site.addzero.biz.iot.assembly.utc
import site.addzero.iot.runtime.PropertySample
import java.sql.ResultSet
import java.time.Duration
import java.time.Instant

data class RuleEvaluationBatch(
    val contexts: List<RuleEvaluationContext>,
    val estimatedTelemetryPoints: Int,
)

@Single
class RuleQueryService(
    private val database: AssemblyDatabase,
    private val catalog: RuleFactCatalog,
) {
    fun load(compiled: CompiledRule, from: Instant, to: Instant, limit: Int): RuleEvaluationBatch {
        require(from < to) { "模拟时间范围必须大于零" }
        require(limit in 1..10_000) { "模拟对象数必须在 1 到 10000 之间" }
        val rootFact = compiled.dsl.scope.rootFact
        val source = compiled.dsl.`when`.source
        // 产品来源的取数仍是设备成员集合，由 rootFact=PRODUCT 分派；其余来源不得冒充。
        require(source == RuleFactCatalog.DEVICE || (source == RuleFactCatalog.PRODUCT && rootFact == RuleFactCatalog.PRODUCT)) {
            "当前运行时尚未接入事实来源 $source，不能使用设备查询代替"
        }
        require(rootFact == RuleFactCatalog.DEVICE || rootFact == RuleFactCatalog.PRODUCT) {
            "当前运行时只支持设备与产品根对象，不支持 $rootFact"
        }
        val devices = loadDevices(compiled.dsl.scope.targets, limit)
        if (devices.isEmpty()) return RuleEvaluationBatch(emptyList(), 0)

        // 只取规则实际引用到的遥测标识，避免全量采样拖垮周期任务。
        val telemetryFields = compiled.queryPlan.telemetryFields.mapNotNull { code ->
            catalog.findFact(code)?.path?.lastOrNull()?.let { code to it }
        }.toMap()
        val telemetryIdentifiers = telemetryFields.values.toSortedSet()
        val sampleLimit = maxOf(limit, compiled.queryPlan.estimatedTelemetryPoints.coerceAtLeast(1000))
        val nodeIds = devices.map { it.nodeId }
        val samples = loadTelemetry(nodeIds, from, to, sampleLimit, telemetryIdentifiers)
        val samplesByNode = samples.groupBy({ it.nodeId }, { it.sample })
        val baseline = baselineRange(compiled, from, to)
        val baselineSamples = baseline?.let { range ->
            loadTelemetry(nodeIds, range.first, range.second, sampleLimit, telemetryIdentifiers)
        }.orEmpty()
        val baselineByNode = baselineSamples.groupBy({ it.nodeId }, { it.sample })

        // 聚合求值依赖 items：每个成员设备一个 item，facts 必须带上该设备的遥测值。
        val itemsByNode = devices.associate { device ->
            val deviceSamples = samplesByNode[device.nodeId].orEmpty()
            device.nodeId to device.asEvaluationItem(deviceSamples, telemetryFacts(deviceSamples, telemetryFields))
        }
        val baselineItemsByNode = devices.associate { device ->
            val deviceSamples = baselineByNode[device.nodeId].orEmpty()
            device.nodeId to device.asEvaluationItem(deviceSamples, telemetryFacts(deviceSamples, telemetryFields))
        }
        val baselineAvailable = baseline != null

        val contexts = if (compiled.dsl.`when`.type == RuleWhenType.AGGREGATE) {
            if (rootFact == RuleFactCatalog.PRODUCT) {
                // 产品维度：每个产品一个求值上下文，item 为其下设备，having 统计命中比例/数量。
                devices.filter { it.productNodeId != null }.groupBy { it.productNodeId }.map { (productNodeId, members) ->
                    val representative = members.first()
                    RuleEvaluationContext(
                        // 产品不是设备：前缀确保后续 createAlarm 不会把产品节点编号当成 device_id。
                        rootObjectId = "product:${representative.productId ?: productNodeId}",
                        rootObjectName = representative.productName ?: "产品 $productNodeId",
                        facts = scopeFacts(representative, members.size),
                        items = members.mapNotNull { itemsByNode[it.nodeId] },
                        baselineItems = if (baselineAvailable) members.mapNotNull { baselineItemsByNode[it.nodeId] } else emptyList(),
                        baselineAvailable = baselineAvailable,
                    )
                }
            } else {
                // 设备维度聚合：整批设备作为一个集合求值，避免只对单台设备统计比例。
                listOf(
                    RuleEvaluationContext(
                        rootObjectId = "device-scope",
                        rootObjectName = "全部设备（${devices.size} 台）",
                        facts = mapOf("scopeTarget" to "全部设备", "memberCount" to devices.size),
                        items = devices.mapNotNull { itemsByNode[it.nodeId] },
                        baselineItems = if (baselineAvailable) devices.mapNotNull { baselineItemsByNode[it.nodeId] } else emptyList(),
                        baselineAvailable = baselineAvailable,
                    ),
                )
            }
        } else {
            // 单条件规则仍逐设备求值；根对象=产品时即为"任一成员设备命中"。
            devices.map { device ->
                val deviceSamples = samplesByNode[device.nodeId].orEmpty()
                device.asContext(deviceSamples, telemetryFacts(deviceSamples, telemetryFields)).copy(
                    items = listOfNotNull(itemsByNode[device.nodeId]),
                    baselineItems = if (baselineAvailable) listOfNotNull(baselineItemsByNode[device.nodeId]) else emptyList(),
                    baselineAvailable = baselineAvailable,
                )
            }
        }
        return RuleEvaluationBatch(contexts, samples.size + baselineSamples.size)
    }

    /** 按作用对象过滤设备；产品与设备同时选择时取并集。 */
    private fun loadDevices(targets: RuleScopeTargetsDsl?, limit: Int): List<StoredDevice> {
        val conditions = mutableListOf<String>()
        val params = mutableListOf<Any?>()
        targets?.deviceIds?.takeIf { it.isNotEmpty() }?.let { ids ->
            val nodeIds = ids.map { it.toLongOrNull() ?: throw IllegalArgumentException("作用设备编号不合法：$it") }
            conditions += "n.id IN (${nodeIds.joinToString(",") { "?" }})"
            params.addAll(nodeIds)
        }
        targets?.productIds?.takeIf { it.isNotEmpty() }?.let { ids ->
            val nodeIds = ids.map { it.toLongOrNull() ?: throw IllegalArgumentException("作用产品编号不合法：$it") }
            conditions += "pr.to_node_id IN (${nodeIds.joinToString(",") { "?" }})"
            params.addAll(nodeIds)
        }
        val targetFilter = if (conditions.isEmpty()) "" else " AND (${conditions.joinToString(" OR ")})"
        return database.read { connection ->
            connection.rows("""
                SELECT n.id AS node_id,d.id AS device_id,d.name,d.device_key,d.device_status,
                       pn.id AS product_node_id,p.id AS product_id,p.name AS product_name,p.product_key AS product_key,pc.name AS product_category
                FROM iot_node n
                JOIN iot_device d ON n.source_type='iot_device' AND n.source_id=d.id
                LEFT JOIN base_node_relation pr ON pr.from_node_id=n.id AND pr.relation='PRODUCT'
                LEFT JOIN iot_node pn ON pn.id=pr.to_node_id
                LEFT JOIN iot_product p ON pn.source_type='iot_product' AND pn.source_id=p.id
                LEFT JOIN iot_product_category pc ON pc.id=p.category_id
                WHERE d.deleted=0 AND NOT n.archived
                  AND (n.tenant_id IS NULL OR n.tenant_id IS NOT DISTINCT FROM ?)
                  $targetFilter
                ORDER BY d.id
                LIMIT ?
            """, database.tenantId, *params.toTypedArray(), limit, map = ::storedDevice)
        }
    }

    /** 按基线类型推导需要读取的历史窗口；无法推导时返回 null。 */
    private fun baselineRange(compiled: CompiledRule, from: Instant, to: Instant): Pair<Instant, Instant>? {
        val baseline = compiled.queryPlan.baseline ?: return null
        val span = Duration.between(from, to)
        return when (baseline.kind) {
            RuleBaselineKind.PREVIOUS_PERIOD -> from.minus(span) to from
            RuleBaselineKind.SAME_PERIOD_LAST_YEAR -> from.minus(Duration.ofDays(365)) to to.minus(Duration.ofDays(365))
            RuleBaselineKind.FIXED_PERIOD -> {
                val offset = baseline.offset?.let(Duration::parse) ?: return null
                from.minus(offset) to to.minus(offset)
            }
        }
    }

    private fun loadTelemetry(
        nodeIds: List<Long>,
        from: Instant,
        to: Instant,
        limit: Int,
        identifiers: Set<String> = emptySet(),
    ): List<DeviceSample> = database.read { connection ->
        if (nodeIds.isEmpty()) return@read emptyList()
        val placeholders = nodeIds.joinToString(",") { "?" }
        val identifierFilter = if (identifiers.isEmpty()) "" else
            " AND l.identifier IN (${identifiers.joinToString(",") { "?" }})"
        val params = buildList<Any?> {
            addAll(nodeIds)
            if (identifiers.isNotEmpty()) addAll(identifiers)
            add(from.utc())
            add(to.utc())
            add(limit)
        }
        connection.rows("""
            SELECT l.device_node_id,l.sampled_at,l.identifier,CAST(l.value AS TEXT) AS value,CAST(l.raw_value AS TEXT) AS raw_value,
                   l.quality,l.source_time,l.error
            FROM iot_aggregate_telemetry l
            WHERE l.device_node_id IN ($placeholders)$identifierFilter
              AND l.sampled_at>=? AND l.sampled_at<?
            ORDER BY l.device_node_id,l.sampled_at,l.id
            LIMIT ?
        """, *params.toTypedArray()) { row ->
            DeviceSample(
                nodeId = row.getLong("device_node_id"),
                sample = ObservationSample(
                    id = row.getString("sampled_at"),
                    sampledAt = requireNotNull(row.instant("sampled_at")),
                    sample = PropertySample(
                        propertyId = row.getString("identifier"),
                        key = row.getString("identifier"),
                        value = row.getString("value")?.let { database.mapper.readValue(it, Any::class.java) },
                        rawValue = row.getString("raw_value")?.let { database.mapper.readValue(it, Any::class.java) },
                        quality = row.getString("quality"),
                        sourceTimeMillis = row.instant("source_time")?.toEpochMilli(),
                        error = row.getString("error"),
                    ),
                ),
            )
        }
    }

    private fun storedDevice(row: ResultSet) = StoredDevice(
        nodeId = row.getLong("node_id"),
        deviceId = row.getLong("device_id"),
        name = row.getString("name").orEmpty(),
        code = row.getString("device_key"),
        status = row.getString("device_status"),
        productNodeId = row.getLong("product_node_id").takeIf { !row.wasNull() },
        productId = row.getLong("product_id").takeIf { !row.wasNull() },
        productName = row.getString("product_name"),
        productKey = row.getString("product_key"),
        productCategory = row.getString("product_category"),
    )

    private fun scopeFacts(device: StoredDevice, memberCount: Int): Map<String, Any?> = mapOf(
        "product.name" to device.productName,
        "product.key" to device.productKey,
        "product.category" to device.productCategory,
        "scopeTarget" to (device.productName ?: "产品 ${device.productNodeId}"),
        "memberCount" to memberCount,
    )

    private fun StoredDevice.asContext(samples: List<ObservationSample>, telemetry: Map<String, Any?> = emptyMap()) = RuleEvaluationContext(
        // 告警写入 iot_fault_alarm.device_id，必须用资产主键而非图节点编号。
        rootObjectId = deviceId.toString(),
        rootObjectName = name.ifBlank { "未命名设备" },
        facts = facts() + telemetry,
        samples = samples,
    )

    /** 窗口内每条遥测取最新一条非空采样；没有采样时事实缺失，比较结果为 false，不按零值兜底。 */
    private fun telemetryFacts(samples: List<ObservationSample>, fields: Map<String, String>): Map<String, Any?> {
        if (fields.isEmpty()) return emptyMap()
        val latest = linkedMapOf<String, Any?>()
        for (sample in samples) {
            val property = sample.sample
            if (property.key !in fields.values || property.quality.equals("BAD", ignoreCase = true)) continue
            val value = property.value ?: property.rawValue ?: continue
            latest[property.key] = value
        }
        return fields.mapNotNull { (code, identifier) -> latest[identifier]?.let { code to it } }.toMap()
    }

    private fun StoredDevice.asEvaluationItem(
        samples: List<ObservationSample>,
        telemetry: Map<String, Any?> = emptyMap(),
    ) = RuleEvaluationItem(
        id = deviceId.toString(),
        name = name.ifBlank { "未命名设备" },
        facts = facts() + telemetry,
        samples = samples,
    )

    private fun StoredDevice.facts(): Map<String, Any?> {
        return mapOf(
            "device.name" to name,
            "device.code" to code,
            "device.status" to normalizeStatus(status),
            "device.product.name" to productName,
            "device.product.category" to productCategory,
            // 产品根对象的事实来源仍逐设备求值；同时暴露 product.* 便于跨来源条件引用。
            "product.name" to productName,
            "product.key" to productKey,
            "product.category" to productCategory,
        )
    }

    private fun normalizeStatus(value: String?): String = when (value?.uppercase()) {
        "1", "ONLINE", "RUNNING" -> "ONLINE"
        "0", "2", "OFFLINE" -> "OFFLINE"
        else -> value?.uppercase() ?: "UNKNOWN"
    }

    private data class StoredDevice(
        val nodeId: Long,
        val deviceId: Long,
        val name: String,
        val code: String?,
        val status: String?,
        val productNodeId: Long?,
        val productId: Long?,
        val productName: String?,
        val productKey: String?,
        val productCategory: String?,
    )

    private data class DeviceSample(val nodeId: Long, val sample: ObservationSample)

}
