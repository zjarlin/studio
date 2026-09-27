<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle" width="1040px">
    <el-tabs v-model="activeTab" v-loading="formLoading">
      <el-tab-pane label="基本信息" name="basic">
        <el-form
          ref="basicFormRef"
          :model="formData"
          :rules="basicRules"
          label-width="130px"
        >
          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="应用名称" prop="name">
                <el-input v-model="formData.name" placeholder="如：物联网应用" />
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="应用编码" prop="applicationCode">
                <el-input v-model="formData.applicationCode" placeholder="例如 iot-app" />
              </el-form-item>
            </el-col>
          </el-row>

          <el-row :gutter="16">
            <el-col :span="12">
              <el-form-item label="身份模式" prop="identityMode">
                <el-select v-model="formData.identityMode" class="w-full">
                  <el-option label="外部 JWT" value="EXTERNAL_JWT" />
                  <el-option label="本地账号" value="LOCAL" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="前端源码目录" prop="frontendSourceDirectory">
                <el-input
                  v-model="formData.frontendSourceDirectory"
                  placeholder="例如 <应用>/ui/src/views"
                />
              </el-form-item>
            </el-col>
          </el-row>

          <el-form-item label="后端迁移目录" prop="backendMigrationDirectory">
            <el-input
              v-model="formData.backendMigrationDirectory"
              placeholder="例如 <应用>/src/main/resources/db/migration"
            />
          </el-form-item>
        </el-form>
      </el-tab-pane>

      <el-tab-pane label="基础设施" name="infrastructure">
        <el-alert
          :closable="false"
          class="mb-15px"
          title="数据库、对象存储等能力按 provider 选择，保存后写入应用配置项。"
          type="info"
        />
        <el-form label-width="130px">
          <el-form-item v-for="capability in capabilities" :key="capability" :label="capability">
            <el-select
              v-model="infrastructureSelection[capability]"
              class="!w-360px"
              clearable
              placeholder="选择 provider"
              @change="(value) => handleProviderChange(capability, value)"
            >
              <el-option
                v-for="provider in catalogByCapability(capability)"
                :key="provider.providerId"
                :label="`${provider.name}（${provider.providerId}）`"
                :value="provider.providerId"
              />
            </el-select>
          </el-form-item>
        </el-form>
      </el-tab-pane>

      <el-tab-pane label="应用配置" name="configuration">
        <el-button class="mb-10px" text type="primary" @click="addConfigEntry">
          <Icon class="mr-5px" icon="ep:plus" />新增配置项
        </el-button>
        <el-table :data="formData.configuration" border size="small">
          <el-table-column label="配置路径" min-width="210">
            <template #default="{ row }">
              <el-input v-model="row.path" placeholder="app.database.jdbcUrl" />
            </template>
          </el-table-column>
          <el-table-column label="环境" width="140">
            <template #default="{ row }">
              <el-select v-model="row.profile">
                <el-option label="通用" value="COMMON" />
                <el-option label="开发" value="DEVELOPMENT" />
                <el-option label="生产" value="PRODUCTION" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="来源" width="140">
            <template #default="{ row }">
              <el-select v-model="row.source">
                <el-option label="环境变量" value="ENVIRONMENT" />
                <el-option label="字面量" value="LITERAL" />
              </el-select>
            </template>
          </el-table-column>
          <el-table-column label="值" min-width="170">
            <template #default="{ row }">
              <el-input v-model="row.value" :disabled="row.source === 'ENVIRONMENT'" />
            </template>
          </el-table-column>
          <el-table-column label="敏感" width="80" align="center">
            <template #default="{ row }">
              <el-switch v-model="row.sensitive" />
            </template>
          </el-table-column>
          <el-table-column label="操作" width="80">
            <template #default="{ $index }">
              <el-button link type="danger" @click="formData.configuration.splice($index, 1)">
                删除
              </el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>

      <el-tab-pane label="流水线配置" name="pipeline">
        <el-form label-width="130px">
          <el-divider content-position="left">后端仓库</el-divider>
          <el-row :gutter="16">
            <el-col :span="16">
              <el-form-item label="仓库地址">
                <el-input v-model="formData.pipeline.backend.url" placeholder="HTTPS 或 SSH 克隆地址" />
              </el-form-item>
            </el-col>
            <el-col :span="8">
              <el-form-item label="分支">
                <el-input v-model="formData.pipeline.backend.branch" placeholder="main" />
              </el-form-item>
            </el-col>
          </el-row>
          <el-form-item label="上下文路径">
            <el-input v-model="formData.pipeline.backend.contextPath" placeholder="." />
          </el-form-item>

          <el-divider content-position="left">
            <span class="flex items-center">
              前端仓库
              <el-switch
                v-model="hasFrontendPipeline"
                class="ml-10px"
                inline-prompt
                active-text="启用"
                inactive-text="停用"
              />
            </span>
          </el-divider>
          <template v-if="hasFrontendPipeline">
            <el-row :gutter="16">
              <el-col :span="16">
                <el-form-item label="仓库地址">
                  <el-input
                    v-model="formData.pipeline.frontend!.repository.url"
                    placeholder="HTTPS 或 SSH 克隆地址"
                  />
                </el-form-item>
              </el-col>
              <el-col :span="8">
                <el-form-item label="分支">
                  <el-input v-model="formData.pipeline.frontend!.repository.branch" placeholder="main" />
                </el-form-item>
              </el-col>
            </el-row>
            <el-form-item label="上下文路径">
              <el-input
                v-model="formData.pipeline.frontend!.repository.contextPath"
                placeholder="."
              />
            </el-form-item>
          </template>
        </el-form>
      </el-tab-pane>
    </el-tabs>

    <template #footer>
      <el-button @click="dialogVisible = false">取消</el-button>
      <el-button :loading="submitLoading" type="primary" @click="submitForm">保存</el-button>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import { computed, reactive, ref } from 'vue'
