<template>
  <el-tabs
    v-meta="{ parentName: '系统管理', name: '模型配置' }"
    v-model="activeTab"
  >
    <el-tab-pane label="LLM配置" name="config">
      <ContentWrap>
        <el-form ref="configQueryFormRef" :inline="true" :model="configQueryParams" class="-mb-15px">
          <el-form-item label="名称" prop="name">
            <el-input
              v-model="configQueryParams.name"
              class="!w-220px"
              clearable
              placeholder="请输入名称"
              @keyup.enter="handleConfigQuery"
            />
          </el-form-item>
          <el-form-item label="服务商" prop="provider">
            <el-select
              v-model="configQueryParams.provider"
              class="!w-180px"
              clearable
              placeholder="请选择服务商"
            >
              <el-option
                v-for="item in providerOptions"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item label="状态" prop="status">
            <el-select
              v-model="configQueryParams.status"
              class="!w-160px"
              clearable
              placeholder="请选择状态"
            >
              <el-option
                v-for="dict in getIntDictOptions(DICT_TYPE.COMMON_STATUS)"
                :key="dict.value"
                :label="dict.label"
                :value="dict.value"
              />
            </el-select>
          </el-form-item>
          <el-form-item>
            <el-button @click="handleConfigQuery"><Icon class="mr-5px" icon="ep:search" />搜索</el-button>
            <el-button @click="resetConfigQuery"><Icon class="mr-5px" icon="ep:refresh" />重置</el-button>
            <el-button
              v-if="$hasPermi(['system:llm-config:create'])"
              plain
              type="primary"
              @click="openConfigForm('create')"
            >
              <Icon class="mr-5px" icon="ep:plus" />新增
            </el-button>
          </el-form-item>
        </el-form>
      </ContentWrap>

      <ContentWrap>
        <el-table v-loading="configLoading" :data="configList">
          <el-table-column align="center" label="名称" prop="name" />
          <el-table-column align="center" label="服务商" prop="provider" width="120" />
          <el-table-column align="center" label="模型" prop="model" min-width="180" />
          <el-table-column align="center" label="API Key" prop="apiKey" min-width="140" />
          <el-table-column align="center" label="默认" prop="defaultFlag" width="80">
            <template #default="{ row }">
              <el-tag v-if="row.defaultFlag" type="success">默认</el-tag>
              <span v-else>-</span>
            </template>
          </el-table-column>
          <el-table-column align="center" label="状态" prop="status" width="100">
            <template #default="{ row }">
              <dict-tag :type="DICT_TYPE.COMMON_STATUS" :value="row.status" />
            </template>
          </el-table-column>
          <el-table-column align="center" label="操作" width="260">
            <template #default="{ row }">
              <el-button
                v-if="$hasPermi(['system:llm-config:test'])"
                link
                type="primary"
                @click="handleTestConfig(row)"
              >
                测试
              </el-button>
              <el-button
                v-if="$hasPermi(['system:llm-config:reveal'])"
                link
                type="primary"
                @click="handleCopyApiKey(row)"
              >
                复制密钥
              </el-button>
              <el-button
                v-if="$hasPermi(['system:llm-config:update'])"
                link
                type="primary"
                @click="openConfigForm('update', row.id)"
              >
                编辑
              </el-button>
              <el-button
                v-if="$hasPermi(['system:llm-config:delete'])"
                link
                type="danger"
                @click="handleDeleteConfig(row.id)"
              >
                删除
              </el-button>
            </template>
          </el-table-column>
        </el-table>
        <Pagination
          v-model:limit="configQueryParams.pageSize"
          v-model:page="configQueryParams.pageNo"
          :total="configTotal"
          @pagination="getConfigList"
        />
      </ContentWrap>
    </el-tab-pane>

    <el-tab-pane label="提示词配置" name="prompt">
      <ContentWrap>
        <el-form ref="promptQueryFormRef" :inline="true" :model="promptQueryParams" class="-mb-15px">
          <el-form-item label="编码" prop="code">
            <el-input
              v-model="promptQueryParams.code"
              class="!w-220px"
              clearable
              placeholder="请输入编码"
              @keyup.enter="handlePromptQuery"
            />
          </el-form-item>
          <el-form-item label="名称" prop="name">
            <el-input
              v-model="promptQueryParams.name"
              class="!w-220px"
              clearable
              placeholder="请输入名称"
              @keyup.enter="handlePromptQuery"
            />
          </el-form-item>
          <el-form-item>
            <el-button @click="handlePromptQuery"><Icon class="mr-5px" icon="ep:search" />搜索</el-button>
            <el-button @click="resetPromptQuery"><Icon class="mr-5px" icon="ep:refresh" />重置</el-button>
            <el-button
              v-if="$hasPermi(['system:llm-prompt:create'])"
              plain
              type="primary"
              @click="openPromptForm('create')"
            >
              <Icon class="mr-5px" icon="ep:plus" />新增
            </el-button>
          </el-form-item>
        </el-form>
      </ContentWrap>

      <ContentWrap>
        <el-table v-loading="promptLoading" :data="promptList">
          <el-table-column align="center" label="编码" prop="code" width="180" />
          <el-table-column align="center" label="名称" prop="name" width="180" />
          <el-table-column label="系统提示词" prop="systemPrompt" show-overflow-tooltip />
          <el-table-column label="用户提示词模板" prop="userPromptTemplate" show-overflow-tooltip />
          <el-table-column align="center" label="状态" prop="status" width="100">
            <template #default="{ row }">
              <dict-tag :type="DICT_TYPE.COMMON_STATUS" :value="row.status" />
            </template>
          </el-table-column>
          <el-table-column align="center" label="操作" width="150">
            <template #default="{ row }">
              <el-button
                v-if="$hasPermi(['system:llm-prompt:update'])"
                link
                type="primary"
                @click="openPromptForm('update', row.id)"
              >
                编辑
              </el-button>
              <el-button
                v-if="$hasPermi(['system:llm-prompt:delete'])"
                link
                type="danger"
                @click="handleDeletePrompt(row.id)"
              >
                删除
              </el-button>
            </template>
          </el-table-column>
        </el-table>
        <Pagination
          v-model:limit="promptQueryParams.pageSize"
          v-model:page="promptQueryParams.pageNo"
          :total="promptTotal"
          @pagination="getPromptList"
        />
      </ContentWrap>
    </el-tab-pane>
  </el-tabs>

  <Dialog v-model="configFormVisible" :title="configFormTitle" width="720">
    <el-form
      ref="configFormRef"
      v-loading="configFormLoading"
      :model="configFormData"
      :rules="configFormRules"
      label-width="100px"
    >
      <el-form-item label="名称" prop="name">
        <el-input v-model="configFormData.name" placeholder="请输入名称" />
      </el-form-item>
      <el-form-item label="服务商" prop="provider">
        <el-select v-model="configFormData.provider" placeholder="请选择服务商" @change="handleProviderChange">
          <el-option
            v-for="item in providerOptions"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="接口地址" prop="baseUrl">
        <el-input v-model="configFormData.baseUrl" placeholder="请输入接口地址" />
      </el-form-item>
      <el-form-item label="API Key" prop="apiKey">
        <el-input v-model="configFormData.apiKey" placeholder="请输入 API Key" show-password />
      </el-form-item>
      <el-form-item label="模型" prop="model">
        <el-input v-model="configFormData.model" placeholder="请输入模型" />
      </el-form-item>
      <el-form-item label="温度">
        <el-input-number v-model="configFormData.temperature" :max="2" :min="0" :precision="2" />
      </el-form-item>
      <el-form-item label="最大Token">
        <el-input-number v-model="configFormData.maxTokens" :min="1" />
      </el-form-item>
      <el-form-item label="超时毫秒">
        <el-input-number v-model="configFormData.timeoutMs" :min="1000" />
      </el-form-item>
      <el-form-item label="状态" prop="status">
        <el-radio-group v-model="configFormData.status">
          <el-radio
            v-for="dict in getIntDictOptions(DICT_TYPE.COMMON_STATUS)"
            :key="dict.value"
            :label="dict.value"
          >
            {{ dict.label }}
          </el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="默认">
        <el-switch v-model="configFormData.defaultFlag" />
      </el-form-item>
      <el-form-item label="排序">
        <el-input-number v-model="configFormData.sort" :min="0" />
      </el-form-item>
      <el-form-item label="备注">
        <el-input v-model="configFormData.remark" :rows="2" type="textarea" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="configFormLoading" type="primary" @click="submitConfigForm">确 定</el-button>
      <el-button @click="configFormVisible = false">取 消</el-button>
    </template>
  </Dialog>

  <Dialog v-model="promptFormVisible" :title="promptFormTitle" width="860">
    <el-form
      ref="promptFormRef"
      v-loading="promptFormLoading"
      :model="promptFormData"
      :rules="promptFormRules"
      label-width="120px"
    >
      <el-form-item label="编码" prop="code">
        <el-input v-model="promptFormData.code" placeholder="请输入编码" />
      </el-form-item>
      <el-form-item label="名称" prop="name">
        <el-input v-model="promptFormData.name" placeholder="请输入名称" />
      </el-form-item>
      <el-form-item label="系统提示词" prop="systemPrompt">
        <el-input v-model="promptFormData.systemPrompt" :rows="5" type="textarea" />
      </el-form-item>
      <el-form-item label="用户提示词模板" prop="userPromptTemplate">
        <el-input v-model="promptFormData.userPromptTemplate" :rows="7" type="textarea" />
      </el-form-item>
      <el-form-item label="状态" prop="status">
        <el-radio-group v-model="promptFormData.status">
          <el-radio
            v-for="dict in getIntDictOptions(DICT_TYPE.COMMON_STATUS)"
            :key="dict.value"
            :label="dict.value"
          >
            {{ dict.label }}
          </el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="备注">
        <el-input v-model="promptFormData.remark" :rows="2" type="textarea" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="promptFormLoading" type="primary" @click="submitPromptForm">确 定</el-button>
      <el-button @click="promptFormVisible = false">取 消</el-button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">


