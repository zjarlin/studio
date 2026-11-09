package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LsiLowcodeDetailColumn
import site.addzero.platform.lowcode.generator.LsiLowcodeDetailTab
import site.addzero.platform.lowcode.generator.LsiLowcodeDetailTabSource
import site.addzero.platform.lowcode.generator.LsiLowcodeDetailWorkspace
import site.addzero.platform.lowcode.generator.LowcodeFieldMeta
import site.addzero.platform.lowcode.generator.LowcodeModelMeta

internal fun renderDetailWorkspace(
    model: LowcodeModelMeta,
    fields: List<LowcodeFieldMeta>,
    workspace: LsiLowcodeDetailWorkspace,
    modelsByCode: Map<String, LowcodeModelMeta>,
    editable: Boolean = false,
): String {
    validateDetailWorkspace(workspace, modelsByCode, editable)
    require(workspace.summaryColumns in 1..4) { "工作台摘要列数必须为 1 到 4" }
    val imports = buildList {
        add(renderWorkspaceImports(model, fields, workspace, modelsByCode, editable))
        if (editable) add("import ${model.className}Form from './${model.className}Form.vue'")
    }.filter(String::isNotBlank).joinToString("\n")
    val summary = workspace.summary.joinToString("\n") { item ->
        renderSummaryItem(item.propertyPath, item.label, fields)
    }
    val panes = workspace.tabs.joinToString("\n") { tab ->
        renderTab(tab, model.modelCode, detailReady = editable)
    }
    val basicPane = if (editable) renderBasicInfoPane("${model.className}Form", BASIC_INFO_TAB_CODE) else ""
    val state = renderWorkspaceState(workspace, modelsByCode)
    val styles = renderWorkspaceStyles()
    val overview = if (editable) {
        ""
    } else {
        val descriptions = "<el-descriptions class=\"detail-workspace__summary\" :column=\"${workspace.summaryColumns}\" border>\n$summary\n</el-descriptions>"
        val image = workspace.imageProperty?.let { property ->
            require(fields.any { it.fieldCode == property }) { "工作台图片字段不存在: $property" }
            "<el-image class=\"detail-workspace__image\" :src=\"${property.toOptionalAccess("detail")}\" fit=\"contain\" />"
        }.orEmpty()
        val content = if (workspace.imagePosition.name == "LEFT") "$image\n$descriptions" else "$descriptions\n$image"
        "<div class=\"detail-workspace__overview\">$content</div>"
    }
    val headerActions = "        <dict-tag v-if=\"detail?.status != null\" type=\"common_status\" :value=\"detail.status\" />"
    val hasPanels = workspace.tabs.any { it.source == LsiLowcodeDetailTabSource.CUSTOM_PANEL }
    val panelRefresh = if (hasPanels) """
        |const refreshPanel = async () => {
        |  if (!detail.value) return
        |  detail.value = await ${model.className}Api.get${model.className}(detail.value.id)
        |  ${if (editable) "emit('success')" else ""}
        |}
    """.trimMargin() else ""
    val closeGuard = if (hasPanels || editable) "    :before-close=\"closeWorkspace\"" else ""
    val tabGuard = if (hasPanels || editable) " :before-leave=\"leavePanel\"" else ""
    val panelGuard = buildList {
        if (hasPanels || editable) add("""
            const activePanel = ref<{ beforeLeave?: () => Promise<boolean> }>()
            const leavePanel = async () => {
              ${if (editable) "if ((await formRef.value?.beforeLeave?.()) === false) return false" else ""}
              ${if (hasPanels) "return (await activePanel.value?.beforeLeave?.()) !== false" else "return true"}
            }
        """.trimIndent())
        if (hasPanels || editable) add("""
            // leavePanel 已经覆盖基本信息表单和子页签，关闭时不要重复询问。
            const closeWorkspace = async (done: () => void) => {
              if (!(await leavePanel())) return
              done()
            }
        """.trimIndent())
    }.joinToString("\n")
    val relationState = if (workspace.tabs.any { it.source == LsiLowcodeDetailTabSource.RELATION }) """
        |const relationRows = (propertyPath: string, filterProperty?: string, filterValue?: string): EntityRecord[] => {
        |  const value = readValue(detail.value, propertyPath)
        |  if (!Array.isArray(value)) return []
        |  const rows = value as EntityRecord[]
        |  if (!filterProperty || filterValue === undefined) return rows
        |  return rows.filter((row) => String(readValue(row, filterProperty)) === filterValue)
        |}
    """.trimMargin() else ""
    val rowType = if (workspace.tabs.any { it.source != LsiLowcodeDetailTabSource.CUSTOM_PANEL }) "type EntityRecord = Record<string, any> & { id?: EntityId }" else ""
    val pageType = if (workspace.tabs.any { it.source == LsiLowcodeDetailTabSource.REST_PAGE }) "type PageResult = { list: EntityRecord[]; total: number }" else ""
    val editorState = if (editable) renderWorkspaceEditorState(model) else renderReadOnlyWorkspaceOpen(model)
    val titleState = renderWorkspaceTitleState(model, workspace, editable)
    // 可编辑工作台的基本信息本身就是第一个页签，因此页签不能再要求已有记录：新建时也要能填基本信息。
    val tabsOpen = if (editable) {
        "      <el-tabs v-model=\"activeTab\" class=\"detail-workspace__tabs\"$tabGuard @tab-change=\"loadActiveTab\">"
    } else {
        "      <el-tabs v-if=\"detail?.id != null\" v-model=\"activeTab\" class=\"detail-workspace__tabs\"$tabGuard @tab-change=\"loadActiveTab\">"
    }
    val initialTab = if (editable) BASIC_INFO_TAB_CODE else (workspace.tabs.firstOrNull()?.tabCode?.escapeTypescript() ?: "summary")

    return """
        |<!-- generated by studio，请勿手工修改。 -->
        |<template>
        |  <el-dialog
        |    v-model="dialogVisible"
        |    class="detail-workspace-dialog"
        |    destroy-on-close
        |    fullscreen
        |    :show-close="true"
        |$closeGuard
        |  >
        |    <template #header>
        |      <div class="detail-workspace__header">
        |        <div class="detail-workspace__identity">
        |          <strong>{{ workspaceTitle }}</strong>
        |          <span v-if="workspaceSubtitle">{{ workspaceSubtitle }}</span>
        |        </div>
        |$headerActions
        |      </div>
        |    </template>
        |
        |    <div class="detail-workspace">
        |$tabsOpen
        |$basicPane
        |$panes
        |      </el-tabs>
        |    </div>
        |  </el-dialog>
        |</template>
        |
        |<script setup lang="ts">
        |$imports
        |
        |type ${model.className}Detail = Awaited<ReturnType<typeof ${model.className}Api.get${model.className}>>
        |type EntityId = string | number
        |$rowType
        |$pageType
        |
        |defineOptions({ name: '${model.className}DetailWorkspace' })
        |
        |const dialogVisible = ref(false)
        |const loading = ref(false)
        |const detail = ref<${model.className}Detail>()
        |const activeTab = ref('$initialTab')
        |$editorState
        |$panelGuard
        |$panelRefresh
        |
        |$state
        |
        |const readValue = (source: unknown, propertyPath: string): unknown => {
        |  return propertyPath.split('.').reduce<unknown>((value, key) => {
        |    if (!value || typeof value !== 'object') return undefined
        |    return (value as Record<string, unknown>)[key]
        |  }, source)
        |}
        |
        |const displayValue = (value: unknown): string => {
        |  if (value === undefined || value === null || value === '') return '-'
        |  if (typeof value === 'object') return JSON.stringify(value)
        |  return String(value)
        |}
        |
        |$titleState
        |
        |$relationState
        |
        |defineExpose({ open })
        |</script>
        |$styles
    """.trimMargin() + "\n"
}

