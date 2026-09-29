package site.addzero.application.iot_app

import java.nio.file.Files
import java.nio.file.Path
import kotlin.test.Test
import kotlin.test.assertContains
import kotlin.test.assertNotNull

class IotMenuMigrationResourceTest {
    @Test
    fun `IoT root menu is enabled for the generic authorization tree`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(IOT_ROOT_MENU_MIGRATION)).readText()

        assertContains(sql, "WHERE \"id\" = 4000")
        assertContains(sql, "\"path\" = '/iot'")
        assertContains(sql, "\"parent_id\" = 0")
        assertContains(sql, "\"status\" = 1")
    }

    @Test
    fun `metadata pages are collapsed under a single restored directory`() {
        val sql = assertNotNull(javaClass.classLoader.getResource(METADATA_PARENT_MENU_MIGRATION)).readText()

        // 父目录必须被重新插入，而不是只对已被数据边界迁移删除的行做 UPDATE。
        assertContains(sql, "INSERT INTO \"system_menu\"")
        assertContains(sql, "'元数据管理', '', 1, 9")
        assertContains(sql, "'metadata', 'ep:collection', NULL, NULL, 1, TRUE")
        // 子页保持原有 path/component，只重新挂回父目录。
        assertContains(sql, "WHERE \"id\" IN (6210, 6211, 6212, 6213, 6214, 6215, 6216, 6217, 6218, 6219)")
        assertContains(sql, "\"parent_id\" = 6200")
        // 授权父目录，避免鉴权树把子页提升为顶级入口。
        assertContains(sql, "SELECT subject.\"role_id\", 6200")
    }

    @Test
    fun `deployment source keeps the production schema and studio routing`() {
        val production = resourceText(PRODUCTION_CONFIG)
        val development = resourceText(DEVELOPMENT_CONFIG)

        assertContains(production, "schema: \"\$DB_SCHEMA:iot-app\"")
        assertContains(production, "enabled: \"\$STUDIO_ENABLED:true\"")
        assertContains(production, "loginOnly: \"\$STUDIO_LOGIN_ONLY:true\"")
        assertContains(development, "schema: \"\$DB_SCHEMA:public\"")
    }

    @Test
    fun `candidate container receives DB_SCHEMA from the deployment environment`() {
        val compose = repositoryFile(
            "apps/iot-app/.teamcity-iot-app/docker-compose.yml",
            "studio/apps/iot-app/.teamcity-iot-app/docker-compose.yml",
        )

        assertContains(compose, "\n      - DB_SCHEMA\n")
    }
}

private fun resourceText(name: String): String =
    assertNotNull(IotMenuMigrationResourceTest::class.java.classLoader.getResource(name), "缺少资源: $name").readText()

private fun repositoryFile(vararg relativePaths: String): String {
    var directory: Path? = Path.of("").toAbsolutePath()
    while (directory != null) {
        relativePaths.forEach { relativePath ->
            val candidate = directory.resolve(relativePath)
            if (Files.isRegularFile(candidate)) return Files.readString(candidate)
        }
        directory = directory.parent
    }
    error("找不到部署资源: ${relativePaths.joinToString()}")
}

private const val IOT_ROOT_MENU_MIGRATION =
    "db/migration/V20260925_190000__restore_iot_root_menu_status.sql"
private const val METADATA_PARENT_MENU_MIGRATION =
    "db/migration/V20260925_200000__restore_metadata_management_menu_parent.sql"
private const val PRODUCTION_CONFIG = "config/prod/application.yaml"
private const val DEVELOPMENT_CONFIG = "config/dev/application.yaml"