import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { LlmService } from '@zjarlin/system-llm-ui/shared'
import { CommonStatusEnum } from '@zjarlin/ui-foundation/enum/constants'
import { DICT_TYPE, getIntDictOptions } from '@zjarlin/system-dict-ui/dict'
import type { LlmConfigVO, LlmPromptVO } from '@zjarlin/system-llm-ui/shared'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const llm = useService(LlmService)

defineOptions({ name: 'SystemLlmConfig' })

const message = useMessage()
const { t } = useI18n()
const activeTab = ref('config')
const providerOptions = [
  { label: 'OpenAI', value: 'OPENAI' },
  { label: 'Anthropic', value: 'ANTHROPIC' }
] as const

const configLoading = ref(false)
const configTotal = ref(0)
const configList = ref<LlmConfigVO[]>([])
const configQueryFormRef = ref()
const configQueryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  name: '',
  provider: undefined,
  status: undefined
})

const getConfigList = async () => {
  configLoading.value = true
  try {
    const data = await llm.config.getPage(configQueryParams)
    configList.value = data.list
    configTotal.value = data.total
  } finally {
    configLoading.value = false
  }
}

const handleConfigQuery = () => {
  configQueryParams.pageNo = 1
  getConfigList()
}

const resetConfigQuery = () => {
  configQueryFormRef.value?.resetFields()
  handleConfigQuery()
}

