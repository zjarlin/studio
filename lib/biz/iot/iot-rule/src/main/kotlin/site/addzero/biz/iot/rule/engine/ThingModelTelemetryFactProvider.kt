package site.addzero.biz.iot.rule.engine

import org.koin.core.annotation.Single
import org.slf4j.LoggerFactory
import site.addzero.biz.iot.assembly.AssemblyDatabase
import site.addzero.biz.iot.assembly.rows
import site.addzero.iot.model.InteractionKind
import site.addzero.iot.model.ThingInteraction
import site.addzero.iot.model.ThingModels

/**
 * 把物模型属性定义注册为规则引擎的遥测事实。
 *
 * 目录由 RuleFactCatalog 在打开规则编辑器时刷新，新增物模型属性无需重启即可出现在下拉。
 * 事实编码统一为 device.telemetry.<属性标识>，运行时由 RuleQueryService 按窗口内采样取值。
 * 这里不内置任何行业属性名，属性名、类型与单位都来自库里的 WoT TM 文档定义。
 *
 * 物模型已迁到新架构：本体模型经设备/产品节点的 MODEL 关系挂到 `iot_model_document`，
 * 组件实例经 COMPONENT 关系挂各自模型；旧表 `iot_thing_model` 不再作为事实来源。
 * 组件属性标识带 `组件键.实例键.` 前缀，与采集侧聚合表写入的完整键保持一致。
 */
