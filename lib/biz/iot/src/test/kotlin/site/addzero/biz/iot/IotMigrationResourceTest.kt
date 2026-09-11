package site.addzero.biz.iot
import site.addzero.iot.driver.*

import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

class IotMigrationResourceTest {
    @Test
    fun `legacy work orders are bootstrapped for fresh database replay`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(LEGACY_BOOTSTRAP_MIGRATION)).readText()
        assertContains(sql, "CREATE TABLE IF NOT EXISTS \"iot_work_order\"")
        assertContains(sql, "CREATE TABLE IF NOT EXISTS \"iot_maintenance_work_order\"")
        assertContains(sql, "CREATE TABLE IF NOT EXISTS \"iot_repair_work_order\"")
        listOf("type", "patrol_point_ids", "maintenance_type").forEach { column ->
            assertContains(sql, "\"$column\"")
        }
    }

    @Test
    fun `legacy device category is available for association migration`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(DEVICE_CATEGORY_BOOTSTRAP_MIGRATION)).readText()
        assertContains(sql, "ADD COLUMN IF NOT EXISTS \"category_id\" BIGINT")
    }

    @Test
    fun `legacy device node type is available for topology migration`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(DEVICE_NODE_TYPE_BOOTSTRAP_MIGRATION)).readText()
        assertContains(sql, "ADD COLUMN IF NOT EXISTS \"node_type\" VARCHAR(255)")
    }

    @Test
    fun `device node type repair backfills legacy nulls before enforcing the constraint`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(DEVICE_NODE_TYPE_REPAIR_MIGRATION)).readText()
        val backfill = sql.indexOf("SET \"node_type\" = 'DEVICE'")
        val constraint = sql.indexOf("ALTER COLUMN \"node_type\" SET NOT NULL")

        assertTrue(backfill >= 0)
        assertTrue(constraint > backfill)
        assertContains(sql, "WHERE \"node_type\" IS NULL OR BTRIM(\"node_type\") = ''")
        assertContains(sql, "ALTER COLUMN \"node_type\" SET DEFAULT 'DEVICE'")
    }

    @Test
    fun `category simplification migrates graph node types and drops category fields`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(CATEGORY_NODE_TYPE_MIGRATION)).readText()

        assertContains(sql, "UPDATE iot_device_category SET node_type = 'DEVICE_CATEGORY'")
        assertContains(sql, "UPDATE iot_product_category SET node_type = 'PRODUCT_CATEGORY'")
        assertContains(sql, "DROP COLUMN IF EXISTS parent_id")
        assertContains(sql, "DROP COLUMN IF EXISTS type")
        assertContains(sql, "('PROJECT', '项目'")
        assertContains(sql, "('DEVICE_CATEGORY', '设备分类'")
        assertContains(sql, "('PRODUCT_CATEGORY', '产品分类'")
        assertContains(sql, "('tempering_furnace', '钢化炉'")
        assertContains(sql, "('autoclave', '高压釜'")
        assertContains(sql, "'node_type'")
    }

    @Test
    fun `iot category namespaces are backfilled and defaulted`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(CATEGORY_NAMESPACE_MIGRATION)).readText()

        listOf("iot_device_category", "iot_product_category").forEach { table ->
            assertContains(sql, "UPDATE $table")
            assertContains(sql, "ALTER TABLE $table")
        }
        assertContains(sql, "SET namespace = 'iot'")
        assertContains(sql, "WHERE namespace IS NULL OR BTRIM(namespace) = ''")
        assertContains(sql, "ALTER COLUMN namespace SET DEFAULT 'iot'")
        assertContains(sql, "ALTER COLUMN namespace SET NOT NULL")
    }

    @Test
    fun `device topology relations migrate to the generic graph table`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(NODE_RELATION_MIGRATION)).readText()

        assertContains(sql, "INSERT INTO base_node_relation")
        assertContains(sql, "graph_id")
        assertContains(sql, "from_node_id")
        assertContains(sql, "to_node_id")
        assertContains(sql, "rule_plan_id")
        assertContains(sql, "from_device_id")
        assertContains(sql, "to_device_id")
        assertContains(sql, "DROP TABLE iot_device_relation")
    }

    @Test
    fun `category parents migrate to versioned generic graph edges before columns are dropped`() {
        val relationSql = assertNotNull(javaClass.classLoader.getResource(CATEGORY_RELATION_MIGRATION)).readText()
        val simplificationSql = assertNotNull(javaClass.classLoader.getResource(CATEGORY_NODE_TYPE_MIGRATION)).readText()

        assertContains(relationSql, "INSERT INTO base_node_relation")
        assertContains(relationSql, "FROM iot_device_category child")
        assertContains(relationSql, "FROM iot_product_category child")
        assertContains(relationSql, "graph_version")
        assertContains(relationSql, "child.parent_id")
        assertContains(simplificationSql, "DROP COLUMN IF EXISTS parent_id")
    }

    @Test
    fun `legacy rule code is available for rule seed migration`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(RULE_CODE_BOOTSTRAP_MIGRATION)).readText()
        assertContains(sql, "ADD COLUMN IF NOT EXISTS \"rule_code\" VARCHAR(255)")
    }

    @Test
    fun `legacy device type is scoped to its demo migration`() {
        val restoreSql = assertNotNull(javaClass.classLoader.getResource(DEVICE_TYPE_RESTORE_MIGRATION)).readText()
        val statusSql = assertNotNull(javaClass.classLoader.getResource(DEVICE_STATUS_DEFAULT_MIGRATION)).readText()
        val removeSql = assertNotNull(javaClass.classLoader.getResource(DEVICE_TYPE_REMOVE_MIGRATION)).readText()
        assertContains(restoreSql, "ADD COLUMN IF NOT EXISTS \"device_type\" VARCHAR(255)")
        assertContains(statusSql, "ALTER COLUMN \"status\" SET DEFAULT 0")
        assertContains(removeSql, "DROP COLUMN IF EXISTS \"device_type\"")
        assertContains(removeSql, "ALTER COLUMN \"status\" DROP DEFAULT")
    }

    @Test
    fun `legacy product type is scoped to its thing model seed`() {
        val restoreSql = assertNotNull(javaClass.classLoader.getResource(PRODUCT_TYPE_RESTORE_MIGRATION)).readText()
        val statusSql = assertNotNull(javaClass.classLoader.getResource(THING_MODEL_STATUS_RESTORE_MIGRATION)).readText()
        val removeSql = assertNotNull(javaClass.classLoader.getResource(PRODUCT_TYPE_REMOVE_MIGRATION)).readText()
        assertContains(restoreSql, "ADD COLUMN IF NOT EXISTS \"type\" VARCHAR(255)")
        assertContains(statusSql, "ADD COLUMN IF NOT EXISTS \"status\" INTEGER")
        assertContains(removeSql, "DROP COLUMN IF EXISTS \"type\"")
        assertContains(removeSql, "DROP COLUMN IF EXISTS \"status\"")
    }

    @Test
    fun `modbus and topology seeds get only temporary legacy defaults`() {
        val restoreSql = assertNotNull(javaClass.classLoader.getResource(MODBUS_COMPATIBILITY_MIGRATION)).readText()
        val familySql = assertNotNull(javaClass.classLoader.getResource(DEVICE_FAMILY_RESTORE_MIGRATION)).readText()
        val productCleanupSql = assertNotNull(javaClass.classLoader.getResource(MODBUS_PRODUCT_CLEANUP_MIGRATION)).readText()
        val statusCleanupSql = assertNotNull(javaClass.classLoader.getResource(DEVICE_STATUS_CLEANUP_MIGRATION)).readText()
        assertContains(restoreSql, "ADD COLUMN IF NOT EXISTS \"type\" VARCHAR(255)")
        assertContains(restoreSql, "ALTER COLUMN \"status\" SET DEFAULT 0")
        assertContains(familySql, "ADD COLUMN IF NOT EXISTS \"device_family\" VARCHAR(255)")
        assertContains(productCleanupSql, "DROP COLUMN IF EXISTS \"type\"")
        assertContains(statusCleanupSql, "ALTER COLUMN \"status\" DROP DEFAULT")
    }

    @Test
    fun `power topology demo keeps family and tenant columns aligned`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(POWER_TOPOLOGY_MIGRATION)).readText()
        assertContains(
            sql,
            "WITH demo_devices(id, name, device_key, serial_number, industry_type, device_family, power_supply_type, tenant_id)",
        )
        assertContains(sql, "\"device_family\" = EXCLUDED.\"device_family\"")
    }

    @Test
    fun `maintenance status migration accepts current integer baseline`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(MAINTENANCE_STATUS_MIGRATION)).readText()
        assertContains(sql, "FROM information_schema.columns")
        assertContains(sql, "IF current_data_type IS DISTINCT FROM 'integer' THEN")
    }

    @Test
    fun `maintenance enum repair restores ordinal database values`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(MAINTENANCE_ENUM_REPAIR_MIGRATION)).readText()
        assertContains(sql, "ALTER COLUMN task_status TYPE INTEGER")
        assertContains(sql, "WHEN 'PENDING' THEN 0")
        assertContains(sql, "WHEN 'CANCELLED' THEN 4")
    }

    @Test
    fun `three color dictionary allocates ids without fixed primary keys`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(THREE_COLOR_DICTIONARY_MIGRATION)).readText()
        assertContains(sql, "SELECT COALESCE(MAX(\"id\"), 0) + 1 FROM \"system_dict_type\"")
        assertContains(sql, "SELECT COALESCE(MAX(\"id\"), 0) FROM \"system_dict_data\"")
    }

    @Test
    fun `device display config migration unwraps only json strings`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(DISPLAY_CONFIG_NORMALIZATION_MIGRATION)).readText()
        assertContains(sql, "JSONB_TYPEOF(\"display_config\") = 'string'")
        assertContains(sql, "(\"display_config\" #>> '{}')::JSONB")
    }

    @Test
    fun `scene rules and alert configs include generated association tables`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(RULE_ALERT_MIGRATION)).readText()

        assertContains(sql, "CREATE TABLE IF NOT EXISTS \"iot_scene_rule\"")
        assertContains(sql, "CREATE TABLE IF NOT EXISTS \"iot_alert_config\"")
        assertContains(sql, "CREATE TABLE IF NOT EXISTS \"iot_alert_config_scene_rule\"")
        assertContains(sql, "CREATE TABLE IF NOT EXISTS \"iot_alert_config_receive_user\"")
        assertContains(sql, "\"triggers\" JSONB NOT NULL")
        assertContains(sql, "\"receive_types\" JSONB NOT NULL")
    }

    @Test
    fun `patrol point keeps create defaults for system fields`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(PATROL_POINT_DEFAULTS_MIGRATION)).readText()

        assertContains(sql, "ALTER COLUMN \"deleted\" SET DEFAULT 0")
        assertContains(sql, "ALTER COLUMN \"status\" SET DEFAULT 0")
    }

    @Test
    fun `patrol route keeps create defaults for system fields`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(PATROL_ROUTE_DEFAULTS_MIGRATION)).readText()

        assertContains(sql, "ALTER COLUMN \"deleted\" SET DEFAULT 0")
        assertContains(sql, "ALTER COLUMN \"status\" SET DEFAULT 0")
    }

    @Test
    fun `patrol plan keeps create defaults for system fields`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(PATROL_PLAN_DEFAULTS_MIGRATION)).readText()

        assertContains(sql, "ALTER COLUMN \"deleted\" SET DEFAULT 0")
        assertContains(sql, "ALTER COLUMN \"status\" SET DEFAULT 0")
    }

    @Test
    fun `patrol plan cycle dictionary contains every supported period`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(PATROL_PLAN_CYCLE_DICTIONARY_MIGRATION)).readText()

        assertContains(sql, "'iot_patrol_plan_cycle_type'")
        assertContains(sql, "('day', '日', 10")
        assertContains(sql, "('week', '周', 20")
        assertContains(sql, "('month', '月', 30")
        assertContains(sql, "('quarter', '季度', 40")
        assertContains(sql, "('year', '年度', 50")
    }

    @Test
    fun `patrol route compatibility view delegates to the canonical mapping table`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(PATROL_ROUTE_COMPATIBILITY_MIGRATION)).readText()

        assertContains(sql, "CREATE OR REPLACE VIEW \"iot_patrol_point_iot_patrol_route\"")
        assertContains(sql, "\"patrol_route_id\" AS \"iot_patrol_route_id\"")
        assertContains(sql, "FROM \"patrol_route_route_point_mapping\"")
    }
}

