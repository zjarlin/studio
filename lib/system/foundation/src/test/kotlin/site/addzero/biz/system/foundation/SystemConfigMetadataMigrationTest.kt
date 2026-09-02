package site.addzero.biz.system.foundation

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains

class SystemConfigMetadataMigrationTest {
    @Test
    fun `配置键属性映射到既有数据库列`() {
        val sql = Path.of(MIGRATION_PATH).readText()

        assertContains(sql, "model.model_code = 'systemConfig'")
        assertContains(sql, "field.field_code = 'key'")
        assertContains(sql, "db_column = 'config_key'")
    }

    @Test
    fun `配置值查询作为既有 REST 操作进入低代码路由元数据`() {
        val sql = Path.of(CONFIG_QUERY_MIGRATION_PATH).readText()

        assertContains(sql, "'getValueByKey'")
        assertContains(sql, "\"path\": \"/infra/config/get-value-by-key\"")
        assertContains(sql, "\"implementation\": \"EXISTING_REST\"")
        assertContains(sql, "model.model_code = 'systemConfig'")
    }
}

private const val MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260818_202200__system_config_key_column.sql"
private const val CONFIG_QUERY_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260822_100100__document_config_value_query.sql"
