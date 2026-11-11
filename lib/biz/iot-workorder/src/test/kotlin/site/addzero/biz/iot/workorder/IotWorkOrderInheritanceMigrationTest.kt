package site.addzero.biz.iot.workorder
import site.addzero.iot.driver.*

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains

class IotWorkOrderInheritanceMigrationTest {
    @Test
    fun `metadata defines one joined root and four concrete subtypes`() {
        val sql = Path.of(METADATA_MIGRATION_PATH).readText()

        assertContains(sql, "'iotWorkOrder'")
        assertContains(sql, "'strategy', 'JOINED'")
        assertContains(sql, "'discriminatorField', 'workOrderType'")
        assertContains(sql, "'joinedTableDissociateAction', 'LAX'")
        listOf("MAINTENANCE", "REPAIR", "PATROL", "MALFUNCTION").forEach { value ->
            assertContains(sql, "'$value'")
        }
        assertContains(sql, "field.field_code IN ('deleted', 'tenantId')")
    }

    @Test
    fun `runtime migration guards shared ids and creates cascading joined tables`() {
        val sql = Path.of(RUNTIME_MIGRATION_PATH).readText()

        assertContains(sql, "HAVING COUNT(*) > 1")
        assertContains(sql, "CREATE TABLE IF NOT EXISTS iot_work_order")
        assertContains(sql, "work_order_type VARCHAR(32) NOT NULL")
        assertContains(sql, "FOREIGN KEY (id) REFERENCES iot_work_order (id) ON DELETE CASCADE")
        assertContains(sql, "DROP COLUMN IF EXISTS tenant_id")
        assertContains(sql, "DROP COLUMN IF EXISTS deleted")
    }

    @Test
    fun `metadata moves common work order fields to root then removes legacy aliases`() {
        val sql = Path.of(COMMON_FIELDS_METADATA_MIGRATION_PATH).readText()
        val repairSql = Path.of(COMMON_FIELDS_QUERY_REPAIR_MIGRATION_PATH).readText()
        val fetchAliasSql = Path.of(COMMON_FIELDS_FETCH_ALIAS_MIGRATION_PATH).readText()
        val normalizedFetchSql = Path.of(COMMON_FIELDS_NORMALIZED_FETCH_MIGRATION_PATH).readText()
        val readOnlyRouteSql = Path.of(COMMON_FIELDS_READ_ONLY_ROUTE_MIGRATION_PATH).readText()
        val aliasRemovalSql = Path.of(COMMON_FIELDS_ALIAS_REMOVAL_MIGRATION_PATH).readText()
        val statusTypeSql = Path.of(WORK_ORDER_STATUS_TYPE_MIGRATION_PATH).readText()

        listOf("orderNo", "title", "workOrderStatus").forEach { field ->
            assertContains(sql, "'$field'")
        }
        assertContains(sql, "'device'")
        assertContains(sql, "\"kind\":\"RESOLVER\"")
        assertContains(sql, "('iotPatrolTask', 'taskNo', 'orderNo')")
        assertContains(sql, "('iotRepairTask', 'taskStatus', 'workOrderStatus')")
        assertContains(sql, "'[\"device.*\", \"deviceId\"]'")
        assertContains(repairSql, "query_operator = 'LIKE'")
        assertContains(repairSql, "query.query_code = 'keyword'")
        assertContains(fetchAliasSql, "'[\"taskStatus\"]'")
        assertContains(fetchAliasSql, "'[\"status\", \"taskNo\"]'")
        assertContains(fetchAliasSql, "'[\"device.*\", \"deviceId\", \"taskStatus\", \"status\", \"taskNo\"]'")
        assertContains(normalizedFetchSql, "'iotMaintenanceTask'")
        assertContains(normalizedFetchSql, "'iotRepairTask'")
        assertContains(normalizedFetchSql, "'iotPatrolTask'")
        assertContains(normalizedFetchSql, "'iotMalfunction'")
        assertContains(readOnlyRouteSql, "'[\"GET\", \"LIST_BY_CONDITION\", \"PAGE\", \"SIMPLE_LIST\"]'")
        assertContains(aliasRemovalSql, "ARRAY['status', 'taskNo']")
        assertContains(aliasRemovalSql, "NOT IN ('taskStatus', 'status', 'taskNo')")
        assertContains(statusTypeSql, "site.addzero.biz.iot.workorder.generated.enums.IotWorkOrderStatus")
        assertContains(statusTypeSql, "WHERE kotlin_type = 'site.addzero.biz.iot.workorder.IotWorkOrderStatus'")
    }

    @Test
    fun `runtime migration backfills root fields before dropping subtype columns`() {
        val sql = Path.of(COMMON_FIELDS_RUNTIME_MIGRATION_PATH).readText()

        assertContains(sql, "ADD COLUMN IF NOT EXISTS order_no TEXT")
        assertContains(sql, "ADD COLUMN IF NOT EXISTS status INTEGER")
        assertContains(sql, "COUNT(repair_work_order.id) = 0 THEN 0")
        assertContains(sql, "CHECK (status IS NULL OR status BETWEEN 0 AND 4)")
        assertContains(sql, "DROP COLUMN IF EXISTS task_no")
        assertContains(sql, "DROP COLUMN IF EXISTS device_id")
        assertContains(sql, "idx_iot_work_order_device")
    }
}

private const val METADATA_MIGRATION_PATH =
    "../iot/iot-contracts/src/main/lowcode-metadata/db/migration/V20260818_210000__iot_work_order_inheritance_metadata.sql"
private const val RUNTIME_MIGRATION_PATH =
    "../iot/iot-contracts/src/main/resources/db/migration/V20260818_210100__iot_work_order_joined_inheritance.sql"
private const val COMMON_FIELDS_METADATA_MIGRATION_PATH =
    "../iot/iot-contracts/src/main/lowcode-metadata/db/migration/V20260819_020000__iot_work_order_common_fields.sql"
private const val COMMON_FIELDS_QUERY_REPAIR_MIGRATION_PATH =
    "../iot/iot-contracts/src/main/lowcode-metadata/db/migration/V20260819_020010__repair_iot_work_order_keyword_operator.sql"
private const val COMMON_FIELDS_FETCH_ALIAS_MIGRATION_PATH =
    "../iot/iot-contracts/src/main/lowcode-metadata/db/migration/V20260819_020020__fetch_iot_work_order_legacy_aliases.sql"
private const val COMMON_FIELDS_NORMALIZED_FETCH_MIGRATION_PATH =
    "../iot/iot-contracts/src/main/lowcode-metadata/db/migration/V20260819_020030__normalize_iot_work_order_fetch_paths.sql"
private const val COMMON_FIELDS_READ_ONLY_ROUTE_MIGRATION_PATH =
    "../iot/iot-contracts/src/main/lowcode-metadata/db/migration/V20260819_020040__make_iot_work_order_route_read_only.sql"
private const val COMMON_FIELDS_RUNTIME_MIGRATION_PATH =
    "../iot/iot-contracts/src/main/resources/db/migration/V20260819_020100__iot_work_order_common_fields.sql"
private const val COMMON_FIELDS_ALIAS_REMOVAL_MIGRATION_PATH =
    "../iot/iot-contracts/src/main/lowcode-metadata/db/migration/V20260822_094000__remove_iot_work_order_legacy_aliases.sql"
private const val WORK_ORDER_STATUS_TYPE_MIGRATION_PATH =
    "../iot/iot-contracts/src/main/lowcode-metadata/db/migration/V20260822_102000__normalize_work_order_status_type.sql"
