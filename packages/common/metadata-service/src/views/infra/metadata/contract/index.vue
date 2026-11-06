<template>
  <ContentWrap
    v-meta:id="'infra-metadata-contract'"
    v-meta="{ page: true, name: '契约管理', path: '/infra/metadata/contract', parent: '/infra', group: '基础设施', componentName: 'InfraMetadataContract' }">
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
          placeholder="契约编码或名称"
          @keyup.enter="getList"
        />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" plain @click="openForm('create')">
          <Icon class="mr-5px" icon="ep:plus" />新增契约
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
      <el-table-column label="契约编码" align="center" min-width="150" prop="contractCode" />
      <el-table-column label="名称" align="center" min-width="140" prop="name" />
      <el-table-column label="类名" align="center" min-width="150" prop="className" />
      <el-table-column label="路径" align="center" min-width="170" prop="path" />
      <el-table-column label="操作数" align="center" width="90">
        <template #default="scope">{{ scope.row.operations?.length ?? 0 }}</template>
      </el-table-column>
      <el-table-column fixed="right" label="操作" align="center" width="150">
        <template #default="scope">
          <el-button link type="primary" @click="openForm('update', scope.row.id)">编辑</el-button>
          <el-button link type="danger" @click="handleDelete(scope.row.id)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
  </ContentWrap>

  <ContractForm ref="formRef" :feature-id="featureId" @success="getList" />
</template>
<script lang="ts" setup>
import { onMounted, ref } from 'vue'
import { ContractApi, type ContractView } from '../../../../api/studioMetadata'
import { useMetadataContext } from '../../../../composables/useMetadataContext'
import MetadataScopeBar from '../../../../components/MetadataScopeBar.vue'
import ContractForm from './MetadataContractForm.vue'

defineOptions({ name: 'InfraMetadataContract' })

const message = useMessage()
const { libraries, features, libraryId, featureId, loadLibraries, selectLibrary, locateFeature } =
  useMetadataContext()

const loading = ref(false)
const keyword = ref('')
const rows = ref<ContractView[]>([])

const getList = async () => {
  loading.value = true
  try {
    rows.value = await ContractApi.list(featureId.value, keyword.value || undefined)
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

const checkedIds = ref<number[]>([])
const handleSelectionChange = (selection: ContractView[]) => {
  checkedIds.value = selection.map((row) => row.id)
}

const handleDelete = async (id: number) => {
  try {
    await message.delConfirm('确认删除该契约？')
    await ContractApi.remove([id])
    message.success('删除成功')
    await getList()
  } catch {}
}

const handleDeleteBatch = async () => {
  try {
    await message.delConfirm(`确认删除所选 ${checkedIds.value.length} 个契约？`)
    await ContractApi.remove(checkedIds.value)
    message.success('删除成功')
    await getList()
  } catch {}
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
