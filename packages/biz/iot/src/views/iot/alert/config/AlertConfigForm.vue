<template>
  <Dialog v-model="visible" :title="title" width="760px">
    <el-form ref="formRef" v-loading="loading" :model="formData" :rules="rules" label-width="110px">
      <el-form-item label="配置名称" prop="name">
        <el-input
          v-model="formData.name"
          maxlength="100"
          placeholder="请输入配置名称"
          show-word-limit
        />
      </el-form-item>
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="告警级别" prop="level">
            <el-select v-model="formData.level" class="w-100%" placeholder="请选择告警级别">
              <el-option
                v-for="dict in getIntDictOptions(DICT_TYPE.IOT_ALERT_LEVEL)"
                :key="dict.value"
                :label="dict.label"
                :value="dict.value"
              />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="状态" prop="status">
            <el-radio-group v-model="formData.status">
              <el-radio-button :value="0">启用</el-radio-button>
              <el-radio-button :value="1">停用</el-radio-button>
            </el-radio-group>
          </el-form-item>
        </el-col>
      </el-row>
      <el-form-item label="关联规则" prop="sceneRuleIds">
        <el-select
          v-model="formData.sceneRuleIds"
          class="w-100%"
          filterable
          multiple
          placeholder="请选择场景联动规则"
        >
          <el-option
            v-for="rule in sceneRules"
            :key="rule.id"
            :label="rule.name"
            :value="rule.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="接收人" prop="pushRecipientIds">
        <el-select
          v-model="formData.pushRecipientIds"
          class="w-100%"
          filterable
          multiple
          placeholder="请选择接收人（在告警接收人中维护）"
        >
          <el-option
            v-for="recipient in recipients"
            :key="recipient.id"
            :label="formatRecipientLabel(recipient)"
            :value="recipient.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="接收方式" prop="receiveTypes">
        <el-checkbox-group v-model="formData.receiveTypes">
          <el-checkbox
            v-for="dict in getIntDictOptions(DICT_TYPE.IOT_ALERT_RECEIVE_TYPE)"
            :key="dict.value"
            :label="dict.label"
            :value="dict.value"
            border
          />
        </el-checkbox-group>
      </el-form-item>
      <el-form-item
        v-if="formData.receiveTypes.includes(1)"
        label="短信模板"
        prop="smsTemplateCode"
      >
        <el-select
          v-model="formData.smsTemplateCode"
          class="w-100%"
          clearable
          filterable
          no-data-text="暂无启用的短信模板"
          placeholder="请选择短信模板"
        >
          <el-option
            v-for="template in smsTemplates"
            :key="template.code"
            :label="formatTemplateLabel(template)"
            :value="template.code"
          />
        </el-select>
      </el-form-item>
      <el-form-item
        v-if="formData.receiveTypes.includes(2)"
        label="邮件模板"
        prop="mailTemplateCode"
      >
        <el-select
          v-model="formData.mailTemplateCode"
          class="w-100%"
          clearable
          filterable
          no-data-text="暂无启用的邮件模板"
          placeholder="请选择邮件模板"
        >
          <el-option
            v-for="template in mailTemplates"
            :key="template.code"
            :label="formatTemplateLabel(template)"
            :value="template.code"
          />
        </el-select>
      </el-form-item>
      <el-form-item
        v-if="formData.receiveTypes.includes(3)"
        label="站内信模板"
        prop="notifyTemplateCode"
      >
        <el-select
          v-model="formData.notifyTemplateCode"
          class="w-100%"
          clearable
          filterable
          no-data-text="暂无启用的站内信模板"
          placeholder="请选择站内信模板"
        >
          <el-option
            v-for="template in notifyTemplates"
            :key="template.code"
            :label="formatTemplateLabel(template)"
            :value="template.code"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="配置描述" prop="description">
        <el-input
          v-model="formData.description"
          maxlength="500"
          placeholder="请输入配置描述"
          show-word-limit
          type="textarea"
        />
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button @click="visible = false">取消</el-button>
      <el-button :loading="loading" type="primary" @click="submit">确定</el-button>
    </template>
  </Dialog>
</template>

<script setup lang="ts">
import { AlertConfigApi } from '@iot/api/iot/alert/config'
import type { AlertConfig } from '@iot/api/iot/alert/config'
import { PushRecipientApi } from '@iot/api/iot/push-recipient'
import type { PushRecipient } from '@iot/api/iot/push-recipient'
import { SceneRuleApi } from '@iot/api/iot/rule/scene'
import type { EntityId, SceneRule } from '@iot/api/iot/rule/scene'
import { DICT_TYPE, getIntDictOptions } from '@ui-kit/host'
import { getMailTemplatePage, type MailTemplateVO } from '@zjarlin/system-api/system/mail/template'
import { getNotifyTemplatePage, type NotifyTemplateVO } from '@zjarlin/system-api/system/notify/template'
import { getSmsTemplatePage, type SmsTemplateVO } from '@zjarlin/system-api/system/sms/smsTemplate'
import type { FormRules } from 'element-plus'

