package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeFieldMeta
import site.addzero.platform.lowcode.generator.LowcodeModelMeta
import site.addzero.platform.lowcode.generator.LowcodeQueryOperator
import site.addzero.platform.lowcode.generator.LsiLowcodeExcel

internal fun renderPage(
    model: LowcodeModelMeta,
    fields: List<LowcodeFieldMeta>,
    queryFields: List<FrontendQueryField>,
    routePath: String,
    operations: Set<String>,
    hasForm: Boolean,
    hasDetail: Boolean,
    useWorkspaceEditor: Boolean,
    treeTable: FrontendTreeTable?,
    tree: site.addzero.platform.lowcode.generator.LsiLowcodeTree?,
    relations: List<FrontendRelation>,
    excel: LsiLowcodeExcel?,
): String {
    if (tree != null) {
        return renderTreePage(model, fields, operations, hasForm, tree)
    }
    val visibleQueryFields = queryFields.filterNot { query -> query.parameterName in treeTable?.queryParameters.orEmpty() }
    // 名称查询条件是列表页的必备入口，无论条件多少都常显；其余条件按元数据顺序常显前几项，
    // 超出部分折叠到「展开」，避免筛选区挤占列表空间。
    val collapsibleParameters = visibleQueryFields
        .filterNot(FrontendQueryField::isNameQuery)
        .drop(QUERY_COLLAPSE_FIELD_LIMIT)
        .mapTo(hashSetOf(), FrontendQueryField::parameterName)
    val collapsibleQueryFields = visibleQueryFields
        .filter { query -> query.parameterName in collapsibleParameters }
    val queryControls = visibleQueryFields
        .filterNot { query -> query.parameterName in collapsibleParameters }
        .joinToString("\n") { query -> query.renderQueryControl() }
    val collapsedQueryControls = collapsibleQueryFields
        .joinToString("\n") { query -> query.renderQueryControl("v-show=\"queryExpanded\"") }
        .takeIf(String::isNotEmpty)
        ?.let { controls -> "\n$controls" }
        .orEmpty()
    val hiddenFields = model.routeConfig?.listHiddenFields.orEmpty()
    val visibleFields = fields.filter { it.listVisible && it.fieldCode != "id" && it.fieldCode !in hiddenFields }
    val fieldColumns = visibleFields.map(LowcodeFieldMeta::renderColumn)
    val relationColumns = relations
        .filter { relation -> relation.relation.listVisible }
        .map(FrontendRelation::renderColumn)
    val columns = (fieldColumns + relationColumns).joinToString("\n")
    val queryParameterNames = queryFields.mapTo(hashSetOf(), FrontendQueryField::parameterName)
    val queryDefaults = buildList {
        queryFields.forEach { query ->
            add(query.parameterName to query.initialValue().asTreeValueType(query.parameterName, treeTable))
        }
        treeTable?.queryParameters
            ?.filterNot(queryParameterNames::contains)
            ?.forEach { parameter -> add(parameter to treeTable.initialQueryValue()) }
    }.joinToString(",\n") { (name, value) -> "  $name: $value" }
    val dictionaryFunctions = dictionaryFunctions(visibleQueryFields.map(FrontendQueryField::field))
    val dictionaryImport = dictionaryFunctions
        .takeIf(Set<String>::isNotEmpty)
        ?.let { functions -> "import { ${functions.joinToString()} } from '@ui-kit/host'\n" }
        .orEmpty()
    val dateImport = if (visibleFields.any(LowcodeFieldMeta::isTemporal)) {
        "import { dateFormatter } from '@ui-kit/utils/format-time'\n"
    } else {
        ""
    }
    val hasDialogForm = hasForm && !useWorkspaceEditor
    val formImport = if (hasDialogForm) "import ${model.className}Form from './${model.className}Form.vue'\n" else ""
    val detailImport = if (hasDetail) "import ${model.className}Detail from './${model.className}Detail.vue'\n" else ""
    val treeImport = treeTable
        ?.takeUnless { tree -> tree.sourceModel.className == model.className && tree.sourceRoute.path == routePath }
        ?.let { tree -> "import * as ${tree.apiName} from '../${tree.sourceModel.className}/${tree.sourceModel.className}Api'\n" }
        .orEmpty()
    val treeFormImport = treeTable?.renderFormImport(model).orEmpty()
    val createButton = if ("CREATE" in operations) {
        val handler = if (useWorkspaceEditor) "openWorkspace('create')" else "openForm('create')"
        """
        <el-button type="primary" @click="$handler">
          <Icon class="mr-5px" icon="ep:plus" />新增
        </el-button>
        """.trimIndent().prependIndent("        ")
    } else {
        ""
    }
    val batchDeleteButton = if ("DELETE_LIST" in operations) {
        """
        <el-button :disabled="checkedIds.length === 0" type="danger" @click="handleDeleteBatch">
          <Icon class="mr-5px" icon="ep:delete" />批量删除
        </el-button>
        """.trimIndent().prependIndent("        ")
    } else {
        ""
    }
    val exportButton = if (excel?.exportEnabled == true) {
        """
        <el-button :loading="exportLoading" type="success" @click="handleExport">
          <Icon class="mr-5px" icon="ep:download" />导出
        </el-button>
        """.trimIndent().prependIndent("        ")
    } else {
        ""
    }
    val selectionColumn = if ("DELETE_LIST" in operations) {
        "<el-table-column align=\"center\" type=\"selection\" width=\"55\" />".prependIndent("      ")
    } else {
        ""
    }
    val rowActions = buildList {
        if (hasDetail && !(useWorkspaceEditor && "UPDATE" in operations)) {
            add("<el-button link type=\"primary\" @click=\"openDetail(scope.row.id)\">查看</el-button>")
        }
        if ("UPDATE" in operations && "GET" in operations) {
            val handler = if (useWorkspaceEditor) "openWorkspace('update', scope.row.id)" else "openForm('update', scope.row.id)"
            add("<el-button link type=\"primary\" @click=\"$handler\">编辑</el-button>")
        }
        if ("DELETE" in operations) {
            add("<el-button link type=\"danger\" @click=\"handleDelete(scope.row.id)\">删除</el-button>")
        }
    }.joinToString("\n") { action -> action.prependIndent("    ") }
    val actionColumn = if (rowActions.isNotBlank()) {
        """
            |<el-table-column align="center" fixed="right" label="操作" width="160">
            |  <template #default="scope">
            |$rowActions
            |  </template>
            |</el-table-column>
        """.trimMargin().prependIndent("      ")
    } else {
        ""
    }
    val formComponent = if (hasDialogForm) {
        "<${model.className}Form ref=\"formRef\" @success=\"getList\" />".prependIndent("  ")
    } else {
        ""
    }
    val detailComponent = if (hasDetail) {
        val success = if (useWorkspaceEditor) " @success=\"getList\"" else ""
        "<${model.className}Detail ref=\"detailRef\"$success />".prependIndent("  ")
    } else {
        ""
    }
    val formState = if (hasDialogForm) {
        val defaultsArgument = if (treeTable == null) "undefined" else "createFormDefaults()"
        """
        const formRef = ref()
        const openForm = (type: 'create' | 'update', id?: EntityId) => {
          formRef.value?.open(type, id, type === 'create' ? $defaultsArgument : undefined)
        }
        """.trimIndent()
    } else {
        ""
    }
    val detailState = when {
        !hasDetail -> ""
        useWorkspaceEditor -> {
            val workspaceDefaults = if (treeTable == null) "" else ", type === 'create' ? createFormDefaults() : undefined"
            """
                const detailRef = ref()
                ${if ("UPDATE" !in operations) "const openDetail = (id: EntityId) => detailRef.value?.open('view', id)" else ""}
                const openWorkspace = (type: 'create' | 'update', id?: EntityId) => {
                  detailRef.value?.open(type, id$workspaceDefaults)
                }
            """.trimIndent()
        }
        else -> """
            const detailRef = ref()
            const openDetail = (id: EntityId) => {
              detailRef.value?.open(id)
            }
        """.trimIndent()
    }
    val singleDeleteState = if ("DELETE" in operations) {
        """
        const handleDelete = async (id?: EntityId) => {
          if (id === undefined) return
          await message.delConfirm()
          await ${model.className}Api.delete${model.className}(id)
          message.success(t('common.delSuccess'))
          await getList()
        }
        """.trimIndent()
    } else {
        ""
    }
    val batchDeleteState = if ("DELETE_LIST" in operations) {
        """
        const checkedIds = ref<EntityId[]>([])
        const handleSelectionChange = (rows: ${model.className}Row[]) => {
          checkedIds.value = rows.map((row) => row.id).filter((id): id is EntityId => id !== undefined)
        }

        const handleDeleteBatch = async () => {
          await message.delConfirm()
          await ${model.className}Api.delete${model.className}List(checkedIds.value)
          message.success(t('common.delSuccess'))
          checkedIds.value = []
          await getList()
        }
        """.trimIndent()
    } else {
        ""
    }
    val selectionListener = if ("DELETE_LIST" in operations) " @selection-change=\"handleSelectionChange\"" else ""
    val exportImports = if (excel?.exportEnabled == true) {
        "import request from '@ui-kit/http'\nimport download from '@ui-kit/utils/download'\n"
    } else {
        ""
    }
    val imports = "${dictionaryImport}${dateImport}${exportImports}import * as ${model.className}Api from './${model.className}Api'\n$treeImport$treeFormImport$formImport$detailImport"
        .trimEnd()
    val queryDefaultsSource = if (queryDefaults.isBlank()) "" else ",\n$queryDefaults"
    val pageActions = listOf(createButton, exportButton, batchDeleteButton).filter(String::isNotBlank).joinToString("\n")
    val queryActions = pageActions.takeIf { treeTable == null }.orEmpty()
    val queryExpandedState = if (collapsibleQueryFields.isEmpty()) "" else "\nconst queryExpanded = ref(false)"
    val queryToggle = if (collapsibleQueryFields.isEmpty()) {
        ""
    } else {
        """
        <el-button link @click="queryExpanded = !queryExpanded">
          {{ queryExpanded ? '收起' : '展开' }}
          <Icon :icon="queryExpanded ? 'ep:arrow-up' : 'ep:arrow-down'" />
        </el-button>
        """.trimIndent().prependIndent("      ")
    }
    val queryPanel = """
        |<ContentWrap>
        |  <el-form ref="queryFormRef" :inline="true" :model="queryParams" class="-mb-15px">
        |$queryControls$collapsedQueryControls
        |    <el-form-item>
        |      <el-button @click="handleQuery"><Icon class="mr-5px" icon="ep:search" />查询</el-button>
        |      <el-button @click="resetQuery"><Icon class="mr-5px" icon="ep:refresh" />重置</el-button>
        |$queryActions$queryToggle
        |    </el-form-item>
        |  </el-form>
        |</ContentWrap>
    """.trimMargin().prependIndent("  ")
    val tablePanel = """
        |<ContentWrap>
        |  <el-table v-loading="loading" :data="rows"$selectionListener>
        |$selectionColumn
        |${renderRowNumberColumn("queryParams").prependIndent("    ")}
        |$columns
        |$actionColumn
        |  </el-table>
        |  <Pagination v-model:limit="queryParams.pageSize" v-model:page="queryParams.pageNo" :total="total" @pagination="getList" />
        |</ContentWrap>
    """.trimMargin().prependIndent("  ")
    val pageBody = if (treeTable == null) {
        "$queryPanel\n\n$tablePanel"
    } else {
        val treePanel = treeTable.renderPanel()
        """
            |  <ContentWrap>
            |    <div class="tree-table-layout__toolbar">
            |      <strong>${model.displayName.escapeHtml()}列表</strong>
            |      <div>
            |$pageActions
            |      </div>
            |    </div>
            |  </ContentWrap>
            |
            |  <div class="tree-table-layout">
            |$treePanel
            |    <main class="tree-table-layout__main">
            |$queryPanel
            |
            |$tablePanel
            |    </main>
            |  </div>
        """.trimMargin()
    }
    val treeState = treeTable?.renderState().orEmpty()
    val createDefaultsState = treeTable?.takeIf { hasForm }?.renderCreateDefaults(model, relations).orEmpty()
    val relationDisplayState = if (relationColumns.isEmpty()) {
        ""
    } else {
        """
        const relationLabel = (item: unknown) => {
          if (!item || typeof item !== 'object') return String(item ?? '')
          const value = item as { id?: EntityId; name?: string }
          return value.name ?? String(value.id ?? '')
        }

        const relationDisplay = (value: unknown) => {
          const values = Array.isArray(value) ? value : [value]
          const labels = values.filter(Boolean).map(relationLabel).filter(Boolean)
          return labels.length ? labels.join(', ') : '-'
        }
        """.trimIndent()
    }
    val rangedQueries = queryFields.filter { query -> query.condition.operator == LowcodeQueryOperator.BETWEEN }
    val normalizedQueryState = rangedQueries.renderNormalizedQueryState()
    val queryParamsExpression = if (rangedQueries.isEmpty()) "queryParams" else "normalizedQueryParams()"
    val exportState = excel?.takeIf(LsiLowcodeExcel::exportEnabled)?.let { config ->
        """
        const exportLoading = ref(false)
        const handleExport = async () => {
          await message.exportConfirm()
          exportLoading.value = true
          try {
            const data = await request.download({ url: '${routePath.escapeTypescript()}/export-excel', params: $queryParamsExpression })
            download.excel(data, '${config.fileName.escapeTypescript()}')
          } finally {
            exportLoading.value = false
          }
        }
        """.trimIndent()
    }.orEmpty()
    val resetState = treeTable?.renderResetState()?.let { "$it\n" }.orEmpty()
    val resetQueryExpanded = if (collapsibleQueryFields.isEmpty()) "" else "\n  queryExpanded.value = false"
    val resetRestore = treeTable?.renderResetRestore()?.let { "$it\n" }.orEmpty()
    val mountedState = if (treeTable == null) "onMounted(getList)" else "onMounted(() => loadTree())"
    val styles = treeTable?.renderStyles()?.let { "\n$it" }.orEmpty()
    val messageState = if (
        "DELETE" in operations || "DELETE_LIST" in operations ||
        treeTable?.config?.draggable == true || excel?.exportEnabled == true
    ) {
        "const message = useMessage()"
    } else {
        ""
    }
    val i18nState = if (
        "DELETE" in operations || "DELETE_LIST" in operations || treeTable?.canDelete == true
    ) {
        "const { t } = useI18n()"
    } else {
        ""
    }
    val components = listOf(formComponent, detailComponent, treeTable?.renderFormComponent().orEmpty())
        .filter(String::isNotBlank)
        .joinToString("\n")
    return """
        |<!-- generated by studio，请勿手工修改。 -->
        |<template>
        |$pageBody
        |
        |$components
        |</template>
        |
        |<script setup lang="ts">
        |$imports
        |
        |type ${model.className}Row = Awaited<ReturnType<typeof ${model.className}Api.get${model.className}Page>>['list'][number]
        |type EntityId = string | number
        |
        |defineOptions({ name: '${model.className}' })
        |
        |$messageState
        |$i18nState
        |const loading = ref(false)
        |const total = ref(0)
        |const rows = ref<${model.className}Row[]>([])
        |const queryFormRef = ref()$queryExpandedState
        |const queryParams = reactive({
        |  pageNo: 1,
        |  pageSize: 10$queryDefaultsSource
        |})
        |$relationDisplayState
        |$normalizedQueryState
        |
        |const getList = async () => {
        |  loading.value = true
        |  try {
        |    const data = await ${model.className}Api.get${model.className}Page($queryParamsExpression)
        |    rows.value = data.list
        |    total.value = Number(data.total)
        |  } finally {
        |    loading.value = false
        |  }
        |}
        |
        |const handleQuery = () => {
        |  queryParams.pageNo = 1
        |  getList()
        |}
        |
        |const resetQuery = () => {$resetQueryExpanded
        |$resetState
        |  queryFormRef.value?.resetFields()
        |$resetRestore
        |  handleQuery()
        |}
        |
        |$formState
        |$createDefaultsState
        |
        |$detailState
        |
        |$treeState
        |
        |$singleDeleteState
        |
        |$batchDeleteState
        |$exportState
        |
        |$mountedState
        |</script>$styles
    """.trimMargin()
        .lineSequence()
        .joinToString("\n", postfix = "\n") { line -> line.trimEnd() }
}

