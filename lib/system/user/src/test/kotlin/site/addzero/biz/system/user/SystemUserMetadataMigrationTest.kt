package site.addzero.biz.system.user

import java.nio.file.Path
import kotlin.io.path.readText
import kotlin.test.Test
import kotlin.test.assertContains

class SystemUserMetadataMigrationTest {
    @Test
    fun `用户元数据生成部门名称计算属性`() {
        val propertySql = Path.of(PROPERTY_MIGRATION_PATH).readText()
        val fetchSql = Path.of(FETCH_MIGRATION_PATH).readText()

        assertContains(propertySql, "\"propertyCode\":\"deptName\"")
        assertContains(propertySql, "\"expression\":\"depts.mapNotNull(SystemDept::name).joinToString()\"")
        assertContains(propertySql, "\"dependencies\":[\"depts.name\"]")
        assertContains(fetchSql, "'[\"deptName\"]'::JSONB")
        assertContains(fetchSql, "model.model_code = 'systemUser'")
    }

    @Test
    fun `Excel 字典项类型迁移到功能包`() {
        val applicationSql = Path.of(EXCEL_TYPE_MIGRATION_PATH).readText()
        val studioSql = Path.of(EXCEL_TYPE_STUDIO_MIGRATION_PATH).readText()

        listOf(applicationSql, studioSql).forEach { sql ->
            assertContains(sql, "site.addzero.platform.crud.CrudExcelDictionaryOption")
            assertContains(sql, "site.addzero.platform.crud.excel.model.CrudExcelDictionaryOption")
        }
    }
}

private const val PROPERTY_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260818_200000__system_user_department_name.sql"
private const val FETCH_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260818_200100__fetch_system_user_department_name.sql"
private const val EXCEL_TYPE_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260903_170000__move_crud_excel_dictionary_option.sql"
private const val EXCEL_TYPE_STUDIO_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/studio/migration/V20260903_170010__move_crud_excel_dictionary_option.sql"