/** 可编辑工作台把基本信息渲染成第一个页签，占用的页签编码不允许被元数据重复声明。 */
internal const val BASIC_INFO_TAB_CODE = "basic"

private fun validateDetailWorkspace(
    workspace: LsiLowcodeDetailWorkspace,
    modelsByCode: Map<String, LowcodeModelMeta>,
    editable: Boolean,
) {
    require(workspace.tabs.isNotEmpty()) {
        "详情工作台至少需要一个页签"
    }
    require(!editable || workspace.tabs.none { it.tabCode == BASIC_INFO_TAB_CODE }) {
        "详情工作台页签编码 $BASIC_INFO_TAB_CODE 已由基本信息页占用"
    }
    require(workspace.tabs.map(LsiLowcodeDetailTab::tabCode).distinct().size == workspace.tabs.size) {
        "详情工作台页签编码不能重复"
    }
    workspace.tabs.forEach { tab ->
        when (tab.source) {
            LsiLowcodeDetailTabSource.CUSTOM_PANEL -> require(tab.componentKey?.matches(Regex("[A-Za-z][A-Za-z0-9_.-]{0,127}")) == true) {
                "详情工作台页签 ${tab.tabCode} 必须配置合法的注册组件 componentKey"
            }
            LsiLowcodeDetailTabSource.RELATION -> require(!tab.propertyPath.isNullOrBlank()) {
                "详情工作台页签 ${tab.tabCode} 必须配置 propertyPath"
            }

            LsiLowcodeDetailTabSource.MODEL_PAGE -> {
                val sourceCode = requireNotNull(tab.sourceModelCode) {
                    "详情工作台页签 ${tab.tabCode} 必须配置 sourceModelCode"
                }
                val source = requireNotNull(modelsByCode[sourceCode]) {
                    "详情工作台页签 ${tab.tabCode} 引用了不存在的模型: $sourceCode"
                }
                require(source.routeConfig?.enabledOperations?.contains("PAGE") == true) {
                    "详情工作台页签 ${tab.tabCode} 的模型未启用 PAGE: $sourceCode"
                }
                require(!tab.queryParameter.isNullOrBlank()) {
                    "详情工作台页签 ${tab.tabCode} 必须配置 queryParameter"
                }
            }

            LsiLowcodeDetailTabSource.REST_PAGE -> {
                val path = tab.path
                require(!path.isNullOrBlank() && path.startsWith('/')) {
                    "详情工作台页签 ${tab.tabCode} 必须配置绝对 REST path"
                }
                require(!tab.queryParameter.isNullOrBlank()) {
                    "详情工作台页签 ${tab.tabCode} 必须配置 queryParameter"
                }
            }
        }
        require(tab.source == LsiLowcodeDetailTabSource.CUSTOM_PANEL || tab.columns.isNotEmpty()) {
            "详情工作台页签 ${tab.tabCode} 至少需要一列"
        }
    }
}

