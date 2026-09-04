package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeModelMeta
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.Path
import java.security.MessageDigest

object FrontendMenuMigrationCompiler {
    fun compile(models: List<LowcodeModelMeta>): FrontendMenuMigration {
        require(models.isNotEmpty()) { "菜单迁移至少需要一个模型" }
        val orderedModels = models.distinctBy(LowcodeModelMeta::modelCode).sortedBy(LowcodeModelMeta::modelCode)
        val seedRows = orderedModels.mapIndexed { index, model -> model.renderMenuSeed(index + 1) }.joinToString(",\n")
        val components = orderedModels.joinToString(", ") { model -> "'generated/${model.className}/index'" }
        val fingerprint = orderedModels.joinToString("|") { model -> model.modelCode }
            .sha256()
            .take(12)
        return FrontendMenuMigration(
            fileName = "V20260904_120000_${fingerprint}__generated_frontend_menus.sql",
            content = """
                WITH menu_seed(id, name, sort, path, component, component_name) AS (
                    VALUES
                $seedRows
                ), parent_menu AS (
                    SELECT COALESCE(
                        (SELECT "id" FROM "system_menu" WHERE "path" = '/Equipment' AND "type" = 1 ORDER BY "id" LIMIT 1),
                        (SELECT "id" FROM "system_menu" WHERE "id" = 4001),
                        0
                    ) AS id
                )
                INSERT INTO "system_menu" (
                    "create_time", "update_time", "id", "creator", "updater", "name", "permission", "type", "sort",
                    "parent_id", "path", "icon", "component", "component_name", "status", "visible", "keep_alive", "always_show"
                )
                SELECT
                    CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, menu.id, 1, 1, menu.name, '', 2, menu.sort,
                    parent.id, menu.path, '', menu.component, menu.component_name, 1, TRUE, FALSE, TRUE
                FROM menu_seed menu
                CROSS JOIN parent_menu parent
                WHERE parent.id <> 0
                  AND NOT EXISTS (
                    SELECT 1
                    FROM "system_menu" existing
                    WHERE existing."component" = menu.component
                      AND existing."id" <> menu.id
                )
                ON CONFLICT ("id") DO UPDATE SET
                    "name" = EXCLUDED."name",
                    "sort" = EXCLUDED."sort",
                    "path" = EXCLUDED."path",
                    "parent_id" = EXCLUDED."parent_id",
                    "component" = EXCLUDED."component",
                    "component_name" = EXCLUDED."component_name",
                    "status" = 1,
                    "visible" = TRUE,
                    "update_time" = CURRENT_TIMESTAMP;

                INSERT INTO "role_menu_mapping" ("role_id", "menu_id")
                SELECT role."id", menu."id"
                FROM "system_role" role
                CROSS JOIN "system_menu" menu
                WHERE role."id" = 1
                  AND menu."component" IN ($components)
                ON CONFLICT DO NOTHING;
            """.trimIndent() + "\n",
        )
    }
}

class FrontendMenuMigrationWorkspace(directory: Path) {
    private val directory = directory.toAbsolutePath().normalize()

    fun materialize(migration: FrontendMenuMigration): String {
        Files.createDirectories(directory)
        val target = directory.resolve(migration.fileName).normalize()
        require(target.parent == directory) { "菜单迁移超出后端迁移目录: ${migration.fileName}" }
        if (!Files.exists(target)) {
            Files.writeString(target, migration.content, StandardCharsets.UTF_8)
        }
        return target.toString()
    }
}

private fun LowcodeModelMeta.renderMenuSeed(sort: Int): String {
    val routePath = requireNotNull(routeConfig).path.trim('/').ifBlank { modelCode }
    val id = "frontend-menu:$modelCode".stableMenuId()
    return "        ($id::bigint, '${name.escapeSql()}', $sort, '${routePath.escapeSql()}', " +
        "'generated/${className}/index', '${className}Generated')"
}

private fun String.stableMenuId(): Long {
    val bytes = MessageDigest.getInstance("SHA-256").digest(toByteArray(StandardCharsets.UTF_8))
    val value = bytes.take(Long.SIZE_BYTES).fold(0L) { result, byte ->
        (result shl 8) or (byte.toLong() and 0xff)
    } and Long.MAX_VALUE
    return -maxOf(1L, value)
}

private fun String.sha256(): String = MessageDigest.getInstance("SHA-256")
    .digest(toByteArray(StandardCharsets.UTF_8))
    .joinToString("") { byte -> "%02x".format(byte) }

private fun String.escapeSql(): String = replace("'", "''")
