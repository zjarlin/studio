package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeModelMeta
import site.addzero.platform.lowcode.generator.generatedByStudio
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.Path
import java.security.MessageDigest

object FrontendMenuMigrationCompiler {
    fun compile(models: List<LowcodeModelMeta>): FrontendMenuMigration? {
        val managedModels = models
            .distinctBy(LowcodeModelMeta::modelCode)
            .filter { model -> model.routeConfig != null }
            .sortedBy(LowcodeModelMeta::modelCode)
        if (managedModels.isEmpty()) return null
        val enabledModels = managedModels
            .filter { model -> model.status == 1 && model.routeConfig?.menu?.enabled == true }
            .sortedWith(
                compareBy(
                    { model -> model.routeConfig?.menu?.sort ?: Int.MAX_VALUE },
                    LowcodeModelMeta::modelCode,
                ),
            )
        val managedComponents = managedModels.joinToString(", ") { model -> "'${model.component().escapeSql()}'" }
        val enabledComponents = enabledModels.joinToString(", ") { model -> "'${model.component().escapeSql()}'" }
        val disabledPredicate = enabledComponents
            .takeIf(String::isNotEmpty)
            ?.let { components -> "\n  AND \"component\" NOT IN ($components)" }
            .orEmpty()
        val seed = enabledModels.takeIf(List<LowcodeModelMeta>::isNotEmpty)?.let { activeModels ->
            "VALUES\n" + activeModels
                .mapIndexed { index, model ->
                    model.renderMenuSeed(model.routeConfig?.menu?.sort ?: (index + 1))
                }
                .joinToString(",\n")
                .prependIndent("        ")
        } ?: "SELECT NULL::bigint, NULL::text, NULL::integer, NULL::text, NULL::text, NULL::text WHERE FALSE"
        val components = enabledModels.joinToString(", ") { model -> "'generated/${model.className}/index'" }
        val existingUpdate = enabledModels.takeIf(List<LowcodeModelMeta>::isNotEmpty)?.let {
            """
            |WITH menu_seed(id, name, sort, path, component, component_name) AS (
            |    $seed
            |)
            |UPDATE "system_menu" existing
            |SET "name" = menu.name,
            |    "sort" = menu.sort,
            |    "path" = menu.path,
            |    "component_name" = menu.component_name,
            |    "status" = 1,
            |    "visible" = TRUE,
            |    "update_time" = CURRENT_TIMESTAMP
            |FROM menu_seed menu
            |WHERE existing."component" = menu.component;
            |
            """.trimMargin()
        }.orEmpty()
        val roleMapping = components.takeIf(String::isNotEmpty)?.let { activeComponents ->
            """
            |
            |INSERT INTO "role_menu_mapping" ("role_id", "menu_id")
            |SELECT role."id", menu."id"
            |FROM "system_role" role
            |CROSS JOIN "system_menu" menu
            |WHERE role."id" = 1
            |  AND menu."component" IN ($activeComponents)
            |ON CONFLICT DO NOTHING;
            """.trimMargin()
        }.orEmpty()
        return FrontendMenuMigration(
            fileName = "R__generated_frontend_menus.sql",
            content = generatedByStudio(
                """
                |UPDATE "system_menu"
                |SET "status" = 0,
                |    "visible" = FALSE,
                |    "update_time" = CURRENT_TIMESTAMP
                |WHERE "component" IN ($managedComponents)$disabledPredicate;
                |
                |$existingUpdate
                |
                |WITH menu_seed(id, name, sort, path, component, component_name) AS (
                |    $seed
                |), parent_menu AS (
                |    SELECT COALESCE((
                |        SELECT existing."parent_id"
                |        FROM "system_menu" existing
                |        JOIN menu_seed menu ON existing."component" = menu.component
                |        WHERE existing."parent_id" <> 0
                |        GROUP BY existing."parent_id"
                |        ORDER BY COUNT(*) DESC, existing."parent_id"
                |        LIMIT 1
                |    ), 0::bigint) AS id
                |)
                |INSERT INTO "system_menu" (
                |    "create_time", "update_time", "id", "creator", "updater", "name", "permission", "type", "sort",
                |    "parent_id", "path", "icon", "component", "component_name", "status", "visible", "keep_alive", "always_show"
                |)
                |SELECT
                |    CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, menu.id, 1, 1, menu.name, '', 2, menu.sort,
                |    parent.id, menu.path, '', menu.component, menu.component_name, 1, TRUE, FALSE, TRUE
                |FROM menu_seed menu
                |CROSS JOIN parent_menu parent
                |WHERE NOT EXISTS (
                |    SELECT 1
                |    FROM "system_menu" existing
                |    WHERE existing."component" = menu.component
                |      AND existing."id" <> menu.id
                |)
                |ON CONFLICT ("id") DO UPDATE SET
                |    "name" = EXCLUDED."name",
                |    "sort" = EXCLUDED."sort",
                |    "path" = EXCLUDED."path",
                |    "parent_id" = EXCLUDED."parent_id",
                |    "component" = EXCLUDED."component",
                |    "component_name" = EXCLUDED."component_name",
                |    "status" = 1,
                |    "visible" = TRUE,
                |    "update_time" = CURRENT_TIMESTAMP;
                |$roleMapping
                """.trimMargin() + "\n",
                extensionName = "sql",
            ),
        )
    }
}

class FrontendMenuMigrationWorkspace(directory: Path) {
    private val directory = directory.toAbsolutePath().normalize()

    fun materialize(migration: FrontendMenuMigration): String {
        Files.createDirectories(directory)
        val target = directory.resolve(migration.fileName).normalize()
        require(target.parent == directory) { "菜单迁移超出后端迁移目录: ${migration.fileName}" }
        if (Files.exists(target)) {
            require(Files.readString(target).contains(FRONTEND_GENERATED_NOTICE)) {
                "拒绝覆盖非 Studio 生成的菜单迁移: $target"
            }
        }
        Files.writeString(target, migration.content, StandardCharsets.UTF_8)
        return target.toString()
    }
}

private fun LowcodeModelMeta.renderMenuSeed(sort: Int): String {
    val routePath = requireNotNull(routeConfig).path.trim('/').ifBlank { modelCode }
    val id = menuId()
    return "($id::bigint, '${displayName.escapeSql()}', $sort, '${routePath.escapeSql()}', " +
        "'${component()}', '${className}Generated')"
}

private fun LowcodeModelMeta.component(): String = "generated/${className}/index"

private fun LowcodeModelMeta.menuId(): Long = "frontend-menu:$modelCode".stableMenuId()

private fun String.stableMenuId(): Long {
    val bytes = MessageDigest.getInstance("SHA-256").digest(toByteArray(StandardCharsets.UTF_8))
    val value = bytes.take(Long.SIZE_BYTES).fold(0L) { result, byte ->
        (result shl 8) or (byte.toLong() and 0xff)
    } and Long.MAX_VALUE
    return -maxOf(1L, value)
}

private fun String.escapeSql(): String = replace("'", "''")
