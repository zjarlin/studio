package site.addzero.frontend.compiler

internal fun FrontendTreeTable.renderPanel(): String {
    val nodeTypeProperty = config.nodeTypeProperty
    val nodeTypeDisplayCondition = nodeTypeDisplayCondition()
    val nodeTypeTag = when {
        nodeTypeProperty == null -> ""
        nodeTypeDictionaryCode != null ->
            "<dict-tag v-if=\"$nodeTypeDisplayCondition\" type=\"${nodeTypeDictionaryCode.escapeHtml()}\" :value=\"data.$nodeTypeProperty\" />"
                .prependIndent("          ")
        else ->
            "<el-tag v-if=\"$nodeTypeDisplayCondition\" effect=\"plain\" size=\"small\">{{ data.$nodeTypeProperty }}</el-tag>"
                .prependIndent("          ")
    }
    val createButton = if (canCreate) {
        """
        |<el-tooltip content="新增分类">
        |  <el-button circle size="small" type="primary" @click="openTreeForm('create')"><Icon icon="ep:plus" /></el-button>
        |</el-tooltip>
        """.trimMargin().prependIndent("      ")
    } else {
        ""
    }
    val nodeActions = renderNodeActions()
    val nodeSlot = if (nodeTypeProperty == null && !hasNodeActions) "{ node }" else "{ node, data }"
    val dragBinding = if (config.draggable) {
        " draggable :allow-drag=\"allowTreeDrag\" :allow-drop=\"allowTreeDrop\" @node-drop=\"handleTreeDrop\""
    } else {
        ""
    }
    return """
        |<aside class="tree-table-layout__sidebar">
        |  <ContentWrap class="tree-table-layout__tree">
        |    <header class="tree-table-layout__tree-header">
        |      <strong>${sourceModel.displayName.escapeHtml()}</strong>
        |$createButton
        |    </header>
        |    <el-input v-model="treeKeyword" clearable placeholder="请输入关键词" />
        |    <el-tree
        |      ref="treeRef"
        |      v-loading="treeLoading"
        |      :data="treeRows"
        |      :filter-node-method="filterTreeNode"
        |      :props="treeProps"
        |      :expand-on-click-node="false"
        |      highlight-current
        |      node-key="${config.nodeKeyProperty}"$dragBinding
        |      @node-click="handleTreeNodeClick"
        |    >
        |      <template #default="$nodeSlot">
        |        <span class="tree-table-layout__node">
        |          <span class="tree-table-layout__node-label">{{ node.label }}</span>
        |$nodeTypeTag
        |$nodeActions
        |        </span>
        |      </template>
        |    </el-tree>
        |  </ContentWrap>
        |</aside>
    """.trimMargin().prependIndent("  ")
}

private fun FrontendTreeTable.nodeTypeDisplayCondition(): String {
    val nodeTypeProperty = config.nodeTypeProperty ?: return "false"
    val base = "data.$nodeTypeProperty"
    val displayValues = config.nodeTypeDisplayValues.distinct().sorted()
    if (displayValues.isEmpty()) {
        return base
    }
    val values = displayValues.joinToString(", ") { value -> "'${value.escapeTypescript()}'" }
    return "$base && [$values].includes($base)"
}

internal fun FrontendTreeTable.renderState(): String {
    val nodeType = config.nodeTypeProperty?.let { "  const nodeType = node.$it\n" }.orEmpty()
    val filterAssignments = renderFilterAssignments()
    val dragHandler = if (config.draggable) renderDragHandler() else ""
    val managementState = renderManagementState()
    return """
        |type TreeNode = Awaited<ReturnType<typeof $apiName.get${sourceModel.className}Tree>>[number]
        |
        |const treeLoading = ref(false)
        |const treeKeyword = ref('')
        |const treeRows = ref<TreeNode[]>([])
        |const treeRef = ref()
        |const treeProps = { children: '$childrenProperty', label: '$keywordProperty' }
        |
        |watch(treeKeyword, (value) => treeRef.value?.filter(value))
        |
        |const filterTreeNode = (value: string, data: TreeNode) => {
        |  return !value || String(data.$keywordProperty ?? '').includes(value)
        |}
        |
        |const handleTreeNodeClick = async (node: TreeNode) => {
        |  const treeValue = node.${config.queryValueProperty}
        |$nodeType$filterAssignments
        |  queryParams.pageNo = 1
        |  await getList()
        |}
        |
        |const loadTree = async (selectFirst = false) => {
        |  treeLoading.value = true
        |  try {
        |    treeRows.value = await $apiName.get${sourceModel.className}Tree()
        |    const first = treeRows.value[0]
        |    if (selectFirst && first) {
        |      await nextTick()
        |      treeRef.value?.setCurrentKey(first.${config.nodeKeyProperty})
        |      await handleTreeNodeClick(first)
        |      return
        |    }
        |    await getList()
        |  } finally {
        |    treeLoading.value = false
        |  }
        |}
        |
        |$dragHandler
        |$managementState
    """.trimMargin().trimEnd()
}

internal fun FrontendTreeTable.renderResetState(): String = queryParameters.joinToString("\n") { parameter ->
    "  const selected${parameter.replaceFirstChar(Char::uppercaseChar)} = queryParams.$parameter"
}

internal fun FrontendTreeTable.renderResetRestore(): String = queryParameters.joinToString("\n") { parameter ->
    "  queryParams.$parameter = selected${parameter.replaceFirstChar(Char::uppercaseChar)}"
}

