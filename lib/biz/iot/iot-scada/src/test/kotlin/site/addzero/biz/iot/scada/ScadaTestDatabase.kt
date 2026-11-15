package site.addzero.biz.iot.scada

import site.addzero.platform.persistence.DatabaseConfig
import site.addzero.platform.persistence.DatabaseRuntime
import com.zaxxer.hikari.HikariDataSource

/**
 * 生产迁移会写入全局首页图元与发布页；旧用例仍以空租户图库为起点。
 * 仅 HomeOverviewSeedMigrationTest 保留种子，其余测试在迁移后移除共享数据。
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
            }
            connection.commit()
        } catch (error: Throwable) {
            connection.rollback()
            throw error
        }
    }
}