interface AlertConfigFormData {
  id?: EntityId
  name: string
  description?: string
  level?: number
  status: number
  receiveTypes: number[]
  smsTemplateCode?: string
  mailTemplateCode?: string
  notifyTemplateCode?: string
  sceneRuleIds: EntityId[]
  pushRecipientIds: EntityId[]
}

const emit = defineEmits<{ success: [] }>()
const message = useMessage()
const visible = ref(false)
const loading = ref(false)
const type = ref<'create' | 'update'>('create')
const formRef = ref()
const sceneRules = ref<Array<SceneRule & { id: EntityId }>>([])
const recipients = ref<PushRecipient[]>([])
const smsTemplates = ref<SmsTemplateVO[]>([])
const mailTemplates = ref<MailTemplateVO[]>([])
const notifyTemplates = ref<NotifyTemplateVO[]>([])
const title = computed(() => (type.value === 'create' ? '新增告警配置' : '编辑告警配置'))
const emptyForm = (): AlertConfigFormData => ({
  name: '',
  description: '',
  status: 0,
  receiveTypes: [],
  sceneRuleIds: [],
  pushRecipientIds: []
})
const formData = ref<AlertConfigFormData>(emptyForm())
const rules: FormRules = {
  name: [{ required: true, message: '请输入配置名称', trigger: 'blur' }],
  level: [{ required: true, message: '请选择告警级别', trigger: 'change' }],
  status: [{ required: true, message: '请选择状态', trigger: 'change' }],
  receiveTypes: [
    { required: true, type: 'array', min: 1, message: '请选择接收方式', trigger: 'change' }
  ],
  sceneRuleIds: [
    { required: true, type: 'array', min: 1, message: '请选择关联规则', trigger: 'change' }
  ],
  pushRecipientIds: [
    { required: true, type: 'array', min: 1, message: '请选择接收人', trigger: 'change' }
  ]
}

const formatRecipientLabel = (r: PushRecipient): string => {
  const contact = [r.mobile, r.email].filter(Boolean).join(' / ')
  return contact ? `${r.name}（${contact}）` : r.name
}

interface TemplateOption {
  code: string
  name?: string
}

const formatTemplateLabel = (template: TemplateOption): string =>
  template.name && template.name !== template.code
    ? `${template.name}（${template.code}）`
    : template.code

const loadTemplateOptions = async () => {
  const query = { pageNo: 1, pageSize: -1, status: 1 }
  const [sms, mail, notify] = await Promise.allSettled([
    getSmsTemplatePage(query),
    getMailTemplatePage(query),
    getNotifyTemplatePage(query)
  ])
  smsTemplates.value = sms.status === 'fulfilled' ? (sms.value?.list ?? []) : []
  mailTemplates.value = mail.status === 'fulfilled' ? (mail.value?.list ?? []) : []
  notifyTemplates.value = notify.status === 'fulfilled' ? (notify.value?.list ?? []) : []
}

const open = async (formType: 'create' | 'update', id?: EntityId) => {
  visible.value = true
  type.value = formType
  formData.value = emptyForm()
  formRef.value?.clearValidate()
  loading.value = true
  try {
    const [ruleList, recipientList] = await Promise.all([
      SceneRuleApi.simpleList(),
      PushRecipientApi.simpleList()
    ])
    sceneRules.value = ruleList.filter((rule): rule is SceneRule & { id: EntityId } =>
      Boolean(rule.id)
    )
    recipients.value = recipientList
    await loadTemplateOptions()
    if (id) {
      const config = await AlertConfigApi.get(id)
      formData.value = {
        id: config.id,
        name: config.name,
        description: config.description,
        level: config.level,
        status: config.status,
        receiveTypes: config.receiveTypes,
        smsTemplateCode: config.smsTemplateCode,
        mailTemplateCode: config.mailTemplateCode,
        notifyTemplateCode: config.notifyTemplateCode,
        sceneRuleIds: config.sceneRuleIds ?? [],
        pushRecipientIds: config.pushRecipientIds ?? []
      }
    }
  } finally {
    loading.value = false
  }
}

const toPayload = (): AlertConfig => ({
  id: formData.value.id,
  name: formData.value.name,
  description: formData.value.description,
  level: formData.value.level!,
  status: formData.value.status,
  receiveTypes: formData.value.receiveTypes,
  smsTemplateCode: formData.value.receiveTypes.includes(1)
    ? formData.value.smsTemplateCode
    : undefined,
  mailTemplateCode: formData.value.receiveTypes.includes(2)
    ? formData.value.mailTemplateCode
    : undefined,
  notifyTemplateCode: formData.value.receiveTypes.includes(3)
    ? formData.value.notifyTemplateCode
    : undefined,
  sceneRules: formData.value.sceneRuleIds.map((id) => ({ id })),
  pushRecipients: formData.value.pushRecipientIds.map((id) => ({ id }))
})

const submit = async () => {
  if (!(await formRef.value?.validate())) return
  loading.value = true
  try {
    const payload = toPayload()
    if (type.value === 'create') {
      await AlertConfigApi.create(payload)
      message.success('创建成功')
    } else {
      await AlertConfigApi.update(payload)
      message.success('修改成功')
    }
    visible.value = false
    emit('success')
  } finally {
    loading.value = false
  }
}

defineExpose({ open })
</script>