internal fun FrontendTreeTable.renderStyles(): String = """
    |<style scoped>
    |.tree-table-layout {
    |  display: grid;
    |  grid-template-columns: minmax(220px, 280px) minmax(0, 1fr);
    |  gap: 12px;
    |  min-height: calc(100vh - 190px);
    |}
    |
    |.tree-table-layout__sidebar,
    |.tree-table-layout__main {
    |  min-width: 0;
    |}
    |
    |.tree-table-layout__tree {
    |  height: 100%;
    |}
    |
    |.tree-table-layout__tree-header {
    |  display: flex;
    |  align-items: center;
    |  justify-content: space-between;
    |  gap: 8px;
    |  margin-bottom: 12px;
    |}
    |
    |.tree-table-layout__tree :deep(.el-tree) {
    |  margin-top: 10px;
    |}
    |
    |.tree-table-layout__node {
    |  display: flex;
    |  align-items: center;
    |  gap: 4px;
    |  width: 100%;
    |  min-width: 0;
    |}
    |
    |.tree-table-layout__node-label {
    |  flex: 1;
    |  min-width: 0;
    |  overflow: hidden;
    |  text-overflow: ellipsis;
    |  white-space: nowrap;
    |}
    |
    |.tree-table-layout__node-actions {
    |  display: inline-flex;
    |  flex: none;
    |}
    |
    |@media (max-width: 900px) {
    |  .tree-table-layout {
    |    grid-template-columns: 1fr;
    |  }
    |}
    |</style>
""".trimMargin()

private fun FrontendTreeTable.renderFilterAssignments(): String {
    val nodeTypeProperty = config.nodeTypeProperty
    if (nodeTypeProperty == null) {
        return "  queryParams.${config.queryParameter} = treeValue\n"
    }
    val mappings = config.queryParameterByNodeType.entries.sortedBy(Map.Entry<String, String>::key)
    val divertedTypes = mappings.filter { entry -> entry.value != config.queryParameter }.map(Map.Entry<String, String>::key)
    val defaultExpression = divertedTypes
        .joinToString(" && ") { type -> "nodeType !== '${type.escapeTypescript()}'" }
        .takeIf(String::isNotBlank)
        ?.let { expression -> "$expression ? treeValue : undefined" }
        ?: "treeValue"
    val assignments = mutableListOf("  queryParams.${config.queryParameter} = $defaultExpression")
    mappings
        .filter { entry -> entry.value != config.queryParameter }
        .groupBy(Map.Entry<String, String>::value, Map.Entry<String, String>::key)
        .toSortedMap()
        .forEach { (parameter, types) ->
            val condition = types.sorted().joinToString(" || ") { type -> "nodeType === '${type.escapeTypescript()}'" }
            assignments += "  queryParams.$parameter = $condition ? treeValue : undefined"
        }
    return assignments.joinToString("\n", postfix = "\n")
}

private fun FrontendTreeTable.renderDragHandler(): String {
    val nodeParameter = if (hasRestrictedNodes()) "node" else "_node"
    val dropNodeParameter = if (canSort) "dropNode" else "_dropNode"
    val dropExpression = if (canSort) {
        "dropType === 'inner' || allowTreeDrag(dropNode)"
    } else {
        "dropType === 'inner'"
    }
    val dropGuard = if (canSort) {
        ""
    } else {
        """
        |  if (dropType !== 'inner') {
        |    return
        |  }
        |""".trimMargin()
    }
    return """
    |const allowTreeDrag = ($nodeParameter: { data: TreeNode }) => {
    |${renderMovableNodeExpression("$nodeParameter.data")}
    |}
    |
    |const allowTreeDrop = (
    |  _draggingNode: { data: TreeNode },
    |  $dropNodeParameter: { data: TreeNode },
    |  dropType: 'before' | 'after' | 'inner'
    |) => $dropExpression
    |
    |const handleTreeDrop = async (
    |  draggingNode: { data: TreeNode },
    |  dropNode: { data: TreeNode },
    |  dropType: 'before' | 'after' | 'inner'
    |) => {
    |$dropGuard
    |  treeLoading.value = true
    |  try {
    |    await $apiName.move${sourceModel.className}({
    |      sourceId: draggingNode.data.${config.queryValueProperty},
    |      targetId: dropNode.data.${config.queryValueProperty},
    |      dropType
    |    })
    |    message.success(dropType === 'inner' ? '上级分类已更新' : '分类排序已更新')
    |  } finally {
    |    await loadTree()
    |  }
    |}
""".trimMargin()
}

private fun FrontendTreeTable.hasRestrictedNodes(): Boolean = config.nodeTypeProperty != null &&
    config.queryParameterByNodeType.any { (_, parameter) -> parameter != config.queryParameter }

private fun FrontendTreeTable.renderMovableNodeExpression(node: String): String {
    val nodeTypeProperty = config.nodeTypeProperty ?: return "  return true"
    val excludedTypes = config.queryParameterByNodeType
        .filterValues { parameter -> parameter != config.queryParameter }
        .keys
        .sorted()
    if (excludedTypes.isEmpty()) {
        return "  return true"
    }
    val expression = excludedTypes.joinToString(" && ") { type ->
        "$node.$nodeTypeProperty !== '${type.escapeTypescript()}'"
    }
    return "  return $expression"
}