private fun renderWorkspaceImports(
    model: LowcodeModelMeta,
    fields: List<LowcodeFieldMeta>,
    workspace: LsiLowcodeDetailWorkspace,
    modelsByCode: Map<String, LowcodeModelMeta>,
    editable: Boolean,
): String {
    val lines = linkedSetOf<String>()
    if (workspace.tabs.any { it.source == LsiLowcodeDetailTabSource.CUSTOM_PANEL }) {
        lines += "import DetailWorkspacePanel from '@iot/components/DetailWorkspacePanel/index.vue'"
    }
    if (!editable && workspace.summary.any { item -> fields.any { field -> field.fieldCode == item.propertyPath && field.isTemporal() } }) {
        lines += "import { formatDate } from '@ui-kit/utils/format-time'"
    }
    if (workspace.tabs.any { tab -> tab.source == LsiLowcodeDetailTabSource.REST_PAGE }) {
        lines += "import request from '@ui-kit/http'"
    }
    lines += "import * as ${model.className}Api from './${model.className}Api'"
    workspace.tabs
        .mapNotNull { tab -> tab.sourceModelCode?.let(modelsByCode::get) }
        .distinctBy(LowcodeModelMeta::modelCode)
        .forEach { source ->
            lines += "import * as ${source.className}Api from '../${source.className}/${source.className}Api'"
        }
    return lines.joinToString("\n")
}

private fun renderSummaryItem(
    propertyPath: String,
    label: String,
    fields: List<LowcodeFieldMeta>,
): String {
    val value = propertyPath.toOptionalAccess("detail")
    val field = fields.singleOrNull { item -> item.fieldCode == propertyPath }
    val content = when {
        field?.dictCode != null -> "<dict-tag type=\"${requireNotNull(field.dictCode).escapeHtml()}\" :value=\"$value\" />"
        field?.isTemporal() == true -> "{{ $value ? formatDate(new Date($value)) : '-' }}"
        else -> "{{ $value ?? '-' }}"
    }
    return """
        |        <el-descriptions-item label="${label.escapeHtml()}">$content</el-descriptions-item>
    """.trimMargin()
}

