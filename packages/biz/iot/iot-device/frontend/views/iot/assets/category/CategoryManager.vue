<!--
  产品分类 / 设备分类共用的维护面板（抽屉内容）。

  两种分类在业务上是同一件事——「按名字分组的一棵树」，接口形状也一一对应，
  所以只有这一份组件；`kind` 决定走哪套接口、标题怎么写、要不要排序值。
  之前产品分类与设备分类各有一份页面 + 表单 + 详情，改一处必然漏另一处，
  这里合并后不再有第二套实现。

  行级动作与产品树保持一致：编辑、删除是图标按钮且常驻可见，不折叠进「更多」。
-->
<template>
  <ContentWrap>
    <div class="category-toolbar">
      <el-input v-model="keyword" clearable :placeholder="`搜索${source?.label ?? '分类'}`" />
      <div class="category-toolbar__actions">
        <el-tooltip content="批量删除所选分类" placement="top">
          <el-button
            :icon="Delete"
            :disabled="checkedIds.length === 0"
            :aria-label="`批量删除所选${source?.label ?? '分类'}`"
            @click="removeChecked"
          />
        </el-tooltip>
        <el-button type="primary" :icon="Plus" @click="openForm('create')"
          >新增{{ source?.label ?? '分类' }}</el-button
        >
      </div>
    </div>
  </ContentWrap>

  <ContentWrap>
    <el-tree
      ref="treeRef"
      v-loading="loading"
      :data="rows"
      :filter-node-method="filterCategoryNode"
      :props="treeProps"
      show-checkbox
      draggable
      :allow-drop="allowDrop"
      default-expand-all
      node-key="id"
      empty-text="还没有分类"
      @check="onCheck"
      @node-drop="onDrop"
    >
      <template #default="{ data }">
        <div class="category-node">
          <span class="category-node__name" :title="data.name">{{ data.name }}</span>
          <!-- 排序值只有产品分类有；设备分类的元数据里 sortProperty 为空，不显示空列。 -->
          <span v-if="source?.hasSort" class="category-node__sort">{{ data.sort ?? '-' }}</span>
          <span class="category-node__actions" @click.stop>
            <el-tooltip :content="`编辑 ${data.name}`" placement="top">
              <el-button
                :icon="Edit"
                text
                :aria-label="`编辑${source?.label ?? '分类'} ${data.name}`"
                @click.stop="openForm('update', data.id)"
              />
            </el-tooltip>
            <el-tooltip :content="`删除 ${data.name}`" placement="top">
              <el-button
                :icon="Delete"
                text
                type="danger"
                :aria-label="`删除${source?.label ?? '分类'} ${data.name}`"
                @click.stop="removeOne(data.id)"
              />
            </el-tooltip>
          </span>
        </div>
      </template>
    </el-tree>
  </ContentWrap>

  <CategoryForm ref="formRef" :kind="kind" @success="loadTree" />
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { useMessage } from '@zjarlin/ui-ports/host'
import { useI18n } from '@zjarlin/i18n/host'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { Delete, Edit, Plus } from '@element-plus/icons-vue'
import { categorySource, filterCategoryNode } from './category-source'
import type { CategoryKind, CategoryNode, EntityId } from './category-source'
import CategoryForm from './CategoryForm.vue'
import { IOT_DEVICE_SERVICE_TOKEN } from '../../../../../shared/index.ts'

defineOptions({ name: 'CategoryManager' })

const props = defineProps<{ kind: CategoryKind }>()

const message = useMessage()
const { t } = useI18n()
const service = useService(IOT_DEVICE_SERVICE_TOKEN, { optional: true })
const source = computed(() => service ? categorySource(service, props.kind) : undefined)

const loading = ref(false)
const keyword = ref('')
const rows = ref<CategoryNode[]>([])
const treeRef = ref()
const checkedIds = ref<EntityId[]>([])
const treeProps = { children: 'children', label: 'name' }

watch(keyword, (value) => treeRef.value?.filter(value))

async function loadTree() {
  if (!source.value) return
  loading.value = true
  try {
    rows.value = await source.value.tree()
    checkedIds.value = []
  } finally {
    loading.value = false
  }
}

const formRef = ref()
const openForm = (type: 'create' | 'update', id?: EntityId) => {
  formRef.value?.open(type, id)
}

const onCheck = (_data: CategoryNode, checked: { checkedKeys: Array<string | number> }) => {
  checkedIds.value = checked.checkedKeys
}

/** 取消确认不是失败：吞掉 MessageBox 的 reject，避免点「取消」抛未处理异常。 */
async function confirmRemove(tip: string) {
  return message.delConfirm(tip).then(
    () => true,
    () => false
  )
}

async function removeOne(id: EntityId) {
  if (!source.value) return
  if (!(await confirmRemove(`删除该${source.value.label}？`))) return
  await source.value.remove(id)
  message.success(t('common.delSuccess'))
  await loadTree()
}

async function removeChecked() {
  if (!source.value) return
  if (!checkedIds.value.length) return
  if (!(await confirmRemove(`删除选中的 ${checkedIds.value.length} 个${source.value.label}？`)))
    return
  await source.value.removeMany(checkedIds.value)
  message.success(t('common.delSuccess'))
  await loadTree()
}

// 分类树只有层级关系：拖到节点之间（before/after）没有语义，只允许拖进内部。
const allowDrop = (_draggingNode: unknown, _dropNode: unknown, dropType: string) =>
  dropType === 'inner'

async function onDrop(
  draggingNode: { data: CategoryNode },
  dropNode: { data: CategoryNode },
  dropType: 'before' | 'after' | 'inner'
) {
  if (!source.value) return
  if (dropType !== 'inner') return
  loading.value = true
  try {
    await source.value.move({
      sourceId: draggingNode.data.id,
      targetId: dropNode.data.id,
      dropType
    })
    message.success(`上级${source.value.label}已更新`)
  } finally {
    await loadTree()
  }
}

// 抽屉每次按 kind 打开都会重新挂载，这里直接按当前种类加载一次即可。
onMounted(loadTree)
</script>

<style scoped>
.category-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.category-toolbar :deep(.el-input) {
  max-width: 280px;
}
.category-toolbar__actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.category-node {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-width: 0;
}
.category-node__name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.category-node__sort {
  flex: 0 0 auto;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
/* 行级图标按钮常驻可见，用次级颜色压住存在感；悬停该行时提亮到主色。 */
.category-node__actions {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  opacity: 0.6;
  transition: opacity 0.15s ease;
}
.el-tree-node__content:hover .category-node__actions,
.category-node__actions:focus-within {
  opacity: 1;
}
</style>
