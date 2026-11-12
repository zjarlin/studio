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
    fun `参数类型由元数据提供默认值并与数据库列默认值一致`() {
        val metadata = Path.of(TYPE_DEFAULT_METADATA_MIGRATION_PATH).readText()
        val schema = Path.of(TYPE_DEFAULT_SCHEMA_MIGRATION_PATH).readText()

        // 新建配置不提交 type 时，生成实体的 Jimmer @Default("2") 负责补齐；
        // 低代码运行时也据此不再把它判为「缺失的必填字段」。
        assertContains(metadata, "model.model_code = 'systemConfig'")
        assertContains(metadata, "field.field_code = 'type'")
        assertContains(metadata, "SET default_value = '2'")

        // 数据库列默认值必须与元数据一致，否则 AutoDDL 会把差异当成待迁移变更。
        assertContains(schema, "ALTER COLUMN \"type\" SET DEFAULT 2")

        // SQLite 不能给已有列补 DEFAULT，走整表重建；列定义必须带上同一个默认值。
        val sqlite = Path.of(TYPE_DEFAULT_SQLITE_MIGRATION_PATH).readText()
        assertContains(sqlite, "\"type\" INTEGER NOT NULL DEFAULT 2")
        assertContains(sqlite, "ALTER TABLE infra_config_rebuild RENAME TO infra_config")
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
private const val TYPE_DEFAULT_METADATA_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/studio/migration/V20261112_170000__system_config_type_default.sql"
private const val TYPE_DEFAULT_SCHEMA_MIGRATION_PATH =
    "src/main/resources/db/migration/V20261112_170100__system_config_type_default.sql"
private const val TYPE_DEFAULT_SQLITE_MIGRATION_PATH =
    "src/main/resources/db/migration-sqlite/V20261112_170100__system_config_type_default.sql"
private const val CONFIG_QUERY_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260822_100100__document_config_value_query.sql"