private const val LEGACY_BOOTSTRAP_MIGRATION =
    "db/migration/V1000.1482471961.20260705000000__bootstrap_legacy_work_orders.sql"
private const val DEVICE_CATEGORY_BOOTSTRAP_MIGRATION =
    "db/migration/V1000.1482471961.20260709140000__bootstrap_legacy_device_category.sql"
private const val DEVICE_NODE_TYPE_BOOTSTRAP_MIGRATION =
    "db/migration/V1000.1482471961.20260725170543__bootstrap_legacy_device_node_type.sql"
private const val DEVICE_NODE_TYPE_REPAIR_MIGRATION =
    "db/migration/V20260826_085000__repair_iot_device_node_type_constraint.sql"
private const val CATEGORY_NODE_TYPE_MIGRATION =
    "db/migration/V20260826_091600__simplify_iot_categories_and_seed_node_types.sql"
private const val CATEGORY_RELATION_MIGRATION =
    "db/migration/V20260826_091590__migrate_category_hierarchy_to_node_relations.sql"
private const val CATEGORY_NAMESPACE_MIGRATION =
    "db/migration/V20260910_150000__default_iot_category_namespace.sql"
private const val NODE_RELATION_MIGRATION =
    "db/migration/V20260826_100100__migrate_device_relations_to_base_node_relation.sql"