/**
 * 可编辑工作台把基本信息做成第一个页签：页签存在即代表「先看/填基本信息」，子页签才依赖已保存记录。
 */
private fun renderBasicInfoPane(className: String, tabCode: String): String = """
    |        <el-tab-pane label="基本信息" name="$tabCode">
    |          <div class="detail-workspace__pane-scroll">
    |            <$className
    |              ref="formRef"
    |              :readonly="mode === 'view'"
    |              :record="detail"
    |              :show-title="false"
    |              @success="handleFormSuccess"
    |            />
    |          </div>
    |        </el-tab-pane>
""".trimMargin()

private fun renderTab(
    tab: LsiLowcodeDetailTab,
    modelCode: String,
    detailReady: Boolean = false,
): String {
    val content = when (tab.source) {
        LsiLowcodeDetailTabSource.CUSTOM_PANEL -> renderCustomPanel(tab, modelCode)
        LsiLowcodeDetailTabSource.RELATION -> renderRelationTab(tab)
        LsiLowcodeDetailTabSource.MODEL_PAGE -> renderModelPageTab(tab)
        LsiLowcodeDetailTabSource.REST_PAGE -> renderRestPageTab(tab)
    }
    // 子对象页依赖已保存记录：新建时禁用，保存基本信息后自动可用。
    val disabled = if (detailReady) " :disabled=\"detail?.id == null\"" else ""
    return """
        |        <el-tab-pane label="${tab.label.escapeHtml()}" name="${tab.tabCode.escapeHtml()}"${disabled}>
        |          <template v-if="activeTab === '${tab.tabCode.escapeTypescript().escapeHtml()}'">
        |$content
        |          </template>
        |        </el-tab-pane>
    """.trimMargin()
}

private fun renderRelationTab(tab: LsiLowcodeDetailTab): String {
    val propertyPath = requireNotNull(tab.propertyPath).escapeTypescript()
    val args = buildList {
        add("'$propertyPath'")
        tab.filterProperty?.let { property ->
            add("'${property.escapeTypescript()}'")
            add("'${requireNotNull(tab.filterValue).escapeTypescript()}'")
        }
    }.joinToString(", ")
    return renderTable(tab.columns, "relationRows($args)")
}

private fun renderModelPageTab(tab: LsiLowcodeDetailTab): String {
    val variable = tab.tabCode.toSafeVariable()
    val rows = "${variable}Rows"
    val params = "${variable}Params"
    val total = "${variable}Total"
    val loading = "${variable}Loading"
    return """
        |          <div class="detail-workspace__tab-toolbar">
        |            <span>${tab.label.escapeHtml()}</span>
        |            <el-button :loading="$loading" link type="primary" @click="load${variable.capitalizeAscii()}"><Icon icon="ep:refresh" />刷新</el-button>
        |          </div>
        |          <el-table v-loading="$loading" :data="$rows" border>
        |${renderColumns(tab.columns, params)}
        |          </el-table>
        |          <Pagination v-model:limit="$params.pageSize" v-model:page="$params.pageNo" :total="$total" @pagination="load${variable.capitalizeAscii()}" />
    """.trimMargin()
}

private fun renderRestPageTab(tab: LsiLowcodeDetailTab): String {
    val variable = tab.tabCode.toSafeVariable()
    val rows = "${variable}Rows"
    val params = "${variable}Params"
    val total = "${variable}Total"
    val loading = "${variable}Loading"
    return """
        |          <div class="detail-workspace__tab-toolbar">
        |            <span>${tab.label.escapeHtml()}</span>
        |            <el-button :loading="$loading" link type="primary" @click="load${variable.capitalizeAscii()}"><Icon icon="ep:refresh" />刷新</el-button>
        |          </div>
        |          <el-table v-loading="$loading" :data="$rows" border>
        |${renderColumns(tab.columns, params)}
        |          </el-table>
        |          <Pagination v-model:limit="$params.pageSize" v-model:page="$params.pageNo" :total="$total" @pagination="load${variable.capitalizeAscii()}" />
    """.trimMargin()
}

