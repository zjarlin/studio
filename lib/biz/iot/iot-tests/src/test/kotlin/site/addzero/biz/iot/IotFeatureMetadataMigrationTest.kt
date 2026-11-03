package site.addzero.biz.iot
import site.addzero.iot.driver.*

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertEquals

class IotFeatureMetadataMigrationTest {
    @Test
    fun `IoT 功能元数据与源码一级目录一致`() {
        val sql = Path.of(MIGRATION_PATH).readText()
        val featureCodes = FEATURE_CODE_REGEX.findAll(sql)
            .map { match -> match.groupValues[1] }
            .toList()
        val packageDirectories = PACKAGE_NAME_REGEX.findAll(sql)
            .map { match -> match.groupValues[1].substringAfterLast('.') }
            .toList()

        assertEquals(EXPECTED_FEATURE_CODES, featureCodes)
        assertEquals(EXPECTED_FEATURE_CODES, packageDirectories)
        assertContains(sql, "'modelCodes', '[\"iotDeviceCommandLog\"]'::JSONB")
        assertContains(sql, "'modelCodes', '[\"iotDeviceEvent\"]'::JSONB")
        assertContains(sql, "'modelCodes', '[\"iotProtocol\"]'::JSONB")
        assertContains(sql, "'modelCodes', '[\"iotFaultAlarm\"]'::JSONB")
        assertContains(sql, "'modelCodes', '[\"iotRule\"]'::JSONB")
        assertContains(sql, "'modelCodes', '[\"iotThingModel\"]'::JSONB")
        assertContains(sql, "'modelCodes', '[\"iotThresholdConfig\"]'::JSONB")
        assertContains(sql, "module ->> 'id' = 'iot'")
    }

    @Test
    fun `规则和告警功能通过增量迁移关联新模型`() {
        val sql = Path.of(RULE_ALARM_FEATURE_MIGRATION_PATH).readText()

        assertContains(sql, "'[\"iotAlertConfig\", \"iotFaultAlarm\"]'::JSONB")
        assertContains(sql, "'[\"iotRule\", \"iotSceneRule\"]'::JSONB")
        assertContains(sql, "WITH ORDINALITY")
    }

    @Test
    fun `巡检计划周期绑定展示型字典`() {
        val sql = Path.of(PATROL_PLAN_CYCLE_DICTIONARY_MIGRATION_PATH).readText()

        assertContains(sql, "'iot_patrol_plan_cycle_type', '巡检计划周期', FALSE")
        assertContains(sql, "(10, 'day', '日')")
        assertContains(sql, "(20, 'week', '周')")
        assertContains(sql, "(30, 'month', '月')")
        assertContains(sql, "(40, 'quarter', '季度')")
        assertContains(sql, "(50, 'year', '年度')")
        assertContains(sql, "form_control = 'select'")
        assertContains(sql, "dict_code = 'iot_patrol_plan_cycle_type'")
    }

    @Test
    fun `故障告警通过租户基模型接入统一过滤器`() {
        val sql = Path.of(TENANT_BASE_MODEL_MIGRATION_PATH).readText()

        assertContains(sql, "'[\"BASE_ENTITY\", \"TENANT\"]'::JSONB")
        assertContains(sql, "model.model_code = 'iotFaultAlarm'")
        assertContains(sql, "field.field_code = 'tenantId'")
    }

    @Test
    fun `IoT 子功能迁移按领域包拆分生成物`() {
        val sql = Path.of(SUBFEATURE_MIGRATION_PATH).readText()

        listOf(
            "inspection.plan",
            "inspection.point",
            "inspection.route",
            "inspection.task",
            "maintenance.task",
            "repair.task",
        ).forEach { featureCode ->
            assertContains(sql, "\"featureCode\":\"$featureCode\"")
        }
        assertContains(sql, "WHEN 'iotPatrolTask' THEN 'site.addzero.biz.iot.inspection.task'")
        assertContains(sql, "WHEN 'iotMaintenanceTask' THEN 'site.addzero.biz.iot.maintenance.task'")
        assertContains(sql, "WHEN 'iotRepairTaskRecord' THEN 'site.addzero.biz.iot.repair.task'")
        assertContains(sql, "'site.addzero.biz.iot.inspection.task.generated.entity.IotPatrolTask'")
        assertContains(sql, "'site.addzero.biz.iot.repair.task.generated.entity.IotRepairTask'")
    }

    @Test
    fun `IoT 子功能迁移清除最后一个旧维修记录类型引用`() {
        val sql = Path.of(TYPE_REFERENCE_MIGRATION_PATH).readText()

        assertContains(sql, "site.addzero.biz.iot.repair.generated.IotRepairTaskRecord")
        assertContains(sql, "site.addzero.biz.iot.repair.task.generated.entity.IotRepairTaskRecord")
        assertContains(sql, "UPDATE lowcode_model")
        assertContains(sql, "UPDATE lowcode_api_contract")
    }