@Single(binds = [RuleFactProvider::class])
class ThingModelTelemetryFactProvider(
    private val database: AssemblyDatabase,
) : RuleFactProvider {
    override val domain = "thing-model-telemetry"

    private val logger = LoggerFactory.getLogger(javaClass)

    @Volatile
    private var definedPropertyCount = 0

    @Volatile
    private var observedIdentifierCount = 0

    @Volatile
    private var lastError: String? = null

    /**
     * 模型定义和观测表分别兜底：任一侧查库失败只丢失该侧数据，另一侧仍可注册。
     * 失败必须记日志并写入探针，否则界面上"没注册"和"没数据"完全无法区分。
     */
    override fun facts(): List<RuleFactDefinition> {
        lastError = null
        val defined = runCatching { database.read { connection -> modelProperties(connection) } }
            .onFailure { error ->
                lastError = "模型属性读取失败：${error.message}"
                logger.warn("物模型属性目录读取失败，本次仅注册观测到的标识", error)
            }
            .getOrDefault(emptyList())
        definedPropertyCount = defined.size

        // 观测表可能尚未建好或无遥测数据；查询失败不能拖垮物模型属性定义本身。
        val observed = runCatching {
            database.read { connection ->
                connection.rows("SELECT identifier, value FROM iot_aggregate_latest") { row ->
                    row.getString("identifier") to runCatching {
                        row.getString("value")?.let { database.mapper.readValue(it, Any::class.java) }
                    }.getOrNull()
                }.toMap()
            }
        }.onFailure { error ->
            val message = "观测标识读取失败：${error.message}"
            lastError = lastError?.let { "$it; $message" } ?: message
            logger.warn("遥测观测标识读取失败，本次仅注册模型定义的属性", error)
        }.getOrDefault(emptyMap())
        observedIdentifierCount = observed.size

        val definedByIdentifier = defined.associateBy { it.identifier }
        return (definedByIdentifier.map { (identifier, property) ->
            definition(
                identifier = identifier,
                displayName = property.title,
                dataType = property.dataType,
                unit = property.unit,
                sampleValue = observed[identifier],
            )
        } + observed.filterKeys { it !in definedByIdentifier }.map { (identifier, value) ->
            definition(identifier = identifier, displayName = null, dataType = null, unit = null, sampleValue = value)
        }).distinctBy { it.code }
    }

    override fun diagnostics(): Map<String, Any?> = mapOf(
        "definedPropertyCount" to definedPropertyCount,
        "observedIdentifierCount" to observedIdentifierCount,
        "lastError" to lastError,
    )

    /**
     * 读取当前租户下全部装配资产的有效属性：本体模型直接标识，组件模型带实例前缀。
     * 与装配侧 `AssemblyReader.interactions` / `ThingModels.compose` 同口径，只是按属性聚合到目录。
     */
    private fun modelProperties(connection: java.sql.Connection): List<DefinedProperty> = buildList {
        // 本体：设备/产品节点经 MODEL 关系直接挂模型。
        val core = connection.rows("""
            SELECT m.document
            FROM iot_node n
            JOIN base_node_relation r ON r.from_node_id=n.id AND r.relation='MODEL'
            JOIN iot_model_document m ON m.id=r.to_node_id
            WHERE n.archived=false AND (n.tenant_id IS NULL OR n.tenant_id IS NOT DISTINCT FROM ?)
        """.trimIndent(), database.tenantId) { it.getString("document") }
        core.forEach { document ->
            addAll(parseProperties(document, prefix = ""))
        }
        // 组件实例：设备/产品 → COMPONENT 实例 → MODEL 模型，前缀为 组件键.实例键.
        val components = connection.rows("""
            SELECT c.component_key, c.instance_key, m.document
            FROM iot_node n
            JOIN base_node_relation o ON o.from_node_id=n.id AND o.relation='COMPONENT'
            JOIN iot_component_instance c ON c.id=o.to_node_id
            JOIN base_node_relation r ON r.from_node_id=c.id AND r.relation='MODEL'
            JOIN iot_model_document m ON m.id=r.to_node_id
            WHERE n.archived=false AND (n.tenant_id IS NULL OR n.tenant_id IS NOT DISTINCT FROM ?)
        """.trimIndent(), database.tenantId) {
            ComponentModel(it.getString("component_key"), it.getString("instance_key"), it.getString("document"))
        }
        components.forEach { component ->
            val prefix = "${component.componentKey}.${component.instanceKey}."
            addAll(parseProperties(component.document, prefix))
        }
    }

    private fun parseProperties(document: String?, prefix: String): List<DefinedProperty> {
        if (document.isNullOrBlank()) return emptyList()
        val definition = try {
            ThingModels.parse(document)
        } catch (error: Exception) {
            logger.warn("物模型文档解析失败，跳过该模型的属性注册：{}", error.message)
            return emptyList()
        }
        return definition.interactions.filter { it.kind == InteractionKind.PROPERTY }.map { interaction ->
            DefinedProperty(
                identifier = prefix + interaction.key,
                title = interaction.title,
                dataType = wotType(interaction),
                unit = interaction.unit,
            )
        }
    }

    /**
     * 作用对象目录：产品/设备节点 + 每个节点实际挂载/上报的属性事实编码。
     * 前端先选对象再选属性，编译器也据此校验属性归属；查库失败只让 targets 为空，不影响 facts 注册。
     */
    override fun targets(): List<RuleCatalogTarget> = runCatching {
        database.read { connection ->
            val propertiesByNode = mutableMapOf<Long, MutableSet<String>>()
            connection.rows("""
                SELECT n.id AS node_id,m.document
                FROM iot_node n
                JOIN base_node_relation r ON r.from_node_id=n.id AND r.relation='MODEL'
                JOIN iot_model_document m ON m.id=r.to_node_id
                WHERE n.archived=false AND (n.tenant_id IS NULL OR n.tenant_id IS NOT DISTINCT FROM ?)
            """.trimIndent(), database.tenantId) { row ->
                propertiesByNode.getOrPut(row.getLong("node_id")) { linkedSetOf() } +=
                    parseProperties(row.getString("document"), "").map { "$CODE_PREFIX${it.identifier}" }
            }
            connection.rows("""
                SELECT n.id AS node_id,c.component_key,c.instance_key,m.document
                FROM iot_node n
                JOIN base_node_relation o ON o.from_node_id=n.id AND o.relation='COMPONENT'
                JOIN iot_component_instance c ON c.id=o.to_node_id
                JOIN base_node_relation r ON r.from_node_id=c.id AND r.relation='MODEL'
                JOIN iot_model_document m ON m.id=r.to_node_id
                WHERE n.archived=false AND (n.tenant_id IS NULL OR n.tenant_id IS NOT DISTINCT FROM ?)
            """.trimIndent(), database.tenantId) { row ->
                val prefix = "${row.getString("component_key")}.${row.getString("instance_key")}."
                propertiesByNode.getOrPut(row.getLong("node_id")) { linkedSetOf() } +=
                    parseProperties(row.getString("document"), prefix).map { "$CODE_PREFIX${it.identifier}" }
            }
            connection.rows("SELECT device_node_id,identifier FROM iot_aggregate_latest") { row ->
                propertiesByNode.getOrPut(row.getLong("device_node_id")) { linkedSetOf() } +=
                    "$CODE_PREFIX${row.getString("identifier")}"
            }

            val products = connection.rows("""
                SELECT n.id AS node_id,p.name
                FROM iot_node n
                JOIN iot_product p ON n.source_type='iot_product' AND n.source_id=p.id
                WHERE n.archived=false AND p.deleted=0
                  AND (n.tenant_id IS NULL OR n.tenant_id IS NOT DISTINCT FROM ?)
                ORDER BY p.name
                LIMIT 500
            """.trimIndent(), database.tenantId) { row ->
                RuleCatalogTarget(
                    id = row.getLong("node_id").toString(),
                    type = RuleFactCatalog.PRODUCT,
                    name = row.getString("name").orEmpty().ifBlank { "未命名产品" },
                    properties = propertiesByNode[row.getLong("node_id")].orEmpty().toSortedSet().toList(),
                )
            }
            val devices = connection.rows("""
                SELECT n.id AS node_id,d.name,pr.to_node_id AS product_node_id
                FROM iot_node n
                JOIN iot_device d ON n.source_type='iot_device' AND n.source_id=d.id
                LEFT JOIN base_node_relation pr ON pr.from_node_id=n.id AND pr.relation='PRODUCT'
                WHERE n.archived=false AND d.deleted=0
                  AND (n.tenant_id IS NULL OR n.tenant_id IS NOT DISTINCT FROM ?)
                ORDER BY d.name
                LIMIT 2000
            """.trimIndent(), database.tenantId) { row ->
                val productNodeId = row.getLong("product_node_id").takeIf { !row.wasNull() }?.toString()
                RuleCatalogTarget(
                    id = row.getLong("node_id").toString(),
                    type = RuleFactCatalog.DEVICE,
                    name = row.getString("name").orEmpty().ifBlank { "未命名设备" },
                    parentId = productNodeId,
                    properties = propertiesByNode[row.getLong("node_id")].orEmpty().toSortedSet().toList(),
                )
            }
            // 产品本身通常不直接挂模型；把成员设备的属性并入产品，才能先选产品再选属性。
            val productProperties = products.associate { it.id to it.properties.toMutableSet() }
            devices.forEach { device ->
                device.parentId?.let { productProperties[it]?.addAll(device.properties) }
            }
            products.map { it.copy(properties = productProperties[it.id].orEmpty().toSortedSet().toList()) } + devices
        }
    }.onFailure { logger.warn("规则作用对象目录读取失败，本次 targets 为空", it) }.getOrDefault(emptyList())

    /** WoT schema 里的类型在 `schema` JSON 文本中；按标准类型映射规则引擎事实类型。 */
    private fun wotType(interaction: ThingInteraction): String? = runCatching {
        val node = database.mapper.readTree(interaction.schema)
        node?.get("type")?.stringValue()
    }.getOrNull()

    private fun definition(
        identifier: String,
        displayName: String?,
        dataType: String?,
        unit: String?,
        sampleValue: Any?,
    ): RuleFactDefinition {
        val resolvedType = when (dataType?.trim()?.lowercase()) {
            "number", "integer", "float", "double", "long", "decimal" -> RuleFactDataType.NUMBER
            "boolean" -> RuleFactDataType.BOOLEAN
            "string", "text" -> RuleFactDataType.STRING
            else -> when (sampleValue) {
                is Number -> RuleFactDataType.NUMBER
                is Boolean -> RuleFactDataType.BOOLEAN
                else -> RuleFactDataType.STRING
            }
        }
        val operators = when (resolvedType) {
            RuleFactDataType.NUMBER -> RuleFactCatalogSupport.NUMBER_COMPARISONS
            else -> RuleFactCatalogSupport.EQUALITY_COMPARISONS
        }
        return RuleFactCatalogSupport.fact(
            code = "$CODE_PREFIX$identifier",
            name = if (displayName.isNullOrBlank()) identifier else "$displayName（$identifier）",
            description = "物模型属性 $identifier 在窗口内的最新采样值。",
            dataType = resolvedType,
            sourceType = RuleFactSourceType.TELEMETRY,
            rootFact = RuleFactCatalog.DEVICE,
            path = listOf("telemetry", identifier),
            operators = operators,
            unit = unit?.takeIf { it.isNotBlank() },
            aggregatable = resolvedType == RuleFactDataType.NUMBER,
        )
    }

    private data class DefinedProperty(
        val identifier: String,
        val title: String?,
        val dataType: String?,
        val unit: String?,
    )

    private data class ComponentModel(
        val componentKey: String,
        val instanceKey: String,
        val document: String?,
    )

    private companion object {
        const val CODE_PREFIX = "device.telemetry."
    }
}
