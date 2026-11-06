<template>
  <ContentWrap
    v-meta:id="'infra-metadata-dictionary'"
    v-meta="{ page: true, name: '字典元数据', path: '/infra/metadata/dictionary', parent: '/infra', group: '基础设施', componentName: 'InfraMetadataDictionary' }">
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
          placeholder="字典编码或名称"
          @keyup.enter="getList"
        />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" plain @click="openForm('create')">
          <Icon class="mr-5px" icon="ep:plus" />新增字典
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
      <el-table-column label="字典编码" align="center" min-width="160" prop="dictionaryCode" />
      <el-table-column label="名称" align="center" min-width="140" prop="name" />
      <el-table-column label="所属模型" align="center" min-width="150" prop="ownerModelCode" />
      <el-table-column label="生成枚举" align="center" width="100">
        <template #default="scope">{{ scope.row.generateEnum ? '是' : '否' }}</template>
      </el-table-column>
      <el-table-column label="枚举类名" align="center" min-width="140" prop="enumClassName" />
      <el-table-column label="字典项" align="center" width="90">
        <template #default="scope">{{ scope.row.items?.length ?? 0 }}</template>
      </el-table-column>
      <el-table-column fixed="right" label="操作" align="center" width="150">
        <template #default="scope">
          <el-button link type="primary" @click="openForm('update', scope.row.id)">编辑</el-button>
          <el-button link type="danger" @click="handleDelete(scope.row.id)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
  </ContentWrap>

  <DictionaryForm ref="formRef" :model-options="modelOptions" @success="getList" />
</template>
<script lang="ts" setup>
import { onMounted, ref } from 'vue'
import { DictionaryApi, ModelApi, type DictionaryView, type ModelView } from '../../../../api/studioMetadata'
import { useMetadataContext } from '../../../../composables/useMetadataContext'
import MetadataScopeBar from '../../../../components/MetadataScopeBar.vue'
import DictionaryForm from './MetadataDictionaryForm.vue'

defineOptions({ name: 'InfraMetadataDictionary' })

const message = useMessage()
const { libraries, features, libraryId, featureId, loadLibraries, selectLibrary, locateFeature } =
  useMetadataContext()

const loading = ref(false)
const keyword = ref('')
const rows = ref<DictionaryView[]>([])
const modelOptions = ref<ModelView[]>([])

const getList = async () => {
  loading.value = true
  try {
    rows.value = await DictionaryApi.list(undefined, keyword.value || undefined)
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    loading.value = false
  }
}

/** 字典归属于模型，这里只列出当前功能目录下的模型。 */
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
const handleSelectionChange = (selection: DictionaryView[]) => {
  checkedIds.value = selection.map((row) => row.id)
}

const handleDelete = async (id: number) => {
  try {
    await message.delConfirm('确认删除该字典？')
    await DictionaryApi.remove([id])
    message.success('删除成功')
    await getList()
  } catch {}
}

const handleDeleteBatch = async () => {
  try {
    await message.delConfirm(`确认删除所选 ${checkedIds.value.length} 个字典？`)
    await DictionaryApi.remove(checkedIds.value)
    message.success('删除成功')
    await getList()
  } catch {}
}

onMounted(async () => {
  await Promise.all([loadLibraries(), getList()])
  const firstModel = rows.value[0]?.ownerModelId
  if (firstModel) {
    const page = await ModelApi.page({
      pageNumber: 1,
      pageSize: 1,
      condition: {}
    })
    const model = page.rows.find((item) => item.id === firstModel)
    if (model) {
      locateFeature(model.featureId)
      await loadModels()
    }
  }
})
</script>
