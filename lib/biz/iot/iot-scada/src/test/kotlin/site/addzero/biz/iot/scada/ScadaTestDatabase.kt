package site.addzero.biz.iot.scada

import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import com.zaxxer.hikari.HikariDataSource

/**
 * 生产迁移会写入全局首页图元与 254 条内置工业图元；旧用例仍以空租户图库为起点。
 *
 * 只 `HomeOverviewSeedMigrationTest` / `IndustrialSymbolSeedMigrationTest` 保留种子，
 * 其余测试在迁移后清掉共享数据：
 * - 内置图元（`kind='SYMBOL' AND code NOT LIKE 'custom_%'`）连同它的变更历史一起删；
 * - `iot_scada_asset` 的触发器会把资产同步进 `iot_node`（归档而不是删除），
 *   所以图节点要单独删，否则「空图库」的断言会被上一轮的节点残留撑破。
 */
internal fun migrateScadaTestDatabase(source: HikariDataSource, config: DatabaseConfig) {
    DatabaseRuntime.migrate(source, config)
    source.connection.use { connection ->
        connection.autoCommit = false
        try {
            connection.createStatement().use { statement ->
                statement.executeUpdate("DELETE FROM iot_scada_page_release WHERE tenant_id=0 AND code='home_overview'")
                statement.executeUpdate("DELETE FROM iot_scada_asset_change WHERE code='custom_home_overview'")
                statement.executeUpdate(
                    "DELETE FROM iot_scada_asset WHERE kind='SYMBOL' AND code='custom_home_overview' AND tenant_id=0",
                )
                val builtIn = "SELECT id FROM iot_scada_asset WHERE kind='SYMBOL' AND code NOT LIKE 'custom\\_%' ESCAPE '\\'"
                statement.executeUpdate(
                    "DELETE FROM iot_node WHERE source_type='iot_scada_asset' AND source_id IN ($builtIn)",
                )
                statement.executeUpdate(
                    "DELETE FROM iot_scada_asset_change WHERE kind='SYMBOL' AND asset_id IN ($builtIn)",
                )
                statement.executeUpdate("DELETE FROM iot_scada_asset WHERE kind='SYMBOL' AND code NOT LIKE 'custom\\_%' ESCAPE '\\'")
            }
            connection.commit()
        } catch (error: Throwable) {
            connection.rollback()
            throw error
        }
    }
}
