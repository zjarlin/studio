<template>
  <ContentWrap
    v-meta:id="'infra-metadata-dto'"
    v-meta="{ page: true, name: 'DTO 管理', path: '/infra/metadata/dto', parent: '/infra', group: '基础设施', componentName: 'InfraMetadataDto' }">
    <MetadataScopeBar
      :feature-id="featureId"
      :features="features"
      :libraries="libraries"
      :library-id="libraryId"
      @update:feature-id="handleFeatureChange"
      @update:library-id="handleLibraryChange"
    >
      <el-form-item label="关键词">
        <el-input
          v-model="keyword"
          class="!w-220px"
          clearable
          placeholder="DTO 编码、名称或类名"
        />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" plain @click="openForm('create')">
          <Icon class="mr-5px" icon="ep:plus" />新增 DTO
        </el-button>
        <el-button :disabled="checkedIds.length === 0" plain type="danger" @click="handleDeleteBatch">
          <Icon class="mr-5px" icon="ep:delete" />批量删除
        </el-button>
      </el-form-item>
    </MetadataScopeBar>
  </ContentWrap>

  <ContentWrap>
    <el-table v-loading="loading" :data="rows" @selection-change="handleSelectionChange">
      <el-table-column type="selection" width="55" />
      <el-table-column label="DTO 编码" align="center" min-width="150" prop="dtoCode" />
      <el-table-column label="名称" align="center" min-width="140" prop="name" />
      <el-table-column label="类名" align="center" min-width="150" prop="className" />
      <el-table-column label="类型" align="center" prop="kind" width="120" />
      <el-table-column label="来源模型" align="center" min-width="140" prop="sourceModelCode" />
      <el-table-column label="字段数" align="center" width="90">
        <template #default="scope">{{ scope.row.fields?.length ?? 0 }}</template>
      </el-table-column>
      <el-table-column fixed="right" label="操作" align="center" width="240">
        <template #default="scope">
          <el-button link type="primary" @click="openForm('update', scope.row.id)">编辑</el-button>
          <el-button link type="primary" @click="openPreview(scope.row.id)">预览代码</el-button>
          <el-button link type="danger" @click="handleDelete(scope.row.id)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
  </ContentWrap>

  <DtoForm
    ref="formRef"
    :feature-id="featureId"
    :model-options="modelOptions"
    @success="getList"
  />

  <Dialog v-model="previewVisible" :title="previewTitle" max-height="620">
    <el-scrollbar height="600">
      <el-collapse v-model="previewActive">
        <el-collapse-item
          v-for="file in previewFiles"
          :key="file.filePath"
          :name="file.filePath"
          :title="file.filePath"
        >
          <pre class="metadata-code"><code>{{ file.content }}</code></pre>
        </el-collapse-item>
      </el-collapse>
    </el-scrollbar>
  </Dialog>
</template>
<script lang="ts" setup>
import { computed, onMounted, ref } from 'vue'
import { DtoApi, ModelApi, type DtoView, type ModelView, type PreviewFile } from '../../../../api/studioMetadata'
import { useMetadataContext } from '../../../../composables/useMetadataContext'
import MetadataScopeBar from '../../../../components/MetadataScopeBar.vue'
import DtoForm from './MetadataDtoForm.vue'

defineOptions({ name: 'InfraMetadataDto' })

const message = useMessage()
const { libraries, features, libraryId, featureId, loadLibraries, selectLibrary, locateFeature } =
  useMetadataContext()

const loading = ref(false)
const keyword = ref('')
const rows = ref<DtoView[]>([])
const modelOptions = ref<ModelView[]>([])

const filteredRows = computed(() => {
  const text = keyword.value.trim().toLowerCase()
  const scoped = featureId.value
    ? rows.value.filter((row) => row.featureId === featureId.value)
    : rows.value
  if (!text) {
    return scoped
  }
  return scoped.filter((row) =>
    `${row.dtoCode} ${row.name} ${row.className}`.toLowerCase().includes(text)
  )
})

const getList = async () => {
  loading.value = true
  try {
    rows.value = await DtoApi.list()
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    loading.value = false
  }
}

/** DTO 通过来源模型引用实体，这里只列出当前功能目录下的模型。 */
const loadModels = async () => {
  if (!featureId.value) {
    modelOptions.value = []
    return
  }
  try {
    const page = await ModelApi.page({
      pageNumber: 1,
      pageSize: 500,
      condition: { featureId: featureId.value }
    })
    modelOptions.value = page.rows
  } catch (error) {
    message.error((error as Error).message)
  }
}

const handleLibraryChange = async (value?: number) => {
  await selectLibrary(value)
  await loadModels()
}

const handleFeatureChange = async (value?: number) => {
  featureId.value = value
  await loadModels()
}

const formRef = ref()
const openForm = (type: 'create' | 'update', id?: number) => {
  formRef.value.open(type, id)
}

const checkedIds = ref<number[]>([])
const handleSelectionChange = (selection: DtoView[]) => {
  checkedIds.value = selection.map((row) => row.id)
}

const handleDelete = async (id: number) => {
  try {
    await message.delConfirm('确认删除该 DTO 及其元数据？')
    await DtoApi.remove([id])
    message.success('删除成功')
    await getList()
  } catch {}
}

const handleDeleteBatch = async () => {
  try {
    await message.delConfirm(`确认删除所选 ${checkedIds.value.length} 个 DTO？`)
    await DtoApi.remove(checkedIds.value)
    message.success('删除成功')
    await getList()
  } catch {}
}

const previewVisible = ref(false)
const previewTitle = ref('')
const previewFiles = ref<PreviewFile[]>([])
const previewActive = ref<string[]>([])
const openPreview = async (id: number) => {
  try {
    const preview = await DtoApi.preview(id)
    previewFiles.value = preview.files
    previewTitle.value = `DTO 预览：${preview.dtoCode}`
    previewActive.value = preview.files.length ? [preview.files[0].filePath] : []
    previewVisible.value = true
  } catch (error) {
    message.error((error as Error).message)
  }
}

onMounted(async () => {
  await Promise.all([loadLibraries(), getList()])
  if (rows.value.length > 0) {
    locateFeature(rows.value[0].featureId)
    await loadModels()
  }
})
</script>

<style scoped>
.metadata-code {
  margin: 0;
  padding: 8px 12px;
  overflow-x: auto;
  font-size: 12px;
  line-height: 1.6;
  white-space: pre;
  background-color: var(--el-fill-color-light);
}
</style>
