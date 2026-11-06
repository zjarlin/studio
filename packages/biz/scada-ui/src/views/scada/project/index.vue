<script lang="ts" setup>
import { ElMessage, ElMessageBox } from 'element-plus'
import {
  createProject,
  deleteProject,
  getProjectPage,
  updateProject
} from '../../../api/scadaApi'
import type { ScadaProjectListItem } from '../../../types/scada'

defineOptions({ name: 'ScadaProjectIndex' })

const { push } = useRouter()
const loading = ref(false)
const list = ref<ScadaProjectListItem[]>([])
const total = ref(0)
const query = reactive({ pageNo: 1, pageSize: 20 })
const dialogVisible = ref(false)
const editMode = ref(false)
const form = reactive({ projectKey: '', name: '', description: '', revision: 0 })

const load = async () => {
  loading.value = true
  try {
    const data = await getProjectPage(query)
    list.value = data.rows
    total.value = data.totalRowCount
  } finally {
    loading.value = false
  }
}

const openCreate = () => {
  editMode.value = false
  Object.assign(form, { projectKey: '', name: '', description: '', revision: 0 })
  dialogVisible.value = true
}

const openEdit = (row: ScadaProjectListItem) => {
  editMode.value = true
  Object.assign(form, {
    projectKey: row.projectKey,
    name: row.name,
    description: row.description,
    revision: row.revision
  })
  dialogVisible.value = true
}

const submit = async () => {
  if (editMode.value) {
    await updateProject(form.projectKey, {
      expectedRevision: form.revision,
      name: form.name,
      description: form.description
    })
    ElMessage.success('项目已更新')
  } else {
    await createProject({ projectKey: form.projectKey, name: form.name, description: form.description })
    ElMessage.success('项目已创建')
  }
  dialogVisible.value = false
  await load()
}

const remove = async (row: ScadaProjectListItem) => {
  await ElMessageBox.confirm(`确认删除项目 ${row.name}？`, '提示', { type: 'warning' })
  await deleteProject(row.projectKey)
  ElMessage.success('项目已删除')
  await load()
}

const openScreen = (row: ScadaProjectListItem) => {
  push({ name: 'ScadaScreenIndex', query: { projectKey: row.projectKey } })
}

const openFlow = (row: ScadaProjectListItem) => {
  push({ name: 'ScadaFlowIndex', query: { projectKey: row.projectKey } })
}

onMounted(load)
</script>

<template>
  <ContentWrap
    v-meta:id="'scada-project'"
    v-meta="{ page: true, name: '项目组态', path: '/scada/project', parent: '/scada', group: '组态', componentName: 'ScadaProjectIndex' }">
    <div class="scada-toolbar">
      <el-button type="primary" @click="openCreate">新建项目</el-button>
    </div>
    <el-table v-loading="loading" :data="list" border>
      <el-table-column label="Key" prop="projectKey" min-width="160" />
      <el-table-column label="名称" prop="name" min-width="180" />
      <el-table-column label="描述" prop="description" min-width="220" />
      <el-table-column label="修订" prop="revision" width="90" />
      <el-table-column label="更新时间" prop="updatedAt" min-width="190" />
      <el-table-column label="操作" width="360" fixed="right">
        <template #default="{ row }">
          <el-button link type="primary" @click="openScreen(row)">画面</el-button>
          <el-button link type="primary" @click="openFlow(row)">流程</el-button>
          <el-button link type="primary" @click="openEdit(row)">编辑</el-button>
          <el-button link type="danger" @click="remove(row)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
    <Pagination :total="total" v-model:page="query.pageNo" v-model:limit="query.pageSize" @pagination="load" />

    <el-dialog v-model="dialogVisible" :title="editMode ? '编辑项目' : '新建项目'" width="520px">
      <el-form label-width="90px">
        <el-form-item label="Project Key">
          <el-input v-model="form.projectKey" :disabled="editMode" placeholder="如 plant-a" />
        </el-form-item>
        <el-form-item label="名称">
          <el-input v-model="form.name" />
        </el-form-item>
        <el-form-item label="描述">
          <el-input v-model="form.description" type="textarea" :rows="3" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" @click="submit">确定</el-button>
      </template>
    </el-dialog>
  </ContentWrap>
</template>

<style scoped>
.scada-toolbar {
  display: flex;
  justify-content: flex-end;
  margin-bottom: 12px;
}
</style>
