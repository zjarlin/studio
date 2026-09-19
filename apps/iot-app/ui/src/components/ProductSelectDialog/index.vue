<template>
  <Dialog v-model="dialogVisible" title="选择所属产品" width="80%" top="30px" :fullscreen="false">
    <el-row :gutter="12">
      <el-col :span="6" style="min-width: 260px">
        <div class="selector-panel">
          <div class="selector-header">
            <strong>产品分类</strong>
          </div>
          <el-input v-model="filterText" placeholder="请输入" />
          <el-tree
            ref="treeRef"
            class="selector-tree"
            :data="treeList"
            :props="defaultProps"
            node-key="id"
            highlight-current
            :expand-on-click-node="false"
            :default-expanded-keys="treeExpandedKeys"
            :current-node-key="treeCurrentNodeKey"
            :filter-node-method="filterNode"
            @node-click="handleNodeClick"
          >
            <template #default="{ node }">
              <el-icon class="mr-8px" style="color: burlywood">
                <FolderOpened />
              </el-icon>
              <el-tooltip :content="node.label" placement="top-start" :show-after="300">
                <span :title="node.label">{{ node.label }}</span>
              </el-tooltip>
            </template>
          </el-tree>
        </div>
      </el-col>
      <el-col :span="18">
        <div class="selector-panel">
          <el-form ref="queryFormRef" :model="queryParams" :inline="true" class="-mb-15px">
            <el-form-item label="厂家" prop="manufacturer">
              <el-input v-model="queryParams.manufacturer" clearable placeholder="请输入" class="!w-180px" />
            </el-form-item>
            <el-form-item label="产品名称" prop="name">
              <el-input v-model="queryParams.name" clearable placeholder="请输入" class="!w-180px" />
            </el-form-item>
            <el-form-item label="产品型号" prop="model">
              <el-input v-model="queryParams.model" clearable placeholder="请输入" class="!w-180px" />
            </el-form-item>
            <el-form-item>
              <el-button type="primary" @click="handleQuery">
                <Icon class="mr-5px" icon="ep:search" />
                查询
              </el-button>
              <el-button type="warning" color="#FE993A" style="color: #fff" @click="resetQuery">
                <Icon class="mr-5px" icon="ep:refresh" />
                重置
              </el-button>
            </el-form-item>
          </el-form>
          <el-table
            v-loading="loading"
            :data="list"
            row-key="id"
            highlight-current-row
            @current-change="handleCurrentChange"
            @row-dblclick="handleSelect"
          >
            <el-table-column prop="name" label="产品名称" min-width="160" show-overflow-tooltip />
            <el-table-column prop="categories" label="产品类型" min-width="180" show-overflow-tooltip />
            <el-table-column prop="manufacturer" label="厂家" min-width="120" show-overflow-tooltip />
            <el-table-column prop="model" label="产品型号" min-width="120" show-overflow-tooltip />
            <el-table-column label="操作" width="90" fixed="right">
              <template #default="scope">
                <el-button link type="primary" @click="handleSelect(scope.row)">选择</el-button>
              </template>
            </el-table-column>
          </el-table>
          <Pagination
            v-model:page="queryParams.pageNo"
            v-model:limit="queryParams.pageSize"
            :total="total"
            @pagination="getList"
          />
        </div>
      </el-col>
    </el-row>
    <template #footer>
      <el-button type="primary" :disabled="!selectedRow" @click="confirmSelect">确 定</el-button>
      <el-button @click="dialogVisible = false">取 消</el-button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import type { TreeInstance } from 'element-plus'
import { FolderOpened } from '@element-plus/icons-vue'
import { handleTree } from '@/utils/tree'
import * as productApi from '@/api/equipment/product'
import * as productClassApi from '@/api/equipment/productClass'

interface ProductRow {
  id: number | string
  name: string
  categoryId?: number | string
  categories?: string
  manufacturer?: string
  model?: string
}

const emit = defineEmits<{
  selected: [product: ProductRow]
}>()

const message = useMessage()

