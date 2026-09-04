package site.addzero.frontend.compiler

import site.addzero.platform.lowcode.generator.LowcodeFieldMeta
import site.addzero.platform.lowcode.generator.LowcodeModelMeta
import site.addzero.platform.lowcode.generator.LsiLowcodeTree

internal fun renderTreePage(
    model: LowcodeModelMeta,
    fields: List<LowcodeFieldMeta>,
    routePath: String,
    operations: Set<String>,
    hasForm: Boolean,
    tree: LsiLowcodeTree,
): String {
    val dictionaryImport = if (fields.any { field -> field.dictCode != null }) {
        "import { DICT_TYPE } from '@/utils/dict'\n"
    } else {
        ""
    }
    val nodeFields = fields.filter { field -> field.listVisible && field.fieldCode != tree.keywordProperty }
    val nodeDetails = nodeFields.joinToString("\n") { field -> field.renderTreeNodeDetail() }
    val formImport = if (hasForm) "import ${model.className}Form from './${model.className}Form.vue'\n" else ""
    val createButton = if ("CREATE" in operations) {
        "<el-button type=\"primary\" @click=\"openForm('create')\"><Icon class=\"mr-5px\" icon=\"ep:plus\" />新增分类</el-button>"
    } else {
        ""
    }
    val batchDeleteButton = if ("DELETE_LIST" in operations) {
        "<el-button :disabled=\"checkedIds.length === 0\" type=\"danger\" @click=\"handleDeleteBatch\"><Icon class=\"mr-5px\" icon=\"ep:delete\" />批量删除</el-button>"
    } else {
        ""
    }
    val nodeActions = buildList {
        if ("UPDATE" in operations && "GET" in operations) {
            add("<el-button link type=\"primary\" @click.stop=\"openForm('update', data.id)\">编辑</el-button>")
        }
        if ("DELETE" in operations) {
            add("<el-button link type=\"danger\" @click.stop=\"handleDelete(data.id)\">删除</el-button>")
        }
    }.joinToString("\n") { action -> action.prependIndent("          ") }
    val formComponent = if (hasForm) {
        "<${model.className}Form ref=\"formRef\" @success=\"loadTree\" />"
    } else {
        ""
    }
    val hasDelete = "DELETE" in operations
    val hasDeleteList = "DELETE_LIST" in operations
    val hasDrag = "TREE" in operations
    val batchSelection = if (hasDeleteList) "show-checkbox @check=\"handleNodeCheck\"" else ""
    val drag = if (hasDrag) "draggable :allow-drop=\"allowTreeDrop\" @node-drop=\"handleTreeDrop\"" else ""
    val messageState = if (hasDelete || hasDeleteList || hasDrag) {
        "const message = useMessage()"
    } else {
        ""
    }
    val i18nState = if (hasDelete || hasDeleteList) {
        "const { t } = useI18n()"
    } else {
        ""
    }
    val checkedState = if (hasDeleteList) {
        "const checkedIds = ref<EntityId[]>([])"
    } else {
        ""
    }
    val formState = if (hasForm) {
        """
        |const formRef = ref()
        |const openForm = (type: 'create' | 'update', id?: EntityId) => {
        |  formRef.value?.open(type, id)
        |}
        |""".trimMargin()
    } else {
        ""
    }
    val checkHandler = if (hasDeleteList) {
        """
        |const handleNodeCheck = (_data: TreeNode, checked: { checkedKeys: Array<string | number> }) => {
        |  checkedIds.value = checked.checkedKeys
        |}
        |""".trimMargin()
    } else {
        ""
    }
    val deleteHandler = if (hasDelete) {
        """
        |const handleDelete = async (id?: EntityId) => {
        |  if (id === undefined) {
        |    return
        |  }
        |  await message.delConfirm()
        |  await ${model.className}Api.delete${model.className}(id)
        |  message.success(t('common.delSuccess'))
        |  await loadTree()
        |}
        |""".trimMargin()
    } else {
        ""
    }
    val batchDeleteHandler = if (hasDeleteList) {
        """
        |const handleDeleteBatch = async () => {
        |  if (!checkedIds.value.length) {
        |    return
        |  }
        |  await message.delConfirm()
        |  await ${model.className}Api.delete${model.className}List(checkedIds.value)
        |  message.success(t('common.delSuccess'))
        |  await loadTree()
        |}
        |""".trimMargin()
    } else {
        ""
    }
    val dragHandler = if (hasDrag) {
        """
        |const allowTreeDrop = (_draggingNode: unknown, _dropNode: unknown, dropType: string) => dropType === 'inner'
        |
        |const handleTreeDrop = async (
        |  draggingNode: { data: TreeNode },
        |  dropNode: { data: TreeNode },
        |  dropType: 'before' | 'after' | 'inner'
        |) => {
        |  if (dropType !== 'inner') {
        |    return
        |  }
        |  treeLoading.value = true
        |  try {
        |    await ${model.className}Api.move${model.className}({
        |      sourceId: draggingNode.data.id,
        |      targetId: dropNode.data.id,
        |      dropType,
        |    })
        |    message.success('上级分类已更新')
        |  } finally {
        |    await loadTree()
        |  }
        |}
        |""".trimMargin()
    } else {
        ""
    }
    val imports = "${dictionaryImport}import * as ${model.className}Api from '@/api${routePath.escapeTypescript()}'\n$formImport".trimEnd()
    return """
        |<!-- generated by studio，请勿手工修改。 -->
        |<template>
        |  <ContentWrap>
        |    <div class="tree-crud__toolbar">
        |      <el-input v-model="treeKeyword" clearable placeholder="搜索${model.name.escapeHtml()}" />
        |      <div>
        |        $createButton
        |        $batchDeleteButton
        |      </div>
        |    </div>
        |  </ContentWrap>
        |
        |  <ContentWrap>
        |    <el-tree
        |      ref="treeRef"
        |      v-loading="treeLoading"
        |      :data="treeRows"
        |      :filter-node-method="filterTreeNode"
        |      :props="treeProps"
        |      $batchSelection
        |      $drag
        |      default-expand-all
        |      node-key="id"
        |    >
        |      <template #default="{ data }">
        |        <div class="tree-crud__node">
        |          <span class="tree-crud__name">{{ data.${tree.keywordProperty} }}</span>
        |$nodeDetails
        |          <span class="tree-crud__actions">
        |$nodeActions
        |          </span>
        |        </div>
        |      </template>
        |    </el-tree>
        |  </ContentWrap>
        |
        |  $formComponent
        |</template>
        |
        |<script setup lang="ts">
        |$imports
        |
        |type TreeNode = Awaited<ReturnType<typeof ${model.className}Api.get${model.className}Tree>>[number]
        |type EntityId = string | number
        |
        |defineOptions({ name: '${model.className}' })
        |
        |$messageState
        |$i18nState
        |const treeLoading = ref(false)
        |const treeKeyword = ref('')
        |const treeRows = ref<TreeNode[]>([])
        |const treeRef = ref()
        |const treeProps = { children: '${tree.childrenProperty}', label: '${tree.keywordProperty}' }
        |$checkedState
        |
        |watch(treeKeyword, (value) => treeRef.value?.filter(value))
        |
        |const filterTreeNode = (value: string, data: TreeNode) => {
        |  return !value || String(data.${tree.keywordProperty} ?? '').includes(value)
        |}
        |
        |const loadTree = async () => {
        |  treeLoading.value = true
        |  try {
        |    treeRows.value = await ${model.className}Api.get${model.className}Tree()
        |    ${if (hasDeleteList) "checkedIds.value = []" else ""}
        |  } finally {
        |    treeLoading.value = false
        |  }
        |}
        |
        |$formState
        |
        |$checkHandler
        |
        |$deleteHandler
        |
        |$batchDeleteHandler
        |
        |$dragHandler
        |
        |onMounted(loadTree)
        |</script>
        |
        |<style scoped>
        |.tree-crud__toolbar,
        |.tree-crud__node {
        |  display: flex;
        |  align-items: center;
        |  gap: 12px;
        |}
        |
        |.tree-crud__toolbar {
        |  justify-content: space-between;
        |}
        |
        |.tree-crud__toolbar :deep(.el-input) {
        |  max-width: 280px;
        |}
        |
        |.tree-crud__node {
        |  width: 100%;
        |  min-width: 0;
        |}
        |
        |.tree-crud__name {
        |  flex: 1;
        |  overflow: hidden;
        |  text-overflow: ellipsis;
        |  white-space: nowrap;
        |}
        |
        |.tree-crud__actions {
        |  flex: none;
        |}
        |</style>
    """.trimMargin() + "\n"
}

private fun LowcodeFieldMeta.renderTreeNodeDetail(): String = when {
    dictCode != null -> "<dict-tag :type=\"DICT_TYPE.${dictionaryConstant()}\" :value=\"data.$fieldCode\" />"
    else -> "<span class=\"tree-crud__detail\">{{ data.$fieldCode ?? '-' }}</span>"
}.prependIndent("          ")
