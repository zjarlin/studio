package site.addzero.biz.system.user

import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertNotNull

class UserMigrationResourceTest {
    @Test
    fun `user associations exist before initial relationship data`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(ASSOCIATION_MIGRATION)).readText()
        assertContains(sql, "CREATE TABLE IF NOT EXISTS \"system_user_role\"")
        assertContains(sql, "CREATE TABLE IF NOT EXISTS \"system_user_post\"")
    }

    @Test
    fun `legacy menu permissions are migrated to REST operations`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(REST_PERMISSION_MIGRATION)).readText()
        val nestedSql = assertNotNull(javaClass.classLoader.getResource(NESTED_REST_PERMISSION_MIGRATION)).readText()

        assertContains(sql, "THEN 'GET'")
        assertContains(sql, "THEN 'DELETE'")
        assertContains(sql, "THEN 'PUT'")
        assertContains(sql, "ELSE 'POST'")
        assertContains(sql, "|| ':/system/dict-type/**'")
        assertContains(sql, "|| legacy_permission.resource_name || '/**'")
        assertContains(nestedSql, "regexp_replace(\"permission\", ':[^:]+$', '')")
        assertContains(nestedSql, "replace(regexp_replace(\"permission\", ':[^:]+$', ''), ':', '/')")
    }

    @Test
    fun `role operations retain legacy client permission aliases`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(ROLE_PERMISSION_ALIAS_MIGRATION)).readText()

        assertContains(sql, "'system:role:create'")
        assertContains(sql, "'system:role:update'")
        assertContains(sql, "'system:role:delete'")
        assertContains(sql, "'system:role:export'")
        assertContains(sql, "'system:permission:assign-role-menu'")
        assertContains(sql, "'system:permission:assign-role-data-scope'")
    }

    @Test
    fun `menu operations retain legacy client permission aliases`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(MENU_PERMISSION_ALIAS_MIGRATION)).readText()

        assertContains(sql, "'system:menu:query'")
        assertContains(sql, "'system:menu:create'")
        assertContains(sql, "'system:menu:update'")
        assertContains(sql, "'system:menu:delete'")
    }

    @Test
    fun `IoT rule and alarm menus use implemented REST resources`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(IOT_PERMISSION_MIGRATION)).readText()

        assertContains(sql, "'GET:/iot/scene-rule/**'")
        assertContains(sql, "'POST:/iot/scene-rule/**'")
        assertContains(sql, "'GET:/iot/alert-config/**'")
        assertContains(sql, "'POST:/iot/alert-config/**'")
        assertContains(sql, "'PUT:/iot/alert-config/**'")
        assertContains(sql, "'DELETE:/iot/alert-config/**'")
        assertContains(sql, "'GET:/iot/fault-alarm/**'")
        assertContains(sql, "'POST:/iot/fault-alarm/**'")
        assertContains(sql, "WHERE id = 5017")
    }

    @Test
    fun `alert config route grants its page query permission`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(ALERT_CONFIG_ROUTE_PERMISSION_MIGRATION)).readText()

        assertContains(sql, "permission = 'GET:/iot/alert-config/**'")
        assertContains(sql, "WHERE id = 5022")
    }

    @Test
    fun `generated IoT frontend menus point to generated pages`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(GENERATED_FRONTEND_MENU_MIGRATION)).readText()
        val deduplicationSql = assertNotNull(javaClass.classLoader.getResource(DUPLICATE_LEGACY_MENU_MIGRATION)).readText()
        val activationSql = assertNotNull(javaClass.classLoader.getResource(GENERATED_MENU_ACTIVATION_MIGRATION)).readText()
        val cleanupSql = assertNotNull(javaClass.classLoader.getResource(LEGACY_MENU_CLEANUP_MIGRATION)).readText()

        assertContains(sql, "generated/IotProduct/index")
        assertContains(sql, "generated/IotDevice/index")
        assertContains(sql, "IotProductGenerated")
        assertContains(sql, "IotDeviceGenerated")
        assertContains(sql, "role_menu_mapping")
        assertContains(deduplicationSql, "generated.\"component\" = legacy.\"component\"")
        assertContains(activationSql, "ROW_NUMBER() OVER")
        assertContains(activationSql, "generated/IotProductCategory/index")
        assertContains(activationSql, "role_menu_mapping")
        assertContains(cleanupSql, "Equipment/product/component/details")
        assertContains(cleanupSql, "Equipment/equipmentPlus/details")
        assertContains(cleanupSql, "Equipment/equipmentClass/index")
        assertContains(cleanupSql, "productClass/index")
        assertContains(cleanupSql, "DELETE FROM \"role_menu_mapping\"")
        assertContains(cleanupSql, "replacement_mappings")
        assertContains(cleanupSql, "\"parent_id\"")
    }
}

private const val ASSOCIATION_MIGRATION =
    "db/migration/V20260702_170650__system_user_association_tables.sql"
private const val REST_PERMISSION_MIGRATION =
    "db/migration/V20260817_180000__rest_operation_permissions.sql"
private const val NESTED_REST_PERMISSION_MIGRATION =
    "db/migration/V20260817_183000__nested_rest_operation_permissions.sql"
private const val ROLE_PERMISSION_ALIAS_MIGRATION =
    "db/migration/V20260818_201000__restore_legacy_role_permission_aliases.sql"
private const val MENU_PERMISSION_ALIAS_MIGRATION =
    "db/migration/V20260818_202000__restore_legacy_menu_permission_aliases.sql"
private const val IOT_PERMISSION_MIGRATION =
    "db/migration/V20260818_204200__iot_rule_alarm_rest_permissions.sql"
private const val ALERT_CONFIG_ROUTE_PERMISSION_MIGRATION =
    "db/migration/V20260825_135100__grant_alert_config_route_query_permission.sql"
private const val GENERATED_FRONTEND_MENU_MIGRATION =
    "db/migration/V20260904_090000__generated_iot_frontend_menus.sql"
private const val DUPLICATE_LEGACY_MENU_MIGRATION =
    "db/migration/V20260904_110000__hide_duplicate_legacy_iot_menus.sql"
private const val GENERATED_MENU_ACTIVATION_MIGRATION =
    "db/migration/V20260904_111000__activate_generated_iot_menus.sql"
private const val LEGACY_MENU_CLEANUP_MIGRATION =
    "db/migration/V20260904_130000__remove_legacy_iot_menus.sql"
