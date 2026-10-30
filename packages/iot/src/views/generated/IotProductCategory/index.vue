<!-- 已固化为源码：由 Studio 生成后转为人工维护，生成器默认不再覆盖。 -->
<template>
  <ContentWrap>
    <div class="tree-crud__toolbar">
      <el-input v-model="treeKeyword" clearable placeholder="搜索产品分类" />
      <div>
        <el-button type="primary" @click="openForm('create')"><Icon class="mr-5px" icon="ep:plus" />新增分类</el-button>
        <el-button :disabled="checkedIds.length === 0" type="danger" @click="handleDeleteBatch"><Icon class="mr-5px" icon="ep:delete" />批量删除</el-button>
      </div>
    </div>
  </ContentWrap>

  <ContentWrap>
    <el-tree
      ref="treeRef"
      v-loading="treeLoading"
      :data="treeRows"
      :filter-node-method="filterTreeNode"
      :props="treeProps"
      show-checkbox @check="handleNodeCheck"
      draggable :allow-drop="allowTreeDrop" @node-drop="handleTreeDrop"
      default-expand-all
      node-key="id"
    >
      <template #default="{ data }">
        <div class="tree-crud__node">
          <span class="tree-crud__name">{{ data.name }}</span>
          <span class="tree-crud__detail">{{ data.sort ?? '-' }}</span>
          <span class="tree-crud__actions">
          <el-button link type="primary" @click.stop="openForm('update', data.id)">编辑</el-button>
          <el-button link type="danger" @click.stop="handleDelete(data.id)">删除</el-button>
          </span>
        </div>
      </template>
    </el-tree>
  </ContentWrap>

  <IotProductCategoryForm ref="formRef" @success="loadTree" />
</template>

<script setup lang="ts">
import * as IotProductCategoryApi from './IotProductCategoryApi'
import IotProductCategoryForm from './IotProductCategoryForm.vue'

type TreeNode = Awaited<ReturnType<typeof IotProductCategoryApi.getIotProductCategoryTree>>[number]
type EntityId = string | number

defineOptions({ name: 'IotProductCategory' })

const message = useMessage()
const { t } = useI18n()
const treeLoading = ref(false)
const treeKeyword = ref('')
const treeRows = ref<TreeNode[]>([])
const treeRef = ref()
const treeProps = { children: 'children', label: 'name' }
const checkedIds = ref<EntityId[]>([])

watch(treeKeyword, (value) => treeRef.value?.filter(value))

const filterTreeNode = (value: string, data: TreeNode) => {
  return !value || String(data.name ?? '').includes(value)
}

const loadTree = async () => {
  treeLoading.value = true
  try {
    treeRows.value = await IotProductCategoryApi.getIotProductCategoryTree()
    checkedIds.value = []
  } finally {
    treeLoading.value = false
  }
}

const formRef = ref()
const openForm = (type: 'create' | 'update', id?: EntityId) => {
  formRef.value?.open(type, id)
}


const handleNodeCheck = (_data: TreeNode, checked: { checkedKeys: Array<string | number> }) => {
  checkedIds.value = checked.checkedKeys
}


const handleDelete = async (id?: EntityId) => {
  if (id === undefined) {
    return
  }
  await message.delConfirm()
  await IotProductCategoryApi.deleteIotProductCategory(id)
  message.success(t('common.delSuccess'))
  await loadTree()
}


const handleDeleteBatch = async () => {
  if (!checkedIds.value.length) {
    return
  }
  await message.delConfirm()
  await IotProductCategoryApi.deleteIotProductCategoryList(checkedIds.value)
  message.success(t('common.delSuccess'))
  await loadTree()
}


const allowTreeDrop = (_draggingNode: unknown, _dropNode: unknown, dropType: string) => dropType === 'inner'

const handleTreeDrop = async (
  draggingNode: { data: TreeNode },
  dropNode: { data: TreeNode },
  dropType: 'before' | 'after' | 'inner'
) => {
  if (dropType !== 'inner') {
    return
  }
  treeLoading.value = true
  try {
    await IotProductCategoryApi.moveIotProductCategory({
      sourceId: draggingNode.data.id,
      targetId: dropNode.data.id,
      dropType,
    })
    message.success('上级分类已更新')
  } finally {
    await loadTree()
  }
}


onMounted(loadTree)
</script>

<style scoped>
.tree-crud__toolbar,
.tree-crud__node {
  display: flex;
  align-items: center;
  gap: 12px;
}

.tree-crud__toolbar {
  justify-content: space-between;
}

.tree-crud__toolbar :deep(.el-input) {
  max-width: 280px;
}

.tree-crud__node {
  width: 100%;
  min-width: 0;
}

.tree-crud__name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tree-crud__actions {
  flex: none;
}
</style>