    @Test
    fun `工单子类型最终迁移删除旧别名和 Resolver`() {
        val sql = Path.of(WORK_ORDER_ALIAS_REMOVAL_MIGRATION_PATH).readText()

        assertContains(sql, "ARRAY['status', 'taskNo']")
        assertContains(sql, "property.value ->> 'propertyCode'")
        assertContains(sql, "NOT IN ('taskStatus', 'status', 'taskNo')")
        assertContains(sql, "'\"workOrderStatus\"'::JSONB")
    }

    @Test
    fun `维修任务详情元数据使用中文业务名称`() {
        val sql = Path.of(REPAIR_TASK_RECORD_LOCALIZATION_MIGRATION_PATH).readText()

        assertContains(sql, "name = 'IoT 维修任务详情'")
        assertContains(sql, "'{displayName}'")
        assertContains(sql, "'{description}'")
        assertContains(sql, "model_code = 'iotRepairTaskRecord'")
    }

    @Test
    fun `IoT 元数据本地化迁移按功能归属同步结构化描述`() {
        val sql = Path.of(IOT_METADATA_LOCALIZATION_MIGRATION_PATH).readText()
        val completionSql = Path.of(IOT_METADATA_LOCALIZATION_COMPLETION_MIGRATION_PATH).readText()

        assertContains(sql, "library.spec ->> 'dependency' = '//lib/biz/iot'")
        assertContains(sql, "('iotDevice', 'config', '协议连接配置')")
        assertContains(sql, "('iotDevice', 'parentRelations', '从当前设备出发的关系')")
        assertContains(sql, "('iotDevice', 'childrenRelations', '指向当前设备的关系')")
        assertContains(sql, "('iotDevice', 'project', '所属项目')")
        assertContains(sql, "('iotRepairTaskRecord', 'handleContent', '处理内容')")
        assertContains(sql, "'transientProperties', 'categoryBreadcrumbs', '设备分类面包屑'")
        assertContains(sql, "'formulaProperties', 'deviceCount', '设备数量'")
        assertContains(sql, "property.value ->> 'propertyCode'")
        assertContains(sql, "property.value ->> 'name'")
        assertContains(sql, "query_field.value ->> 'propertyName'")
        assertContains(sql, "'{description}'")
        assertContains(sql, "WITH ORDINALITY")
        assertContains(completionSql, "library.spec ->> 'dependency' = '//lib/biz/iot'")
        assertContains(completionSql, "('iotRepairTaskRecord', '实体源码由版本化低代码元数据生成。')")
        assertContains(completionSql, "('command', '操作命令')")
        assertContains(completionSql, "('id', '编号')")
        assertContains(completionSql, "('pageSize', '每页条数')")
        assertContains(completionSql, "translation.parameter_name = parameter.value ->> 'name'")
        assertContains(completionSql, "updated_contracts")
        assertContains(completionSql, "WITH ORDINALITY")
    }
}

private val EXPECTED_FEATURE_CODES = listOf(
    "alarm",
    "command",
    "device",
    "event",
    "inspection",
    "maintenance",
    "prediction",
    "product",
    "protocol",
    "repair",
    "rule",
    "stats",
    "thing",
    "threshold",
    "workorder",
)

private val FEATURE_CODE_REGEX = Regex("'featureCode', '([^']+)'")
private val PACKAGE_NAME_REGEX = Regex("'packageName', '([^']+)'")
private const val MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/migration/V20260818_201000__iot_feature_directories.sql"
private const val RULE_ALARM_FEATURE_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/migration/V20260818_205100__iot_rule_alarm_feature_models.sql"
private const val PATROL_PLAN_CYCLE_DICTIONARY_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/migration/V20260820_100000__iot_patrol_plan_cycle_dictionary.sql"
private const val TENANT_BASE_MODEL_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/migration/V20260821_180000__use_tenant_base_model.sql"
private const val SUBFEATURE_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/migration/V20260822_091000__split_iot_subfeatures.sql"
private const val TYPE_REFERENCE_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/migration/V20260822_093000__normalize_iot_subfeature_type_references.sql"
private const val WORK_ORDER_ALIAS_REMOVAL_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/migration/V20260822_094000__remove_iot_work_order_legacy_aliases.sql"
private const val REPAIR_TASK_RECORD_LOCALIZATION_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/migration/V20260824_081500__localize_iot_repair_task_record.sql"
private const val IOT_METADATA_LOCALIZATION_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/migration/V20260825_120000__localize_iot_metadata.sql"
private const val IOT_METADATA_LOCALIZATION_COMPLETION_MIGRATION_PATH =
    "../iot-contracts/src/main/lowcode-metadata/db/migration/V20260825_121220__complete_iot_metadata_localization.sql"