const configFormVisible = ref(false)
const configFormLoading = ref(false)
const configFormTitle = ref('')
const configFormType = ref<'create' | 'update'>('create')
const configFormRef = ref()
const configFormData = ref<LlmConfigVO>({
  name: '',
  provider: 'OPENAI',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: '',
  status: CommonStatusEnum.ENABLE,
  defaultFlag: false,
  sort: 0,
  timeoutMs: 30000,
  temperature: 0.2,
  maxTokens: 1000
})
const configFormRules = reactive({
  name: [{ required: true, message: '名称不能为空', trigger: 'blur' }],
  provider: [{ required: true, message: '服务商不能为空', trigger: 'change' }],
  apiKey: [{ required: true, message: 'API Key 不能为空', trigger: 'blur' }],
  model: [{ required: true, message: '模型不能为空', trigger: 'blur' }],
  status: [{ required: true, message: '状态不能为空', trigger: 'change' }]
})

const openConfigForm = async (type: 'create' | 'update', id?: number) => {
  configFormVisible.value = true
  configFormTitle.value = t('action.' + type)
  configFormType.value = type
  resetConfigForm()
  if (id) {
    configFormLoading.value = true
    try {
      configFormData.value = await llm.config.get(id)
    } finally {
      configFormLoading.value = false
    }
  }
}

const resetConfigForm = () => {
  configFormData.value = {
    name: '',
    provider: 'OPENAI',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: '',
    status: CommonStatusEnum.ENABLE,
    defaultFlag: false,
    sort: 0,
    timeoutMs: 30000,
    temperature: 0.2,
    maxTokens: 1000
  }
  configFormRef.value?.resetFields()
}