private const val RULE_CODE_BOOTSTRAP_MIGRATION =
    "db/migration/V20260704_159900__bootstrap_legacy_rule_code.sql"
private const val DEVICE_TYPE_RESTORE_MIGRATION =
    "db/migration/V20260707_091900__restore_legacy_device_type.sql"
private const val DEVICE_STATUS_DEFAULT_MIGRATION =
    "db/migration/V20260707_091901__restore_legacy_device_status_default.sql"
private const val DEVICE_TYPE_REMOVE_MIGRATION =
    "db/migration/V20260707_092100__remove_legacy_device_type.sql"
private const val PRODUCT_TYPE_RESTORE_MIGRATION =
    "db/migration/V20260709_103900__restore_legacy_product_type.sql"
private const val THING_MODEL_STATUS_RESTORE_MIGRATION =
    "db/migration/V20260709_103901__restore_legacy_thing_model_status.sql"
private const val PRODUCT_TYPE_REMOVE_MIGRATION =
    "db/migration/V20260709_104100__remove_legacy_product_type.sql"
private const val MODBUS_COMPATIBILITY_MIGRATION =
    "db/migration/V20260710_092900__restore_modbus_seed_compatibility.sql"
private const val DEVICE_FAMILY_RESTORE_MIGRATION =
    "db/migration/V20260710_092901__restore_legacy_device_family.sql"
