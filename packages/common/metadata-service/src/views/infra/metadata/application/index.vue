<template>
  <ContentWrap
    v-meta:id="'infra-metadata-application'"
    v-meta="{ page: true, name: '应用元数据', path: '/infra/metadata/application', parent: '/infra', group: '基础设施', componentName: 'InfraMetadataApplication' }">
    <el-form class="-mb-15px" :inline="true">
      <el-form-item label="关键词">
        <el-input
          v-model="keyword"
          class="!w-240px"
          clearable
          placeholder="应用编码或名称"
        />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" plain @click="openWorkspace('create')">
          <Icon class="mr-5px" icon="ep:plus" />新增应用
        </el-button>
        <el-button :disabled="checkedIds.length === 0" plain type="danger" @click="handleDeleteBatch">
          <Icon class="mr-5px" icon="ep:delete" />批量删除
        </el-button>
      </el-form-item>
    </el-form>
  </ContentWrap>

  <ContentWrap>
    <el-table v-loading="loading" :data="filteredRows" @selection-change="handleSelectionChange">
      <el-table-column type="selection" width="55" />
      <el-table-column label="应用编码" align="center" min-width="150" prop="applicationCode" />
      <el-table-column label="名称" align="center" min-width="150" prop="name" />
      <el-table-column label="身份模式" align="center" prop="identityMode" width="170" />
      <el-table-column label="基础设施" align="center" min-width="200">
        <template #default="scope">
          {{ (scope.row.infrastructure ?? []).map((item) => item.providerId).join(', ') || '-' }}
        </template>
      </el-table-column>
      <el-table-column label="配置项" align="center" width="90">
        <template #default="scope">{{ scope.row.configuration?.length ?? 0 }}</template>
      </el-table-column>
      <el-table-column label="前端源码" align="center" min-width="180" prop="frontendSourceDirectory" />
      <el-table-column fixed="right" label="操作" align="center" width="150">
        <template #default="scope">
          <el-button link type="primary" @click="openWorkspace('update', scope.row.id)">
            配置
          </el-button>
          <el-button link type="danger" @click="handleDelete(scope.row.id)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
  </ContentWrap>

  <ApplicationWorkspace ref="workspaceRef" :catalog="catalog" @success="getList" />
</template>
<script lang="ts" setup>
import { computed, onMounted, ref } from 'vue'
import {
  ApplicationApi,
  type StudioApplicationCatalogItem,
  type StudioApplicationView
} from '../../../../api/studioMetadata'
import ApplicationWorkspace from './MetadataApplicationWorkspace.vue'

defineOptions({ name: 'InfraMetadataApplication' })

const message = useMessage()

const loading = ref(false)
const keyword = ref('')
const rows = ref<StudioApplicationView[]>([])
const catalog = ref<StudioApplicationCatalogItem[]>([])

const filteredRows = computed(() => {
  const text = keyword.value.trim().toLowerCase()
  if (!text) {
    return rows.value
  }
  return rows.value.filter((row) =>
    `${row.applicationCode} ${row.name}`.toLowerCase().includes(text)
  )
})

const getList = async () => {
  loading.value = true
  try {
    rows.value = await ApplicationApi.list()
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    loading.value = false
  }
}

const loadCatalog = async () => {
  try {
    catalog.value = await ApplicationApi.catalog()
  } catch (error) {
    message.error((error as Error).message)
  }
}

const workspaceRef = ref()
const openWorkspace = (type: 'create' | 'update', id?: number) => {
  workspaceRef.value.open(type, id)
}

const checkedIds = ref<number[]>([])
const handleSelectionChange = (selection: StudioApplicationView[]) => {
  checkedIds.value = selection.map((row) => row.id)
}

const handleDelete = async (id: number) => {
  try {
    await message.delConfirm('确认删除该应用及其配置？')
    await ApplicationApi.remove([id])
    message.success('删除成功')
    await getList()
  } catch {}
}

const handleDeleteBatch = async () => {
  try {
    await message.delConfirm(`确认删除所选 ${checkedIds.value.length} 个应用？`)
    await ApplicationApi.remove(checkedIds.value)
    message.success('删除成功')
    await getList()
  } catch {}
}

onMounted(async () => {
  await Promise.all([getList(), loadCatalog()])
})
</script>
