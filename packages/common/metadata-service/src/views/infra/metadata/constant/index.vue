<template>
  <ContentWrap
    v-meta:id="'infra-metadata-constant'"
    v-meta="{ page: true, name: '常量管理', path: '/infra/metadata/constant', parent: '/infra', group: '基础设施', componentName: 'InfraMetadataConstant' }">
    <MetadataScopeBar
      :feature-id="featureId"
      :features="features"
      :libraries="libraries"
      :library-id="libraryId"
      @update:feature-id="handleFeatureChange"
      @update:library-id="handleLibraryChange"
    >
      <el-form-item>
        <el-button type="primary" plain @click="openForm('create')">
          <Icon class="mr-5px" icon="ep:plus" />新增常量组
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
      <el-table-column label="分组编码" align="center" min-width="160" prop="groupCode" />
      <el-table-column label="对象名" align="center" min-width="160" prop="objectName" />
      <el-table-column label="说明" align="center" min-width="180" prop="description" />
      <el-table-column label="常量项" align="center" width="90">
        <template #default="scope">{{ scope.row.constants?.length ?? 0 }}</template>
      </el-table-column>
      <el-table-column fixed="right" label="操作" align="center" width="150">
        <template #default="scope">
          <el-button link type="primary" @click="openForm('update', scope.row.id)">编辑</el-button>
          <el-button link type="danger" @click="handleDelete(scope.row.id)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
  </ContentWrap>

  <ConstantForm ref="formRef" :feature-id="featureId" @success="getList" />
</template>
<script lang="ts" setup>
import { onMounted, ref } from 'vue'
import { ConstantApi, type ConstantView } from '../../../../api/studioMetadata'
import { useMetadataContext } from '../../../../composables/useMetadataContext'
import MetadataScopeBar from '../../../../components/MetadataScopeBar.vue'
import ConstantForm from './MetadataConstantForm.vue'

defineOptions({ name: 'InfraMetadataConstant' })

const message = useMessage()
const { libraries, features, libraryId, featureId, loadLibraries, selectLibrary, locateFeature } =
  useMetadataContext()

const loading = ref(false)
const rows = ref<ConstantView[]>([])

const getList = async () => {
  loading.value = true
  try {
    rows.value = await ConstantApi.list(featureId.value)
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
const handleSelectionChange = (selection: ConstantView[]) => {
  checkedIds.value = selection.map((row) => row.id)
}

const handleDelete = async (id: number) => {
  try {
    await message.delConfirm('确认删除该常量组？')
    await ConstantApi.remove([id])
    message.success('删除成功')
    await getList()
  } catch {}
}

const handleDeleteBatch = async () => {
  try {
    await message.delConfirm(`确认删除所选 ${checkedIds.value.length} 个常量组？`)
    await ConstantApi.remove(checkedIds.value)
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
