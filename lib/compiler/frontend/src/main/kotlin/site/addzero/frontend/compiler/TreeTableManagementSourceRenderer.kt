package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeModelMeta

internal fun FrontendTreeTable.renderFormImport(targetModel: LowcodeModelMeta): String {
    if (!hasForm) return ""
    val path = if (sourceModel.className == targetModel.className) {
        "./${sourceModel.className}Form.vue"
    } else {
        "../${sourceModel.className}/${sourceModel.className}Form.vue"
    }
    return "import ${sourceModel.className}TreeForm from '$path'\n"
}

internal fun FrontendTreeTable.renderFormComponent(): String = if (hasForm) {
    "<${sourceModel.className}TreeForm ref=\"treeFormRef\" @success=\"handleTreeChanged\" />"
} else {
    ""
}

internal fun FrontendTreeTable.renderNodeActions(): String {
    if (!hasNodeActions) return ""
    val actions = buildList {
        if (canCreate) {
            add(renderNodeMenuItem("新增子级", "create"))
        }
        if (canUpdate) {
            add(renderNodeMenuItem("编辑与调整上级", "update"))
        }
        if (canSort) {
            add(renderNodeMenuItem("上移", "up"))
            add(renderNodeMenuItem("下移", "down"))
        }
        if (canDelete) {
            add(renderNodeMenuItem("删除", "delete"))
        }
    }
    return """
        |          <span class="tree-table-layout__node-actions">
        |            <el-tooltip content="更多操作">
        |              <el-dropdown trigger="click" @command="(command: string) => handleTreeAction(command, data)">
        |                <el-button circle link size="small" type="primary" @click.stop><Icon icon="ep:more-filled" /></el-button>
        |                <template #dropdown>
        |                  <el-dropdown-menu>
        |${actions.joinToString("\n")}
        |                  </el-dropdown-menu>
        |                </template>
        |              </el-dropdown>
        |            </el-tooltip>
        |          </span>
    """.trimMargin()
}

internal fun FrontendTreeTable.renderManagementState(): String {
    if (!hasNodeActions) return ""
    val formState = if (hasForm) {
        """
        |const treeFormRef = ref()
        |const openTreeForm = (type: 'create' | 'update', id?: EntityId, parentId?: EntityId) => {
        |  treeFormRef.value?.open(type, id, undefined, parentId)
        |}
        |
        |const handleTreeChanged = () => loadTree(true)
        """.trimMargin()
    } else {
        ""
    }
    val deleteState = if (canDelete) {
        """
        |const deleteTreeNode = async (id: EntityId) => {
        |  await message.delConfirm()
        |  await $apiName.delete${sourceModel.className}(id)
        |  message.success(t('common.delSuccess'))
        |  await loadTree(true)
        |}
        """.trimMargin()
    } else {
        ""
    }
    val sortState = if (canSort) renderSortState() else ""
    return listOf(formState, deleteState, sortState, renderActionState())
        .filter(String::isNotBlank)
        .joinToString("\n\n")
}

private fun renderNodeMenuItem(label: String, command: String): String =
    "<el-dropdown-item command=\"$command\">$label</el-dropdown-item>".prependIndent("                    ")

private fun FrontendTreeTable.renderActionState(): String {
    val branches = buildList {
        if (canCreate) add("  if (command === 'create') {\n    openTreeForm('create', undefined, data.${config.queryValueProperty})\n    return\n  }")
        if (canUpdate) add("  if (command === 'update') {\n    openTreeForm('update', data.${config.queryValueProperty})\n    return\n  }")
        if (canSort) add("  if (command === 'up') {\n    await moveTreeNode(data.${config.queryValueProperty}, -1)\n    return\n  }\n  if (command === 'down') {\n    await moveTreeNode(data.${config.queryValueProperty}, 1)\n    return\n  }")
        if (canDelete) add("  if (command === 'delete') {\n    await deleteTreeNode(data.${config.queryValueProperty})\n  }")
    }
    return """
        |const handleTreeAction = async (command: string, data: TreeNode) => {
        |${branches.joinToString("\n")}
        |}
    """.trimMargin()
}

private fun FrontendTreeTable.renderSortState(): String = """
    |const findTreeSiblings = (nodes: TreeNode[], id: EntityId): { siblings: TreeNode[]; index: number } | undefined => {
    |  const index = nodes.findIndex((node) => String(node.${config.queryValueProperty}) === String(id))
    |  if (index >= 0) {
    |    return { siblings: nodes, index }
    |  }
    |  for (const node of nodes) {
    |    const result = findTreeSiblings(node.$childrenProperty ?? [], id)
    |    if (result) {
    |      return result
    |    }
    |  }
    |  return undefined
    |}
    |
    |const moveTreeNode = async (id: EntityId, offset: -1 | 1) => {
    |  const location = findTreeSiblings(treeRows.value, id)
    |  const target = location?.siblings[location.index + offset]
    |  if (!target) {
    |    return
    |  }
    |  await $apiName.move${sourceModel.className}({
    |    sourceId: id,
    |    targetId: target.${config.queryValueProperty},
    |    dropType: offset < 0 ? 'before' : 'after'
    |  })
    |  message.success('分类排序已更新')
    |  await loadTree()
    |}
""".trimMargin()