private fun renderTable(
    columns: List<LsiLowcodeDetailColumn>,
    dataExpression: String,
): String = """
        |          <el-table :data="$dataExpression" border>
        |${renderColumns(columns)}
        |            <template #empty><el-empty description="暂无数据" /></template>
        |          </el-table>
    """.trimMargin()

private fun renderColumns(columns: List<LsiLowcodeDetailColumn>, pageParameters: String? = null): String {
    val rowNumber = renderRowNumberColumn(pageParameters).prependIndent("            ")
    val values = columns.filterNot { it.propertyPath == "id" }.joinToString("\n") { column ->
        """
        |            <el-table-column label="${column.label.escapeHtml()}" min-width="140">
        |              <template #default="scope">{{ displayValue(readValue(scope.row, '${column.propertyPath.escapeTypescript()}')) }}</template>
        |            </el-table-column>
        """.trimMargin()
    }
    return listOf(rowNumber, values).filter(String::isNotBlank).joinToString("\n")
}

private fun renderWorkspaceState(
    workspace: LsiLowcodeDetailWorkspace,
    modelsByCode: Map<String, LowcodeModelMeta>,
): String {
    val parts = workspace.tabs.mapNotNull { tab ->
        when (tab.source) {
            LsiLowcodeDetailTabSource.RELATION, LsiLowcodeDetailTabSource.CUSTOM_PANEL -> null
            LsiLowcodeDetailTabSource.MODEL_PAGE -> renderModelPageState(tab, requireNotNull(modelsByCode[tab.sourceModelCode]))
            LsiLowcodeDetailTabSource.REST_PAGE -> renderRestPageState(tab)
        }
    }
    val stateSource = parts.joinToString("\n")
    val loaders = workspace.tabs
        .filter { tab -> tab.source in setOf(LsiLowcodeDetailTabSource.MODEL_PAGE, LsiLowcodeDetailTabSource.REST_PAGE) }
        .joinToString("\n") { tab ->
            "    case '${tab.tabCode.escapeTypescript()}': await load${tab.tabCode.toSafeVariable().capitalizeAscii()}(); break"
        }
    return """
        |$stateSource
        |
        |const loadActiveTab = async () => {
        |  if (!detail.value) return
        |  switch (activeTab.value) {
        |$loaders
        |  }
        |}
    """.trimMargin()
}

private fun renderModelPageState(tab: LsiLowcodeDetailTab, source: LowcodeModelMeta): String {
    val variable = tab.tabCode.toSafeVariable()
    val params = "${variable}Params"
    val rows = "${variable}Rows"
    val total = "${variable}Total"
    val loading = "${variable}Loading"
    val function = "load${variable.capitalizeAscii()}"
    val api = "${source.className}Api"
    return """
        |const $loading = ref(false)
        |const $rows = ref<EntityRecord[]>([])
        |const $total = ref(0)
        |const $params = reactive({ pageNo: 1, pageSize: 10 })
        |
        |const $function = async () => {
        |  if (!detail.value) return
        |  $loading.value = true
        |  try {
        |    const data = await $api.get${source.className}Page({
        |      ...$params,
        |      ${requireNotNull(tab.queryParameter).escapeTypescript()}: detail.value.id,
        |    })
        |    $rows.value = data.list
        |    $total.value = Number(data.total)
        |  } finally {
        |    $loading.value = false
        |  }
        |}
    """.trimMargin()
}

