<template>
  <ContentWrap>
    <el-form class="-mb-15px" :inline="true">
      <el-form-item label="关键词">
        <el-input
          v-model="query.keyword"
          class="!w-240px"
          clearable
          placeholder="模型编码、名称或数据表"
          @keyup.enter="handleQuery"
        />
      </el-form-item>
      <el-form-item>
        <el-button @click="handleQuery"><Icon class="mr-5px" icon="ep:search" />搜索</el-button>
        <el-button @click="resetQuery"><Icon class="mr-5px" icon="ep:refresh" />重置</el-button>
        <el-button type="primary" plain @click="openForm('create')">
          <Icon class="mr-5px" icon="ep:plus" />新增模型
        </el-button>
        <el-button
          :disabled="checkedIds.length === 0"
          plain
          type="danger"
          @click="handleDeleteBatch"
        >
          <Icon class="mr-5px" icon="ep:delete" />批量删除
        </el-button>
      </el-form-item>
    </el-form>
  </ContentWrap>

  <ContentWrap>
    <el-table v-loading="loading" :data="list" @selection-change="handleSelectionChange">
      <el-table-column type="selection" width="55" />
      <el-table-column label="模型编码" align="center" min-width="150" prop="modelCode" />
      <el-table-column label="名称" align="center" min-width="140" prop="name" />
      <el-table-column label="数据表" align="center" min-width="160" prop="tableName" />
      <el-table-column label="类名" align="center" min-width="150" prop="className" />
      <el-table-column label="类型" align="center" prop="modelType" width="140" />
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
    <Pagination
      v-model:limit="query.pageSize"
      v-model:page="query.pageNumber"
      :total="total"
      @pagination="getList"
    />
  </ContentWrap>

  <ModelForm ref="formRef" @success="getList" />

  <Dialog v-model="previewVisible" :title="previewTitle" max-height="620">
    <el-scrollbar height="600">
      <el-collapse v-model="previewActive">
        <el-collapse-item
          v-for="file in previewFiles"
          :key="file.filePath"
          :name="file.filePath"
          :title="file.filePath"
        >
          <pre class="lowcode-code"><code>{{ file.content }}</code></pre>
        </el-collapse-item>
      </el-collapse>
    </el-scrollbar>
  </Dialog>
</template>
<script lang="ts" setup>
import { ModelApi, type ModelView, type PreviewFile } from '../../../api/studioMetadata'
import ModelForm from './MetadataModelForm.vue'

defineOptions({ name: 'InfraMetadata' })

const message = useMessage()

const loading = ref(true)
const list = ref<ModelView[]>([])
const total = ref(0)
const query = reactive({ keyword: '', pageNumber: 1, pageSize: 10 })

const getList = async () => {
  loading.value = true
  try {
    const page = await ModelApi.page({
      pageNumber: query.pageNumber,
      pageSize: query.pageSize,
      condition: { keyword: query.keyword || null }
    })
    list.value = page.rows
    total.value = Number(page.totalRowCount)
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    loading.value = false
  }
}

const handleQuery = () => {
  query.pageNumber = 1
  getList()
}

const resetQuery = () => {
  query.keyword = ''
  handleQuery()
}

const formRef = ref()
const openForm = (type: 'create' | 'update', id?: number) => {
  formRef.value.open(type, id)
}

const checkedIds = ref<number[]>([])
const handleSelectionChange = (rows: ModelView[]) => {
  checkedIds.value = rows.map((row) => row.id)
}

const handleDelete = async (id: number) => {
  try {
    await message.delConfirm('确认删除该模型及其元数据？')
    await ModelApi.remove([id])
    message.success('删除成功')
    await getList()
  } catch {}
}

const handleDeleteBatch = async () => {
  try {
    await message.delConfirm(`确认删除所选 ${checkedIds.value.length} 个模型？`)
    await ModelApi.remove(checkedIds.value)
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
    const preview = await ModelApi.preview(id)
    previewFiles.value = preview.files
    previewTitle.value = `模型预览：${preview.modelCode}`
    previewActive.value = preview.files.length ? [preview.files[0].filePath] : []
    previewVisible.value = true
  } catch (error) {
    message.error((error as Error).message)
  }
}

onMounted(getList)
</script>

<style scoped>
.lowcode-code {
  margin: 0;
  padding: 8px 12px;
  overflow-x: auto;
  font-size: 12px;
  line-height: 1.6;
  white-space: pre;
  background-color: var(--el-fill-color-light);
}
</style>