import {
  ApplicationApi,
  type StudioApplicationCatalogItem,
  type StudioApplicationCommand
} from '../../../../api/studioMetadata'

defineOptions({ name: 'InfraMetadataApplicationWorkspace' })

const props = defineProps<{ catalog: StudioApplicationCatalogItem[] }>()
const emit = defineEmits(['success'])
const message = useMessage()

const emptyRepository = () => ({ url: '', branch: 'main', contextPath: '.' })

type ApplicationForm = StudioApplicationCommand &
  Required<Pick<StudioApplicationCommand, 'configuration' | 'pipeline'>>

const createForm = (): ApplicationForm => ({
  applicationCode: '',
  name: '',
  identityMode: 'EXTERNAL_JWT',
  libraryIds: [],
  infrastructure: [],
  configuration: [],
  pipeline: { backend: emptyRepository(), frontend: null },
  status: 1
})

const dialogVisible = ref(false)
const dialogTitle = ref('')
const activeTab = ref('basic')
const formType = ref<'create' | 'update'>('create')
const formLoading = ref(false)
const submitLoading = ref(false)
const basicFormRef = ref()
const formData = reactive<ApplicationForm>(createForm())
const infrastructureSelection = reactive<Record<string, string>>({})
const hasFrontendPipeline = computed({
  get: () => formData.pipeline?.frontend != null,
  set: (enabled: boolean) => {
    if (!formData.pipeline) {
      formData.pipeline = { backend: emptyRepository(), frontend: null }
    }
    formData.pipeline.frontend = enabled
      ? formData.pipeline.frontend ?? { repository: emptyRepository() }
      : null
  }
})

const basicRules = {
  name: [{ required: true, message: '请输入应用名称', trigger: 'blur' }],
  applicationCode: [{ required: true, message: '请输入应用编码', trigger: 'blur' }]
}

/** 按 capability 归组基础设施 provider，便于逐能力配置数据库等。 */
const capabilities = computed(() =>
  [...new Set(props.catalog.map((item) => item.capability))].sort()
)

const catalogByCapability = (capability: string) =>
  props.catalog.filter((item) => item.capability === capability)

const handleProviderChange = (capability: string, providerId?: string) => {
  const others = (formData.infrastructure ?? []).filter(
    (item) => item.capability !== capability
  )
  if (!providerId) {
    formData.infrastructure = others
    return
  }
  const provider = props.catalog.find(
    (item) => item.capability === capability && item.providerId === providerId
  )
  if (!provider) {
    return
  }
  formData.infrastructure = [
    ...others,
    { capability, providerId, dependency: provider.dependency }
  ]
  mergeProviderConfiguration(provider)
}

/** provider 声明的默认配置项按路径合并，已有取值不覆盖。 */
const mergeProviderConfiguration = (provider: StudioApplicationCatalogItem) => {
  const existing = new Map((formData.configuration ?? []).map((entry) => [entry.path, entry]))
  for (const entry of provider.configuration ?? []) {
    if (!existing.has(entry.path)) {
      formData.configuration = [...(formData.configuration ?? []), { ...entry }]
    }
  }
}

const addConfigEntry = () => {
  formData.configuration = [
    ...(formData.configuration ?? []),
    {
      path: '',
      profile: 'COMMON',
      source: 'ENVIRONMENT',
      value: '',
      sensitive: false
    }
  ]
}

const open = async (type: 'create' | 'update', id?: number) => {
  formType.value = type
  dialogTitle.value = type === 'create' ? '新增应用' : '配置应用'
  activeTab.value = 'basic'
  dialogVisible.value = true
  Object.assign(formData, createForm())
  for (const key of Object.keys(infrastructureSelection)) {
    delete infrastructureSelection[key]
  }
  basicFormRef.value?.resetFields?.()
  if (id) {
    await loadDetail(id)
  }
}

const loadDetail = async (id: number) => {
  formLoading.value = true
  try {
    const detail = await ApplicationApi.detail(id)
    Object.assign(formData, detail)
    formData.configuration = detail.configuration ?? []
    formData.pipeline = detail.pipeline ?? { backend: emptyRepository(), frontend: null }
    for (const item of detail.infrastructure ?? []) {
      infrastructureSelection[item.capability] = item.providerId
    }
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    formLoading.value = false
  }
}

const submitForm = async () => {
  try {
    await basicFormRef.value?.validate()
  } catch {
    activeTab.value = 'basic'
    return
  }
  submitLoading.value = true
  try {
    const saved = await ApplicationApi.save(formData)
    message.success('保存成功')
    dialogVisible.value = false
    emit('success', saved)
  } catch (error) {
    message.error((error as Error).message)
  } finally {
    submitLoading.value = false
  }
}

defineExpose({ open })
</script>