private fun renderRestPageState(tab: LsiLowcodeDetailTab): String {
    val variable = tab.tabCode.toSafeVariable()
    val params = "${variable}Params"
    val rows = "${variable}Rows"
    val total = "${variable}Total"
    val loading = "${variable}Loading"
    val function = "load${variable.capitalizeAscii()}"
    val fixedQuery = tab.fixedQuery.entries.joinToString(",\n") { (key, value) ->
        "      '${key.escapeTypescript()}': '${value.escapeTypescript()}',"
    }
    val queryParameter = requireNotNull(tab.queryParameter).escapeTypescript()
    return """
        |const $loading = ref(false)
        |const $rows = ref<EntityRecord[]>([])
        |const $total = ref(0)
        |const $params = reactive({ pageNo: 1, pageSize: 10 })
        |
        |const $function = async () => {
        |  if (!detail.value) return
        |  $loading.value = true
        |  try {
        |    const data = await request.get<PageResult>({
        |      url: '${requireNotNull(tab.path).escapeTypescript()}',
        |      params: {
        |$fixedQuery
        |        $queryParameter: detail.value.id,
        |        ...$params,
        |      },
        |    })
        |    $rows.value = data.list
        |    $total.value = Number(data.total)
        |  } finally {
        |    $loading.value = false
        |  }
        |}
    """.trimMargin()
}

private fun renderWorkspaceStyles(): String = """
    |<style scoped>
    |.detail-workspace__overview { display: flex; align-items: flex-start; gap: 16px; }
    |.detail-workspace__summary { flex: 1; min-width: 0; }
    |.detail-workspace__image { width: 112px; height: 112px; flex-shrink: 0; }
    |@media (max-width: 640px) { .detail-workspace__overview { flex-wrap: wrap; } .detail-workspace__summary { flex-basis: 100%; } }
    |.detail-workspace {
    |  display: flex;
    |  flex-direction: column;
    |  height: calc(100vh - 110px);
    |  min-height: 0;
    |  gap: 16px;
    |}
    |
    |.detail-workspace__header {
    |  display: flex;
    |  align-items: center;
    |  justify-content: space-between;
    |  gap: 16px;
    |  width: 100%;
    |}
    |
    |.detail-workspace__identity,
    |.detail-workspace__header-actions {
    |  display: flex;
    |  align-items: center;
    |  gap: 16px;
    |}
    |
    |.detail-workspace__header strong {
    |  font-size: 18px;
    |}
    |
    |.detail-workspace__header span {
    |  color: var(--el-text-color-secondary);
    |  font-size: 13px;
    |}
    |
    |/* 页签栏固定在顶部：Element Plus 的 .el-tabs--top 用 column-reverse（DOM 里内容在前、页签头在后），
    |   宿主 scoped 规则特异性更高，必须与它同向；写成 column 会把页签头排到内容下方（2026-11-01 实测回归）。 */
    |.detail-workspace__tabs {
    |  flex: 1 1 auto;
    |  min-height: 0;
    |  display: flex;
    |  flex-direction: column-reverse;
    |}
    |.detail-workspace__pane-scroll {
    |  flex: 1 1 auto;
    |  min-height: 0;
    |  overflow: auto;
    |}
    |
    |/* 基本信息较长（含地图），保存/重置操作条吸顶，滚动时仍可提交。 */
    |.detail-workspace__pane-scroll :deep(.generated-form__header) {
    |  position: sticky;
    |  top: 0;
    |  z-index: 1;
    |  background: var(--el-bg-color);
    |}
    |
    |.detail-workspace__tabs :deep(.el-tabs__content) {
    |  flex: 1 1 auto;
    |  min-height: 0;
    |}
    |
    |.detail-workspace__tab-toolbar {
    |  display: flex;
    |  align-items: center;
    |  justify-content: space-between;
    |  margin-bottom: 12px;
    |  color: var(--el-text-color-secondary);
    |}
    |
    |.detail-workspace__tabs :deep(.el-tab-pane) {
    |  flex: 1 1 auto;
    |  min-height: 0;
    |  height: 100%;
    |  display: flex;
    |  flex-direction: column;
    |}
    |
    |.detail-workspace-dialog :deep(.el-dialog__body) {
    |  height: calc(100vh - 110px);
    |  overflow: auto;
    |}
    |</style>
""".trimMargin()

private fun String.toOptionalAccess(root: String): String = split('.').fold(root) { value, property ->
    "$value?.${property.escapeTypescript()}"
}

private fun String.toSafeVariable(): String = replace(Regex("[^A-Za-z0-9_]"), "_").let { value ->
    value.ifBlank { "tab" }.let { candidate ->
        if (candidate.first().isDigit()) "tab_$candidate" else candidate
    }
}

private fun String.capitalizeAscii(): String = replaceFirstChar { character -> character.uppercase() }