private fun List<FrontendQueryField>.renderNormalizedQueryState(): String {
    if (isEmpty()) return ""
    val values = joinToString(",\n") { query ->
        val parameter = query.parameterName
        "  $parameter: queryParams.$parameter[0],\n  ${parameter}End: queryParams.$parameter[1]"
    }
    return """
        |const normalizedQueryParams = () => ({
        |  ...queryParams,
        |$values
        |})
    """.trimMargin()
}

private fun FrontendTreeTable.renderCreateDefaults(
    model: LowcodeModelMeta,
    relations: List<FrontendRelation>,
): String {
    val conditions = model.queries.flatMap { query -> query.items }
    val assignments = queryParameters.mapNotNull { parameter ->
        val fieldCode = conditions.firstOrNull { condition ->
            (condition.paramName ?: condition.fieldCode) == parameter
        }?.fieldCode ?: parameter
        val relation = relations.editableForForm().firstOrNull { candidate ->
            candidate.inputProperty == fieldCode || candidate.inputProperty == parameter
        } ?: return@mapNotNull null
        if (relation.multiple) {
            "  if (queryParams.$parameter != null) defaults.${relation.inputProperty} = [queryParams.$parameter]"
        } else {
            "  if (queryParams.$parameter != null) defaults.${relation.inputProperty} = queryParams.$parameter"
        }
    }
    if (assignments.isEmpty()) return "const createFormDefaults = () => ({})"
    return """
        |const createFormDefaults = () => {
        |  const defaults: Record<string, unknown> = {}
        |${assignments.joinToString("\n")}
        |  return defaults
        |}
    """.trimMargin()
}

private fun String.asTreeValueType(parameter: String, treeTable: FrontendTreeTable?): String =
    if (this == "undefined" && parameter in treeTable?.queryParameters.orEmpty()) {
        requireNotNull(treeTable).initialQueryValue()
    } else {
        this
    }

private fun FrontendTreeTable.initialQueryValue(): String =
    "undefined as TreeNode['${config.queryValueProperty.escapeTypescript()}'] | undefined"

/** 名称查询条件始终常显，不参与折叠；名称属性由模型显示名约定映射到 `name`。 */
private fun FrontendQueryField.isNameQuery(): Boolean = field.fieldCode == NAME_QUERY_FIELD_CODE

private const val NAME_QUERY_FIELD_CODE = "name"

/** 查询面板常显条件数量；名称条件之外的超出部分折叠到「展开」。 */
private const val QUERY_COLLAPSE_FIELD_LIMIT = 3
