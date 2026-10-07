package site.addzero.studio.metadata

import site.addzero.studio.contract.MetadataCellPatch
import site.addzero.studio.contract.MetadataPatchCommand
import site.addzero.studio.contract.MetadataTableColumnKind
import site.addzero.studio.contract.MetadataTableColumnView
import site.addzero.studio.contract.MetadataTableContextView
import site.addzero.studio.contract.MetadataTableOperation
import site.addzero.studio.contract.MetadataTableRowView
import site.addzero.studio.contract.MetadataTableSelectionView
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.util.HexFormat

private const val WORKSPACE_TABLE_ID = "metadata.display-text:workspace"
private const val TARGET_COLUMN = "value"

internal data class DisplayTextApplyResult(
    val applied: Int,
    val modelChanged: Boolean,
)

internal fun MetadataSession.workspaceDisplayTextContext(): MetadataTableContextView {
    val snapshot = loadWorkspaceDisplayTextSnapshot()
    return snapshot.toView()
}

internal fun MetadataSession.applyWorkspaceDisplayText(command: MetadataPatchCommand): DisplayTextApplyResult {
    if (command.tableId != WORKSPACE_TABLE_ID) {
        badRequest("仅允许应用工作区展示文本 Patch")
    }
    if (command.questions.isNotEmpty()) {
        badRequest("仍有未确认问题，不能应用 Patch")
    }
    val snapshot = loadWorkspaceDisplayTextSnapshot()
    if (command.revision != snapshot.revision) {
        conflict("元数据已变化，请重新检查")
    }
    val targets = snapshot.targets.associateBy(DisplayTextTarget::rowKey)
    if (targets.size != snapshot.targets.size) {
        conflict("工作区展示文本行标识冲突")
    }
    val duplicate = command.patches.groupingBy(MetadataCellPatch::rowKey).eachCount()
        .entries.firstOrNull { entry -> entry.value > 1 }
    if (duplicate != null) {
        badRequest("同一展示文本不能重复修改: ${duplicate.key}")
    }
    val changes = command.patches.map { patch ->
        val target = targets[patch.rowKey] ?: badRequest("展示文本不存在: ${patch.rowKey}")
        target to resolveReplacement(target, patch)
    }
    changes.forEach { (target, replacement) ->
        target.owner.put(target.property, replacement)
    }
    val resources = changes.map { (target) -> target.resource }
        .distinctBy { resource -> resource.kind to resource.id }
    resources.forEach(::saveDisplayTextResource)
    return DisplayTextApplyResult(
        applied = changes.size,
        modelChanged = resources.any { resource -> resource.kind == DisplayTextResourceKind.MODEL },
    )
}

private fun MetadataSession.loadWorkspaceDisplayTextSnapshot(): DisplayTextSnapshot {
    val resources = DisplayTextResourceKind.entries.flatMap { kind ->
        editableResourceIds(kind).map { id ->
            val draft = when (kind) {
                DisplayTextResourceKind.MODEL -> modelDetail(id)
                DisplayTextResourceKind.DTO -> dtoDetail(id)
                DisplayTextResourceKind.CONTRACT -> contractDetail(id)
            }
            DisplayTextResource(kind, id, draft)
        }
    }
    val targets = resources.flatMap(::collectDisplayTextTargets).sortedBy(DisplayTextTarget::rowKey)
    return DisplayTextSnapshot(targets, revision(targets))
}

/** 可编辑 contributor：宿主自身 + 管理员放行集合。 */
private fun MetadataSession.editableIds(): List<String> =
    listOf(editableContributorId) + editableContributorIds.toList()

private fun MetadataSession.editableResourceIds(kind: DisplayTextResourceKind): List<Long> {
    val sql = """
        SELECT resource.id
        FROM $schema.${kind.table} resource
        INNER JOIN $schema.library_feature feature ON feature.id = resource.feature_id
        INNER JOIN $schema.lowcode_definition definition ON definition.id = feature.library_id
        WHERE definition.code IN (${editableIds().joinToString(", ") { "?" }})
        ORDER BY resource.id
    """.trimIndent()
    val ids = editableIds()
    return connection.prepareStatement(sql).use { statement ->
        ids.forEachIndexed { index, id -> statement.setString(index + 1, id) }
        statement.executeQuery().use { rows ->
            buildList {
                while (rows.next()) {
                    add(rows.getLong(1))
                }
            }
        }
    }
}

