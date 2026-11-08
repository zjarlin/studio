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
class RuleQueryService(private val database: AssemblyDatabase) {
    fun load(compiled: CompiledRule, from: Instant, to: Instant, limit: Int): RuleEvaluationBatch {
        require(from < to) { "模拟时间范围必须大于零" }
        require(limit in 1..10_000) { "模拟对象数必须在 1 到 10000 之间" }
        require(compiled.dsl.scope.rootFact == RuleFactCatalog.DEVICE && compiled.dsl.`when`.source == RuleFactCatalog.DEVICE) {
            "当前运行时尚未接入该事实来源，不能使用设备查询代替"
        }
        val devices = database.read { connection ->
            connection.rows("""
                SELECT n.id AS node_id,d.name,d.device_key,d.device_status,p.name AS product_name,pc.name AS product_category
                FROM iot_node n
                JOIN iot_device d ON n.source_type='iot_device' AND n.source_id=d.id
                LEFT JOIN base_node_relation pr ON pr.from_node_id=n.id AND pr.relation='PRODUCT'
                LEFT JOIN iot_node pn ON pn.id=pr.to_node_id
                LEFT JOIN iot_product p ON pn.source_type='iot_product' AND pn.source_id=p.id
                LEFT JOIN iot_product_category pc ON pc.id=p.category_id
                WHERE d.deleted=0 AND NOT n.archived
                  AND (n.tenant_id IS NULL OR n.tenant_id IS NOT DISTINCT FROM ?)
                ORDER BY d.id
                LIMIT ?
            """, database.tenantId, limit, map = ::storedDevice)
        }
        if (devices.isEmpty()) return RuleEvaluationBatch(emptyList(), 0)
        val samples = loadTelemetry(devices.map { it.nodeId }, from, to, compiled.queryPlan.estimatedTelemetryPoints.coerceAtLeast(1000))
        val samplesByNode = samples.groupBy({ it.nodeId }, { it.sample })
        val baseline = baselineRange(compiled, from, to)
        val baselineSamples = baseline?.let { range ->
            loadTelemetry(devices.map { it.nodeId }, range.first, range.second, compiled.queryPlan.estimatedTelemetryPoints.coerceAtLeast(1000))
        }.orEmpty()
        val baselineByNode = baselineSamples.groupBy({ it.nodeId }, { it.sample })
        val contexts = devices.map { device ->
            device.asContext(samplesByNode[device.nodeId].orEmpty()).copy(
                baselineItems = if (baseline != null) {
                    listOf(device.asEvaluationItem(baselineByNode[device.nodeId].orEmpty()))
                } else {
                    emptyList()
                },
                baselineAvailable = baseline != null,
            )
        }
        return RuleEvaluationBatch(contexts, samples.size + baselineSamples.size)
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

    private fun loadTelemetry(nodeIds: List<Long>, from: Instant, to: Instant, limit: Int): List<DeviceSample> = database.read { connection ->
        if (nodeIds.isEmpty()) return@read emptyList()
        val placeholders = nodeIds.joinToString(",") { "?" }
        connection.rows("""
            SELECT l.device_node_id,l.sampled_at,l.identifier,CAST(l.value AS TEXT) AS value,CAST(l.raw_value AS TEXT) AS raw_value,
                   l.quality,l.source_time,l.error
            FROM iot_aggregate_telemetry l
            WHERE l.device_node_id IN ($placeholders)
              AND l.sampled_at>=? AND l.sampled_at<?
            ORDER BY l.device_node_id,l.sampled_at,l.id
            LIMIT ?
        """, *(nodeIds.toTypedArray()), from.utc(), to.utc(), limit) { row ->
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
        name = row.getString("name").orEmpty(),
        code = row.getString("device_key"),
        status = row.getString("device_status"),
        productName = row.getString("product_name"),
        productCategory = row.getString("product_category"),
    )

    private fun StoredDevice.asContext(samples: List<ObservationSample>) = RuleEvaluationContext(
        rootObjectId = nodeId.toString(),
        rootObjectName = name.ifBlank { "未命名设备" },
        facts = facts(),
        samples = samples,
    )

    private fun StoredDevice.asEvaluationItem(samples: List<ObservationSample>) = RuleEvaluationItem(
        id = nodeId.toString(),
        name = name.ifBlank { "未命名设备" },
        facts = facts(),
        samples = samples,
    )

    private fun StoredDevice.facts(): Map<String, Any?> {
        return mapOf(
            "device.name" to name,
            "device.code" to code,
            "device.status" to normalizeStatus(status),
            "device.product.name" to productName,
            "device.product.category" to productCategory,
        )
    }

    private fun normalizeStatus(value: String?): String = when (value?.uppercase()) {
        "1", "ONLINE", "RUNNING" -> "ONLINE"
        "0", "2", "OFFLINE" -> "OFFLINE"
        else -> value?.uppercase() ?: "UNKNOWN"
    }

    private data class StoredDevice(
        val nodeId: Long,
        val name: String,
        val code: String?,
        val status: String?,
        val productName: String?,
        val productCategory: String?,
    )

    private data class DeviceSample(val nodeId: Long, val sample: ObservationSample)

}
