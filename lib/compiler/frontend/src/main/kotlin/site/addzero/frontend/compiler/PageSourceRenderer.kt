package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeFieldMeta
import site.addzero.platform.lowcode.generator.LowcodeModelMeta

internal fun renderPage(
    model: LowcodeModelMeta,
    fields: List<LowcodeFieldMeta>,
    queryFields: List<FrontendQueryField>,
    routePath: String,
    operations: Set<String>,
    hasForm: Boolean,
    hasDetail: Boolean,
    treeTable: FrontendTreeTable?,
    tree: site.addzero.platform.lowcode.generator.LsiLowcodeTree?,
): String {
    if (tree != null) {
        return renderTreePage(model, fields, routePath, operations, hasForm, tree)
    }
    val visibleQueryFields = queryFields.filterNot { query -> query.parameterName in treeTable?.queryParameters.orEmpty() }
    val queryControls = visibleQueryFields.joinToString("\n") { query -> query.renderQueryControl() }
    val columns = fields.filter(LowcodeFieldMeta::listVisible).joinToString("\n") { field -> field.renderColumn() }
    val queryParameterNames = queryFields.mapTo(hashSetOf(), FrontendQueryField::parameterName)
    val queryDefaults = buildList {
        queryFields.forEach { query ->
            add(query.parameterName to query.initialValue().asTreeValueType(query.parameterName, treeTable))
        }
        treeTable?.queryParameters
            ?.filterNot(queryParameterNames::contains)
            ?.forEach { parameter -> add(parameter to treeTable.initialQueryValue()) }
    }.joinToString(",\n") { (name, value) -> "  $name: $value" }
    val dictionaryFields = fields + visibleQueryFields.map(FrontendQueryField::field)
    val dictionaryImport = if (
        dictionaryFields.any { field -> field.dictCode != null } || treeTable?.nodeTypeDictionaryCode != null
    ) {
        val symbols = buildList {
            add("DICT_TYPE")
            addAll(dictionaryFunctions(dictionaryFields))
        }
        "import { ${symbols.joinToString()} } from '@/utils/dict'\n"
    } else {
        ""
    }
    val dateImport = if (fields.any(LowcodeFieldMeta::isTemporal)) {
        "import { dateFormatter } from '@/utils/formatTime'\n"
    } else {
        ""
    }
    val formImport = if (hasForm) "import ${model.className}Form from './${model.className}Form.vue'\n" else ""
    val detailImport = if (hasDetail) "import ${model.className}Detail from './${model.className}Detail.vue'\n" else ""
    val treeImport = treeTable
        ?.takeUnless { tree -> tree.sourceModel.className == model.className && tree.sourceRoute.path == routePath }
        ?.let { tree -> "import * as ${tree.apiName} from '@/api${tree.sourceRoute.path.escapeTypescript()}'\n" }
        .orEmpty()
    val createButton = if ("CREATE" in operations) {
        """
        <el-button type="primary" @click="openForm('create')">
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
    val selectionColumn = if ("DELETE_LIST" in operations) {
        "<el-table-column align=\"center\" type=\"selection\" width=\"55\" />".prependIndent("      ")
    } else {
        ""
    }
    val rowActions = buildList {
        if (hasDetail) {
            add("<el-button link type=\"primary\" @click=\"openDetail(scope.row.id)\">查看</el-button>")
        }
        if ("UPDATE" in operations && "GET" in operations) {
            add("<el-button link type=\"primary\" @click=\"openForm('update', scope.row.id)\">编辑</el-button>")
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
    val formComponent = if (hasForm) {
        "<${model.className}Form ref=\"formRef\" @success=\"getList\" />".prependIndent("  ")
    } else {
        ""
    }
    val detailComponent = if (hasDetail) {
        "<${model.className}Detail ref=\"detailRef\" />".prependIndent("  ")
    } else {
        ""
    }
    val formState = if (hasForm) {
        """
        const formRef = ref()
        const openForm = (type: 'create' | 'update', id?: number) => {
          formRef.value?.open(type, id)
        }
        """.trimIndent()
    } else {
        ""
    }
    val detailState = if (hasDetail) {
        """
        const detailRef = ref()
        const openDetail = (id: number) => {
          detailRef.value?.open(id)
        }
        """.trimIndent()
    } else {
        ""
    }
    val singleDeleteState = if ("DELETE" in operations) {
        """
        const handleDelete = async (id?: number) => {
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
        const checkedIds = ref<number[]>([])
        const handleSelectionChange = (rows: ${model.className}Row[]) => {
          checkedIds.value = rows.map((row) => row.id).filter((id): id is number => id !== undefined)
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
    val imports = "${dictionaryImport}${dateImport}import * as ${model.className}Api from '@/api${routePath.escapeTypescript()}'\n$treeImport$formImport$detailImport"
        .trimEnd()
    val queryDefaultsSource = if (queryDefaults.isBlank()) "" else ",\n$queryDefaults"
    val pageActions = listOf(createButton, batchDeleteButton).filter(String::isNotBlank).joinToString("\n")
    val queryActions = pageActions.takeIf { treeTable == null }.orEmpty()
    val queryPanel = """
        |<ContentWrap>
        |  <el-form ref="queryFormRef" :inline="true" :model="queryParams" class="-mb-15px">
        |$queryControls
        |    <el-form-item>
        |      <el-button @click="handleQuery"><Icon class="mr-5px" icon="ep:search" />查询</el-button>
        |      <el-button @click="resetQuery"><Icon class="mr-5px" icon="ep:refresh" />重置</el-button>
        |$queryActions
        |    </el-form-item>
        |  </el-form>
        |</ContentWrap>
    """.trimMargin().prependIndent("  ")
    val tablePanel = """
        |<ContentWrap>
        |  <el-table v-loading="loading" :data="rows"$selectionListener>
        |$selectionColumn
        |    <el-table-column align="center" label="编号" prop="id" width="90" />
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
            |      <strong>${model.name}列表</strong>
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
    val resetState = treeTable?.renderResetState()?.let { "$it\n" }.orEmpty()
    val resetRestore = treeTable?.renderResetRestore()?.let { "$it\n" }.orEmpty()
    val mountedState = if (treeTable == null) "onMounted(getList)" else "onMounted(() => loadTree(true))"
    val styles = treeTable?.renderStyles()?.let { "\n$it" }.orEmpty()
    val messageState = if ("DELETE" in operations || "DELETE_LIST" in operations || treeTable?.config?.draggable == true) {
        "const message = useMessage()"
    } else {
        ""
    }
    val i18nState = if ("DELETE" in operations || "DELETE_LIST" in operations) "const { t } = useI18n()" else ""
    val components = listOf(formComponent, detailComponent).filter(String::isNotBlank).joinToString("\n")
    return """
        |<!-- generated by studio，如果要对代码做修改,请优先考虑增强compiler -->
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
        |
        |defineOptions({ name: '${model.className}' })
        |
        |$messageState
        |$i18nState
        |const loading = ref(false)
        |const total = ref(0)
        |const rows = ref<${model.className}Row[]>([])
        |const queryFormRef = ref()
        |const queryParams = reactive({
        |  pageNo: 1,
        |  pageSize: 10$queryDefaultsSource
        |})
        |
        |const getList = async () => {
        |  loading.value = true
        |  try {
        |    const data = await ${model.className}Api.get${model.className}Page(queryParams)
        |    rows.value = data.list
        |    total.value = data.total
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
        |const resetQuery = () => {
        |$resetState
        |  queryFormRef.value?.resetFields()
        |$resetRestore
        |  handleQuery()
        |}
        |
        |$formState
        |
        |$detailState
        |
        |$treeState
        |
        |$singleDeleteState
        |
        |$batchDeleteState
        |
        |$mountedState
        |</script>$styles
    """.trimMargin()
        .lineSequence()
        .joinToString("\n", postfix = "\n") { line -> line.trimEnd() }
}

private fun String.asTreeValueType(parameter: String, treeTable: FrontendTreeTable?): String =
    if (this == "undefined" && parameter in treeTable?.queryParameters.orEmpty()) {
        requireNotNull(treeTable).initialQueryValue()
    } else {
        this
    }

private fun FrontendTreeTable.initialQueryValue(): String =
    "undefined as TreeNode['${config.queryValueProperty.escapeTypescript()}'] | undefined"
