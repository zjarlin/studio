<template>
  <ContentWrap
    v-meta:id="'infra-metadata-convention'"
    v-meta="{ page: true, name: '约定管理', path: '/infra/metadata/convention', parent: '/infra', group: '基础设施', componentName: 'InfraMetadataConvention' }">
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
          placeholder="文件编码或名称"
          @keyup.enter="getList"
        />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" plain @click="openForm('create')">
          <Icon class="mr-5px" icon="ep:plus" />新增约定文件
        </el-button>
      </el-form-item>
    </MetadataScopeBar>
  </ContentWrap>

  <ContentWrap>
    <el-table v-loading="loading" :data="rows">
      <el-table-column label="文件编码" align="center" min-width="160" prop="fileCode" />
      <el-table-column label="名称" align="center" min-width="140" prop="name" />
      <el-table-column label="类名" align="center" min-width="160" prop="className" />
      <el-table-column label="类型" align="center" prop="kind" width="150" />
      <el-table-column label="说明" align="center" min-width="160" prop="description" />
      <el-table-column fixed="right" label="操作" align="center" width="120">
        <template #default="scope">
          <el-button link type="primary" @click="openForm('update', scope.row.id)">编辑</el-button>
        </template>
      </el-table-column>
    </el-table>
  </ContentWrap>

  <ConventionForm ref="formRef" :feature-id="featureId" @success="getList" />
</template>
<script lang="ts" setup>
import { onMounted, ref } from 'vue'
import { ConventionFileApi, type ConventionFileView } from '../../../../api/studioMetadata'
import { useMetadataContext } from '../../../../composables/useMetadataContext'
import MetadataScopeBar from '../../../../components/MetadataScopeBar.vue'
import ConventionForm from './MetadataConventionForm.vue'

defineOptions({ name: 'InfraMetadataConvention' })

const message = useMessage()
const { libraries, features, libraryId, featureId, loadLibraries, selectLibrary, locateFeature } =
  useMetadataContext()

const loading = ref(false)
const keyword = ref('')
const rows = ref<ConventionFileView[]>([])

const getList = async () => {
  loading.value = true
  try {
    rows.value = await ConventionFileApi.list(featureId.value, keyword.value || undefined)
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    loading.value = false
  }
}

const handleLibraryChange = async (value?: number) => {
  await selectLibrary(value)
  await getList()
}

const handleFeatureChange = async (value?: number) => {
  featureId.value = value
  await getList()
}

const formRef = ref()
const openForm = (type: 'create' | 'update', id?: number) => {
  formRef.value.open(type, id)
}

onMounted(async () => {
  await loadLibraries()
  await getList()
  if (!featureId.value && rows.value.length > 0) {
    locateFeature(rows.value[0].featureId)
    await getList()
  }
})
</script>
