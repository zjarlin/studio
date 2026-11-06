<template>
  <ContentWrap
    v-meta:id="'infra-metadata-library'"
    v-meta="{ page: true, name: '库管理', path: '/infra/metadata/library', parent: '/infra', group: '基础设施', componentName: 'InfraMetadataLibrary' }">
    <el-form class="-mb-15px" :inline="true">
      <el-form-item label="关键词">
        <el-input
          v-model="keyword"
          class="!w-240px"
          clearable
          placeholder="库名称、编码或说明"
        />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" plain @click="openForm('create')">
          <Icon class="mr-5px" icon="ep:plus" />新增库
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
      <el-table-column label="库编码" align="center" min-width="150" prop="code" />
      <el-table-column label="名称" align="center" min-width="150" prop="displayName" />
      <el-table-column label="类型" align="center" width="130">
        <template #default="scope">{{ scope.row.spec?.kind }}</template>
      </el-table-column>
      <el-table-column label="贡献者" align="center" min-width="150">
        <template #default="scope">{{ scope.row.spec?.contributorId }}</template>
      </el-table-column>
      <el-table-column label="包前缀" align="center" min-width="170">
        <template #default="scope">{{ scope.row.spec?.packagePrefix }}</template>
      </el-table-column>
      <el-table-column label="功能目录" align="center" width="100">
        <template #default="scope">{{ scope.row.features?.length ?? 0 }}</template>
      </el-table-column>
      <el-table-column fixed="right" label="操作" align="center" width="190">
        <template #default="scope">
          <el-button link type="primary" @click="openFeature(scope.row)">功能目录</el-button>
          <el-button link type="primary" @click="openForm('update', scope.row.id)">编辑</el-button>
          <el-button link type="danger" @click="handleDelete(scope.row.id)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
  </ContentWrap>

  <LibraryForm ref="formRef" @success="getList" />

  <Dialog v-model="featureVisible" :title="featureTitle" width="760px">
    <el-form class="mb-10px" :inline="true" :model="featureForm">
      <el-form-item label="编码">
        <el-input v-model="featureForm.featureCode" placeholder="featureCode" />
      </el-form-item>
      <el-form-item label="名称">
        <el-input v-model="featureForm.name" placeholder="功能目录名称" />
      </el-form-item>
      <el-form-item>
        <el-button :loading="featureSubmitLoading" type="primary" @click="submitFeature">
          保存
        </el-button>
      </el-form-item>
    </el-form>
    <el-table v-loading="featureLoading" :data="featureRows" border size="small">
      <el-table-column label="编码" min-width="150" prop="featureCode" />
      <el-table-column label="名称" min-width="150" prop="name" />
      <el-table-column label="操作" width="90">
        <template #default="{ row }">
          <el-button link type="danger" @click="removeFeature(row.id)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
  </Dialog>
</template>
<script lang="ts" setup>
import { computed, onMounted, reactive, ref } from 'vue'
import {
  LibraryApi,
  LibraryFeatureApi,
  type LibraryFeatureView,
  type LibraryView
} from '../../../../api/studioMetadata'
import LibraryForm from './MetadataLibraryForm.vue'

defineOptions({ name: 'InfraMetadataLibrary' })

const message = useMessage()

const loading = ref(false)
const keyword = ref('')
const rows = ref<LibraryView[]>([])

const filteredRows = computed(() => {
  const text = keyword.value.trim().toLowerCase()
  if (!text) {
    return rows.value
  }
  return rows.value.filter((row) =>
    `${row.displayName} ${row.code} ${row.spec?.description ?? ''}`.toLowerCase().includes(text)
  )
})

const getList = async () => {
  loading.value = true
  try {
    const page = await LibraryApi.page(1, 200)
    rows.value = page.list
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    loading.value = false
  }
}

const formRef = ref()
const openForm = (type: 'create' | 'update', id?: number) => {
  formRef.value.open(type, id)
}

const checkedIds = ref<number[]>([])
const handleSelectionChange = (selection: LibraryView[]) => {
  checkedIds.value = selection.map((row) => row.id)
}

const handleDelete = async (id: number) => {
  try {
    await message.delConfirm('该操作会删除库及其元数据，确认继续？')
    await LibraryApi.remove([id])
    message.success('删除成功')
    await getList()
  } catch {}
}

const handleDeleteBatch = async () => {
  try {
    await message.delConfirm(`确认删除所选 ${checkedIds.value.length} 个库？`)
    await LibraryApi.remove(checkedIds.value)
    message.success('删除成功')
    await getList()
  } catch {}
}

const featureVisible = ref(false)
const featureTitle = ref('')
const featureLoading = ref(false)
const featureSubmitLoading = ref(false)
const featureRows = ref<LibraryFeatureView[]>([])
const currentLibraryId = ref<number>()
const featureForm = reactive({ featureCode: '', name: '' })

const openFeature = async (library: LibraryView) => {
  currentLibraryId.value = library.id
  featureTitle.value = `功能目录：${library.displayName}`
  featureVisible.value = true
  await loadFeatures()
}

const loadFeatures = async () => {
  if (!currentLibraryId.value) {
    return
  }
  featureLoading.value = true
  try {
    const page = await LibraryFeatureApi.page(currentLibraryId.value, 1, 500)
    featureRows.value = page.rows
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    featureLoading.value = false
  }
}

const submitFeature = async () => {
  if (!currentLibraryId.value || !featureForm.featureCode || !featureForm.name) {
    message.error('请填写功能目录编码和名称')
    return
  }
  featureSubmitLoading.value = true
  try {
    await LibraryFeatureApi.create({
      id: 0,
      libraryId: currentLibraryId.value,
      featureCode: featureForm.featureCode,
      name: featureForm.name
    } as LibraryFeatureView)
    featureForm.featureCode = ''
    featureForm.name = ''
    message.success('保存成功')
    await loadFeatures()
    await getList()
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    featureSubmitLoading.value = false
  }
}

const removeFeature = async (id: number) => {
  try {
    await message.delConfirm('确认删除该功能目录？')
    await LibraryFeatureApi.remove([id])
    message.success('删除成功')
    await loadFeatures()
    await getList()
  } catch {}
}

onMounted(getList)
</script>
