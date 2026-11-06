<template>
  <ContentWrap
    v-meta:id="'infra-metadata'"
    v-meta="{ page: true, name: '元数据管理', path: '/infra/metadata', parent: '/infra', group: '基础设施', componentName: 'InfraMetadata' }">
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
        <el-button plain type="warning" @click="openGrant">
          <Icon class="mr-5px" icon="ep:key" />可编辑范围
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

  <Dialog v-model="grantVisible" title="可编辑范围" width="620px">
    <el-alert
      class="mb-10px"
      :closable="false"
      show-icon
      type="info"
      title="放行后，本控制面即可编辑该业务库（例如 iot）的模型、字段与查询条件等元数据；留空表示只允许编辑宿主自身的元数据。"
    />
    <el-form label-width="110px">
      <el-form-item label="额外可编辑">
        <el-select
          v-model="grantSelection"
          class="w-full"
          multiple
          filterable
          allow-create
          default-first-option
          placeholder="选择或直接输入 contributor 标识，如 iot"
        >
          <el-option
            v-for="id in grantOptions"
            :key="id"
            :label="id"
            :value="id"
          />
        </el-select>
      </el-form-item>
      <el-form-item v-if="configuredGrants.length > 0" label="配置已放行">
        <el-tag v-for="id in configuredGrants" :key="id" class="mr-5px">{{ id }}</el-tag>
        <span class="ml-5px text-12px color-#909399">由部署配置提供，不能在此撤销。</span>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="grantVisible = false">取消</el-button>
      <el-button :loading="grantSaving" type="primary" @click="saveGrant">保存</el-button>
    </template>
  </Dialog>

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
import {
  EditorGrantApi,
  LibraryApi,
  ModelApi,
  type LibraryView,
  type ModelView,
  type PreviewFile
} from '../../../api/studioMetadata'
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

const grantVisible = ref(false)
const grantSaving = ref(false)
const grantSelection = ref<string[]>([])
const configuredGrants = ref<string[]>([])
const libraries = ref<LibraryView[]>([])

const grantOptions = computed(() => {
  const ids = new Set<string>(configuredGrants.value)
  for (const library of libraries.value) {
    const contributorId = library.spec?.contributorId
    if (contributorId) {
      ids.add(contributorId)
    }
  }
  for (const id of grantSelection.value) {
    ids.add(id)
  }
  return [...ids].sort()
})

const openGrant = async () => {
  try {
    const [grant, page] = await Promise.all([EditorGrantApi.read(), LibraryApi.page(1, 200)])
    grantSelection.value = [...grant.contributorIds]
    configuredGrants.value = [...grant.configuredContributorIds]
    libraries.value = page.list
    grantVisible.value = true
  } catch (error) {
    message.error((error as Error).message)
  }
}

const saveGrant = async () => {
  grantSaving.value = true
  try {
    await EditorGrantApi.replace(grantSelection.value)
    message.success('已更新可编辑范围')
    grantVisible.value = false
    await getList()
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    grantSaving.value = false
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
