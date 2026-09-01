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
}

private const val PROPERTY_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260818_200000__system_user_department_name.sql"
private const val FETCH_MIGRATION_PATH =
    "src/main/lowcode-metadata/db/migration/V20260818_200100__fetch_system_user_department_name.sql"