const dialogVisible = ref(false)
const loading = ref(false)
const total = ref(0)
const list = ref<ProductRow[]>([])
const selectedRow = ref<ProductRow | null>(null)
const selectedProductId = ref<number | string | null>(null)
const treeList = ref<any[]>([])
const treeRef = ref<TreeInstance>()
const treeData = ref<any>(null)
const filterText = ref('')
const queryFormRef = ref()

const defaultProps = {
  children: 'children',
  label: 'name'
}

const queryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  categoryId: '',
  name: '',
  model: '',
  manufacturer: ''
})

watch(filterText, (val) => {
  treeRef.value?.filter(val)
})

const filterNode = (value: string, data: any) => {
  if (!value) return true
  return String(data.name || '').includes(value)
}

const treeExpandedKeys = computed(() => {
  const firstId = treeList.value[0]?.id
  return firstId != null ? [firstId] : []
})

const treeCurrentNodeKey = computed(() => {
  return queryParams.categoryId || treeList.value[0]?.id || undefined
})

const loadProductTreeData = async () => {
  try {
    const tree = await productClassApi.getProductClassTree()
    if (Array.isArray(tree) && tree.length > 0) {
      return tree
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : '产品分类树接口异常'
    message.warning(`${errorMessage}，已回退到列表模式`)
  }
  const list = await productClassApi.getSimpleMenusList()
  return handleTree(list)
}

const getList = async () => {
  loading.value = true
  try {
    const data = await productApi.getProductPage(queryParams)
    list.value = data.list || []
    total.value = data.total || 0
    if (selectedProductId.value != null) {
      const current = list.value.find((item) => String(item.id) === String(selectedProductId.value))
      if (current) {
        selectedRow.value = current
      }
    }
  } finally {
    loading.value = false
  }
}

const handleNodeClick = async (data: any) => {
  treeData.value = data
  queryParams.categoryId = data?.id ?? ''
  queryParams.pageNo = 1
  await getList()
}

const handleQuery = () => {
  queryParams.pageNo = 1
  getList()
}

const resetQuery = () => {
  const categoryId = queryParams.categoryId
  queryFormRef.value?.resetFields()
  queryParams.categoryId = categoryId
  handleQuery()
}

const handleCurrentChange = (row?: ProductRow | null) => {
  selectedRow.value = row || null
}

const handleSelect = (row: ProductRow) => {
  selectedRow.value = row
  confirmSelect()
}

const confirmSelect = () => {
  if (!selectedRow.value) {
    message.warning('请选择产品')
    return
  }
  selectedProductId.value = selectedRow.value.id
  emit('selected', selectedRow.value)
  dialogVisible.value = false
}

const selectDefaultTreeNode = async () => {
  if (treeList.value.length > 0) {
    await handleNodeClick(treeList.value[0])
    await nextTick()
    treeRef.value?.setCurrentKey(treeList.value[0]?.id)
    return
  }
  await getList()
}

const open = async (productId?: number | string | null) => {
  dialogVisible.value = true
  filterText.value = ''
  selectedProductId.value = productId ?? null
  selectedRow.value = null
  treeData.value = null
  queryParams.pageNo = 1
  queryParams.pageSize = 10
  queryParams.categoryId = ''
  queryParams.name = ''
  queryParams.model = ''
  queryParams.manufacturer = ''

  treeList.value = await loadProductTreeData()
  if (productId) {
    try {
      const product = await productApi.getProduct(Number(productId))
      if (product) {
        selectedRow.value = product
        queryParams.categoryId = product.categoryId || ''
        await getList()
        await nextTick()
        if (queryParams.categoryId) {
          treeRef.value?.setCurrentKey(queryParams.categoryId)
        }
        return
      }
    } catch {
      // ignore and fallback to default tree node
    }
  }
  await selectDefaultTreeNode()
}

defineExpose({ open })
</script>

<style scoped>
.selector-panel {
  min-height: 560px;
}

.selector-header {
  display: flex;
  align-items: center;
  margin-bottom: 10px;
}

.selector-tree {
  margin-top: 10px;
  max-height: 510px;
  overflow: auto;
}
</style>