private fun MetadataSession.saveDisplayTextResource(resource: DisplayTextResource) {
    when (resource.kind) {
        DisplayTextResourceKind.MODEL -> saveModel(resource.draft)
        DisplayTextResourceKind.DTO -> saveDto(resource.draft)
        DisplayTextResourceKind.CONTRACT -> saveContract(resource.draft)
    }
}

private fun resolveReplacement(target: DisplayTextTarget, patch: MetadataCellPatch): String {
    if (patch.columnKey != TARGET_COLUMN) {
        badRequest("展示文本 Patch 只能修改 value 列")
    }
    if (patch.expectedValue != target.value) {
        conflict("展示文本已变化: ${patch.rowKey}")
    }
    if (patch.edits.isEmpty()) {
        badRequest("展示文本 Patch 缺少 edits: ${patch.rowKey}")
    }
    if (patch.edits.any { edit -> edit.path != null }) {
        badRequest("展示文本 Patch 不允许修改子路径: ${patch.rowKey}")
    }
    val replacement = if (target.value.isEmpty()) {
        resolveEmptyValue(patch)
    } else {
        resolveLiteralEdits(target.value, patch)
    }
    if (replacement == target.value) {
        badRequest("展示文本 Patch 没有实际变化: ${patch.rowKey}")
    }
    return replacement
}

private fun resolveEmptyValue(patch: MetadataCellPatch): String {
    if (patch.edits.size != 1 || patch.edits.single().match.isNotEmpty()) {
        badRequest("空展示文本只允许一次填充: ${patch.rowKey}")
    }
    return patch.edits.single().replacement
}

private fun resolveLiteralEdits(source: String, patch: MetadataCellPatch): String {
    val output = StringBuilder(source.length)
    var cursor = 0
    patch.edits.forEach { edit ->
        if (edit.match.isEmpty()) {
            badRequest("非空展示文本的 match 不能为空: ${patch.rowKey}")
        }
        val index = source.indexOf(edit.match, cursor)
        if (index < 0) {
            badRequest("Patch match 不在当前展示文本中: ${patch.rowKey}")
        }
        output.append(source, cursor, index)
        output.append(edit.replacement)
        cursor = index + edit.match.length
    }
    output.append(source, cursor, source.length)
    return output.toString()
}

private fun DisplayTextSnapshot.toView(): MetadataTableContextView {
    val rows = targets.map { target ->
        MetadataTableRowView(
            rowKey = target.rowKey,
            values = mapOf(
                "targetKey" to target.targetKey,
                "context" to target.context,
                TARGET_COLUMN to target.value,
            ),
        )
    }
    return MetadataTableContextView(
        tableId = WORKSPACE_TABLE_ID,
        revision = revision,
        targetColumnKey = TARGET_COLUMN,
        rowIdentityKey = "targetKey",
        context = mapOf("metadataScope" to "workspace"),
        operations = listOf(MetadataTableOperation.TRANSLATE),
        columns = DISPLAY_TEXT_COLUMNS,
        rows = rows,
        selection = MetadataTableSelectionView(
            rowKeys = rows.map(MetadataTableRowView::rowKey),
            filteredRowCount = rows.size,
        ),
    )
}

private fun revision(targets: List<DisplayTextTarget>): String {
    val source = buildString {
        append(WORKSPACE_TABLE_ID)
        targets.forEach { target ->
            append('\u0000')
            append(target.rowKey)
            append('\u0000')
            append(target.context)
            append('\u0000')
            append(target.value)
        }
    }
    val digest = MessageDigest.getInstance("SHA-256").digest(source.toByteArray(StandardCharsets.UTF_8))
    return HexFormat.of().formatHex(digest)
}

private data class DisplayTextSnapshot(
    val targets: List<DisplayTextTarget>,
    val revision: String,
)

private val DISPLAY_TEXT_COLUMNS = listOf(
    MetadataTableColumnView("targetKey", "目标", MetadataTableColumnKind.SCALAR, false, true),
    MetadataTableColumnView("context", "上下文", MetadataTableColumnKind.SCALAR, false, true),
    MetadataTableColumnView(TARGET_COLUMN, "展示文本", MetadataTableColumnKind.SCALAR, true, false),
)
