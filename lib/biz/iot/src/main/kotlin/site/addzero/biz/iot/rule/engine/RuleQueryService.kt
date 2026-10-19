package site.addzero.biz.iot.rule.engine

import org.koin.core.annotation.Single
import site.addzero.biz.iot.assembly.AssemblyDatabase
import site.addzero.biz.iot.assembly.ObservationSample
import site.addzero.biz.iot.assembly.instant
import site.addzero.biz.iot.assembly.nullableLong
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
        val devices = database.read { connection ->
            connection.rows("""
                SELECT n.id AS node_id,d.id AS device_id,d.name,d.device_key,d.device_status,d.node_type,
                       d.rated_current,d.topology_limit_current,d.rule_plan_id,p.name AS product_name,pc.name AS product_category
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
        val contexts = when {
            compiled.dsl.scope.rootFact == RuleFactCatalog.POWER_NODE -> buildPowerNodeContexts(devices, samplesByNode, baselineByNode, baseline != null)
            else -> devices.map { device ->
                device.asContext(samplesByNode[device.nodeId].orEmpty()).copy(
                    baselineItems = if (baseline != null) {
                        listOf(device.asEvaluationItem(baselineByNode[device.nodeId].orEmpty()))
                    } else {
                        emptyList()
                    },
                    baselineAvailable = baseline != null,
                )
            }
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

    private fun buildPowerNodeContexts(
        devices: List<StoredDevice>,
        samplesByNode: Map<Long, List<ObservationSample>>,
        baselineByNode: Map<Long, List<ObservationSample>> = emptyMap(),
        baselineRequested: Boolean = false,
    ): List<RuleEvaluationContext> {
        val roots = devices.filter { it.nodeType == LOW_VOLTAGE }
        if (roots.isEmpty()) return emptyList()
        return roots.map { root ->
            val children = devices.filter { device ->
                device.deviceId != root.deviceId &&
                    device.rulePlanId != null && device.rulePlanId == root.rulePlanId &&
                    device.nodeType !in POWER_NODE_TYPES
            }
            val rootSamples = samplesByNode[root.nodeId].orEmpty()
            val rootFacts = root.facts(rootSamples) + mapOf(
                "power.lowVoltageNode.name" to root.name,
                "power.lowVoltageNode.enabled" to true,
                "lowVoltage.productionDeviceCount" to children.size,
            )
            RuleEvaluationContext(
                rootObjectId = root.nodeId.toString(),
                rootObjectName = root.name.ifBlank { "低压受总 ${root.deviceId}" },
                facts = rootFacts,
                samples = rootSamples,
                items = children.map { child -> child.asEvaluationItem(samplesByNode[child.nodeId].orEmpty()) },
                baselineItems = if (baselineRequested) {
                    children.map { child -> child.asEvaluationItem(baselineByNode[child.nodeId].orEmpty()) }
                } else {
                    emptyList()
                },
                baselineAvailable = baselineRequested,
            )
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
        deviceId = row.getLong("device_id"),
        name = row.getString("name").orEmpty(),
        code = row.getString("device_key"),
        status = row.getString("device_status"),
        nodeType = row.getString("node_type"),
        ratedCurrent = row.getObject("rated_current")?.let { (it as Number).toDouble() },
        topologyLimitCurrent = row.getObject("topology_limit_current")?.let { (it as Number).toDouble() },
        rulePlanId = row.nullableLong("rule_plan_id"),
        productName = row.getString("product_name"),
        productCategory = row.getString("product_category"),
    )

    private fun StoredDevice.asContext(samples: List<ObservationSample>) = RuleEvaluationContext(
        rootObjectId = nodeId.toString(),
        rootObjectName = name.ifBlank { code ?: "设备 $deviceId" },
        facts = facts(samples),
        samples = samples,
    )

    private fun StoredDevice.asEvaluationItem(samples: List<ObservationSample>) = RuleEvaluationItem(
        id = nodeId.toString(),
        name = name.ifBlank { code ?: "设备 $deviceId" },
        facts = facts(samples),
        samples = samples,
    )

    private fun StoredDevice.facts(samples: List<ObservationSample>): Map<String, Any?> {
        val current = samples.lastOrNull { isCurrentSample(it.sample.key) }?.sample?.value
        return mapOf(
            "device.name" to name,
            "device.code" to code,
            "device.status" to normalizeStatus(status),
            "device.nodeType" to nodeType,
            "device.ratedCurrent" to ratedCurrent,
            "device.topologyLimitCurrent" to topologyLimitCurrent,
            "device.product.name" to productName,
            "device.product.category" to productCategory,
            "device.currentAmpere" to current,
            "device.currentPlanBaseCurrentAmpere" to (topologyLimitCurrent ?: ratedCurrent),
        )
    }

    private fun isCurrentSample(identifier: String): Boolean =
        identifier == "currentAmpere" || identifier.endsWith(".currentAmpere") || identifier == "current"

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
        val nodeType: String?,
        val ratedCurrent: Double?,
        val topologyLimitCurrent: Double?,
        val rulePlanId: Long?,
        val productName: String?,
        val productCategory: String?,
    )

    private data class DeviceSample(val nodeId: Long, val sample: ObservationSample)

    private companion object {
        const val LOW_VOLTAGE = "low_voltage"
        val POWER_NODE_TYPES = setOf("substation", "low_voltage", "switch", "cable", "cabinet")
    }
}