private const val MODBUS_PRODUCT_CLEANUP_MIGRATION =
    "db/migration/V20260710_093100__remove_legacy_product_type.sql"
private const val DEVICE_STATUS_CLEANUP_MIGRATION =
    "db/migration/V20260710_100100__remove_legacy_device_status_default.sql"
private const val POWER_TOPOLOGY_MIGRATION =
    "db/migration/V20260710_100000__iot_device_power_supply_topology_type.sql"
private const val MAINTENANCE_STATUS_MIGRATION =
    "db/migration/V20260711_120000__iot_maintenance_task_status_ordinal.sql"
private const val MAINTENANCE_ENUM_REPAIR_MIGRATION =
    "db/migration/V20260818_021000__maintenance_task_enum_storage.sql"
private const val THREE_COLOR_DICTIONARY_MIGRATION =
    "db/migration/V20260716_100000__iot_device_three_color_dict.sql"
private const val DISPLAY_CONFIG_NORMALIZATION_MIGRATION =
    "db/migration/V20260818_190000__normalize_iot_device_display_config.sql"
private const val RULE_ALERT_MIGRATION =
    "db/migration/V20260818_204100__iot_scene_rule_alert_config.sql"
private const val PATROL_POINT_DEFAULTS_MIGRATION =
    "db/migration/V20260819_115000__iot_patrol_point_defaults.sql"
private const val PATROL_ROUTE_DEFAULTS_MIGRATION =
    "db/migration/V20260819_155400__iot_patrol_route_defaults.sql"
private const val PATROL_PLAN_DEFAULTS_MIGRATION =
    "db/migration/V20260819_164300__iot_patrol_plan_defaults.sql"
private const val PATROL_PLAN_CYCLE_DICTIONARY_MIGRATION =
    "db/migration/V20260820_100100__iot_patrol_plan_cycle_dictionary.sql"
private const val PATROL_ROUTE_COMPATIBILITY_MIGRATION =
    "db/migration/V20260819_115200__iot_patrol_route_mapping_compatibility.sql"