const handleProviderChange = () => {
  if (configFormData.value.provider === 'OPENAI') {
    configFormData.value.baseUrl = 'https://api.openai.com/v1'
  } else {
    configFormData.value.baseUrl = 'https://api.anthropic.com'
  }
}

const submitConfigForm = async () => {
  await configFormRef.value.validate()
  configFormLoading.value = true
  try {
    if (configFormType.value === 'create') {
      await llm.config.create(configFormData.value)
      message.success(t('common.createSuccess'))
    } else {
      await llm.config.update(configFormData.value)
      message.success(t('common.updateSuccess'))
    }
    configFormVisible.value = false
    await getConfigList()
  } finally {
    configFormLoading.value = false
  }
}

const handleDeleteConfig = async (id: number) => {
  try {
    await message.delConfirm()
    await llm.config.delete(id)
    message.success(t('common.delSuccess'))
    await getConfigList()
  } catch {}
}

const handleTestConfig = async (row: LlmConfigVO) => {
  await llm.config.test({ id: row.id })
  message.success('测试通过')
}

const handleCopyApiKey = async (row: LlmConfigVO) => {
  await message.confirm('确定复制该配置的 API Key？')
  const apiKey = await llm.config.revealApiKey(row.id!)
  await navigator.clipboard.writeText(apiKey)
  message.success('已复制')
}

const promptLoading = ref(false)
const promptTotal = ref(0)
const promptList = ref<LlmPromptVO[]>([])
const promptQueryFormRef = ref()
const promptQueryParams = reactive({
  pageNo: 1,
  pageSize: 10,
  code: '',
  name: ''
})

const getPromptList = async () => {
  promptLoading.value = true
  try {
    const data = await llm.prompt.getPage(promptQueryParams)
    promptList.value = data.list
    promptTotal.value = data.total
  } finally {
    promptLoading.value = false
  }
}

const handlePromptQuery = () => {
  promptQueryParams.pageNo = 1
  getPromptList()
}

const resetPromptQuery = () => {
  promptQueryFormRef.value?.resetFields()
  handlePromptQuery()
}

const promptFormVisible = ref(false)
const promptFormLoading = ref(false)
const promptFormTitle = ref('')
const promptFormType = ref<'create' | 'update'>('create')
const promptFormRef = ref()
const promptFormData = ref<LlmPromptVO>({
  code: '',
  name: '',
  systemPrompt: '',
  userPromptTemplate: '',
  status: CommonStatusEnum.ENABLE,
  remark: ''
})
const promptFormRules = reactive({
  code: [{ required: true, message: '编码不能为空', trigger: 'blur' }],
  name: [{ required: true, message: '名称不能为空', trigger: 'blur' }],
  systemPrompt: [{ required: true, message: '系统提示词不能为空', trigger: 'blur' }],
  userPromptTemplate: [{ required: true, message: '用户提示词模板不能为空', trigger: 'blur' }],
  status: [{ required: true, message: '状态不能为空', trigger: 'change' }]
})

const openPromptForm = async (type: 'create' | 'update', id?: number) => {
  promptFormVisible.value = true
  promptFormTitle.value = t('action.' + type)
  promptFormType.value = type
  resetPromptForm()
  if (id) {
    promptFormLoading.value = true
    try {
      promptFormData.value = await llm.prompt.get(id)
    } finally {
      promptFormLoading.value = false
    }
  }
}

const resetPromptForm = () => {
  promptFormData.value = {
    code: '',
    name: '',
    systemPrompt: '',
    userPromptTemplate: '',
    status: CommonStatusEnum.ENABLE,
    remark: ''
  }
  promptFormRef.value?.resetFields()
}

const submitPromptForm = async () => {
  await promptFormRef.value.validate()
  promptFormLoading.value = true
  try {
    if (promptFormType.value === 'create') {
      await llm.prompt.create(promptFormData.value)
      message.success(t('common.createSuccess'))
    } else {
      await llm.prompt.update(promptFormData.value)
      message.success(t('common.updateSuccess'))
    }
    promptFormVisible.value = false
    await getPromptList()
  } finally {
    promptFormLoading.value = false
  }
}

const handleDeletePrompt = async (id: number) => {
  try {
    await message.delConfirm()
    await llm.prompt.delete(id)
    message.success(t('common.delSuccess'))
    await getPromptList()
  } catch {}
}

onMounted(() => {
  getConfigList()
  getPromptList()
})
</script>
