<template>
  <Dialog v-model="visible" :title="title" width="760px">
    <UiForm ref="formRef" v-loading="loading" :model="formData" :rules="rules" label-width="110px">
      <UiFormItem label="配置名称" prop="name">
        <UiInput
          v-model="formData.name"
          maxlength="100"
          placeholder="请输入配置名称"
          show-word-limit
        />
      </UiFormItem>
      <UiRow :gutter="16">
        <UiCol :span="12">
          <UiFormItem label="告警级别" prop="level">
            <UiSelect v-model="formData.level" class="w-100%" placeholder="请选择告警级别">
              <UiOption
                v-for="dict in getIntDictOptions(DICT_TYPE.IOT_ALERT_LEVEL)"
                :key="dict.value"
                :label="dict.label"
                :value="dict.value"
              />
            </UiSelect>
          </UiFormItem>
        </UiCol>
        <UiCol :span="12">
          <UiFormItem label="状态" prop="status">
            <!-- 与 common_status 字典一致：1=开启/启用，0=关闭/停用 -->
            <UiRadioGroup v-model="formData.status">
              <UiRadioButton :value="1">启用</UiRadioButton>
              <UiRadioButton :value="0">停用</UiRadioButton>
            </UiRadioGroup>
          </UiFormItem>
        </UiCol>
      </UiRow>
      <UiFormItem label="关联规则" prop="sceneRuleIds">
        <UiSelect
          v-model="formData.sceneRuleIds"
          :loading="ruleLoading"
          :remote-method="searchRules"
          class="w-100%"
          filterable
          multiple
          remote
          reserve-keyword
          placeholder="请选择场景联动规则（规则引擎）"
        >
          <UiOption
            v-for="rule in allRuleOptions"
            :key="rule.id"
            :label="formatRuleLabel(rule)"
            :value="rule.id"
          />
        </UiSelect>
      </UiFormItem>
      <UiFormItem label="接收人" prop="pushRecipientIds">
        <UiSelect
          v-model="formData.pushRecipientIds"
          class="w-100%"
          filterable
          multiple
          placeholder="请选择接收人（在告警接收人中维护）"
        >
          <UiOption
            v-for="recipient in recipients"
            :key="recipient.id"
            :label="formatRecipientLabel(recipient)"
            :value="recipient.id"
          />
        </UiSelect>
      </UiFormItem>
      <AlertReceiveTypes
        v-model:receive-types="formData.receiveTypes"
        v-model:sms-template-code="formData.smsTemplateCode"
        v-model:mail-template-code="formData.mailTemplateCode"
        v-model:notify-template-code="formData.notifyTemplateCode"
        :sms-templates="smsTemplates"
        :mail-templates="mailTemplates"
        :notify-templates="notifyTemplates"
      />
      <UiFormItem label="配置描述" prop="description">
        <UiInput
          v-model="formData.description"
          maxlength="500"
          placeholder="请输入配置描述"
          show-word-limit
          type="textarea"
        />
      </UiFormItem>
    </UiForm>
    <template #footer>
      <UiButton @click="visible = false">取消</UiButton>
      <UiButton :loading="loading" type="primary" @click="submit">确定</UiButton>
    </template>
  </Dialog>
</template>
<script setup lang="ts">
import { UiForm, UiFormItem, UiInput, UiRow, UiCol, UiSelect, UiOption, UiRadioGroup, UiRadioButton, UiButton, type FormRules } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import {
  AlertConfigService,
  PushRecipientService,
  RuleOptionService,
  SceneRuleService,
  formatRuleLabel,
  type AlertConfig,
  type AlertConfigFormData,
  type PushRecipient,
  type RuleOption,
  type SceneRule,
  type TemplateOption
} from '../../../../../shared/index.ts'
import type { EntityId } from '@zjarlin/grm-db-core'
import { DICT_TYPE, getIntDictOptions } from '@zjarlin/system-dict-ui/dict'
import { NotifyTemplateService, type NotifyTemplateVO } from '@zjarlin/system-message-ui/shared'
import { SmsTemplateService, type SmsTemplateVO } from '@zjarlin/system-sms-ui/shared'
import { RuntimeCrudService } from '@zjarlin/runtime-crud-ui/shared'
import AlertReceiveTypes from './AlertReceiveTypes.vue'
const notifyTemplate = useService(NotifyTemplateService)
const smsTemplate = useService(SmsTemplateService)
const configService = useService(AlertConfigService)
const runtimeCrud = useService(RuntimeCrudService)
const recipientService = useService(PushRecipientService)
const ruleOptionService = useService(RuleOptionService)
const sceneRuleService = useService(SceneRuleService)
const emit = defineEmits<{ success: [] }>()
const message = useMessage()
const visible = ref(false)
const loading = ref(false)
const type = ref<'create' | 'update'>('create')
const formRef = ref()
const ruleOptions = ref<RuleOption[]>([])
const resolvedRules = ref<RuleOption[]>([])
const legacyRuleNames = ref<Record<string, string>>({})
const ruleLoading = ref(false)
const recipients = ref<PushRecipient[]>([])
const smsTemplates = ref<SmsTemplateVO[]>([])
/**
 * 邮件模板候选项。
 *
 * 邮件三张表已由运行期资源接管（`runtime_resource` 的 `mail_template`），原来的
 * `/system/mail-template/page` 在 TS 后端从未实现、前端页面包也已删除 —— 这个下拉
 * 直接读同一份元数据资源，不再需要一份独立的邮件模板契约。列值按运行期资源的
 * 长整型口径回来（`status` 是十进制字符串），所以启用态由后端按 `status` 过滤，
 * 这里只做「编码为空就丢弃」的最低限度收敛。
 */
const mailTemplates = ref<TemplateOption[]>([])
const MAIL_TEMPLATE_RESOURCE = 'mail_template'
const notifyTemplates = ref<NotifyTemplateVO[]>([])
const title = computed(() => (type.value === 'create' ? '新增告警配置' : '编辑告警配置'))
const emptyForm = (): AlertConfigFormData => ({
  name: '',
  description: '',
  status: 1,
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
// 「场景联动」菜单已指向规则引擎页，关联规则必须取同一份规则数据。
const searchRules = async (keyword?: string) => {
  ruleLoading.value = true
  try {
    ruleOptions.value = await ruleOptionService.list(keyword)
  } finally {
    ruleLoading.value = false
  }
}
// 历史配置里的规则编号来自旧场景联动表，回显名称时补一份旧表数据源。
const loadLegacyRuleNames = async () => {
  // 兜底必须是 `SceneRule[]`：`.catch(() => [])` 会推断出 `never[]`，把 `rules` 收窄成 `never[]`，
  // 后面 `rule.id` / `rule.name` 就成了「访问 never 的属性」而报错（类型检查此前没收这个包，没人发现）。
  const rules = await sceneRuleService.simpleList().catch((): SceneRule[] => [])
  legacyRuleNames.value = Object.fromEntries(
    rules.filter((rule) => Boolean(rule.id)).map((rule) => [String(rule.id), rule.name])
  )
}
// 下拉只以规则引擎规则为准；已关联但不在首屏列表里的规则按编号补查，
// 查不到的历史编号再用旧场景联动表补名称，最后才显示编号。
const allRuleOptions = computed<RuleOption[]>(() => {
  const merged = new Map<string, RuleOption>()
  for (const rule of [...ruleOptions.value, ...resolvedRules.value]) {
    merged.set(String(rule.id), rule)
  }
  for (const id of formData.value.sceneRuleIds.map(String)) {
    if (merged.has(id) || !legacyRuleNames.value[id]) continue
    merged.set(id, { id, name: legacyRuleNames.value[id] })
  }
  return [...merged.values()]
})
const loadSelectedRuleNames = async (ids: EntityId[]) => {
  const known = new Set([...ruleOptions.value, ...resolvedRules.value].map((rule) => String(rule.id)))
  const missing = ids.map(String).filter((id) => !known.has(id))
  if (missing.length === 0) return
  resolvedRules.value = [
    ...resolvedRules.value,
    ...Object.values(await ruleOptionService.resolve(missing))
  ]
}
const loadMailTemplates = async (): Promise<TemplateOption[]> => {
  const page = await runtimeCrud.page(MAIL_TEMPLATE_RESOURCE, {
    pageNo: 1,
    pageSize: 100,
    status: 1
  })
  return page.list.flatMap((row) => {
    const code = row.code === undefined || row.code === null ? '' : String(row.code)
    if (code.length === 0) return []
    const name = row.name === undefined || row.name === null ? '' : String(row.name)
    return [{ code, name: name.length === 0 ? undefined : name }]
  })
}
const loadTemplateOptions = async () => {
  const query = { pageNo: 1, pageSize: -1, status: 1 }
  const [sms, mail, notify] = await Promise.allSettled([
    smsTemplate.getSmsTemplatePage(query),
    loadMailTemplates(),
    notifyTemplate.getNotifyTemplatePage(query)
  ])
  smsTemplates.value = sms.status === 'fulfilled' ? (sms.value?.list ?? []) : []
  mailTemplates.value = mail.status === 'fulfilled' ? mail.value : []
  notifyTemplates.value = notify.status === 'fulfilled' ? (notify.value?.list ?? []) : []
}
const open = async (formType: 'create' | 'update', id?: EntityId) => {
  visible.value = true
  type.value = formType
  formData.value = emptyForm()
  resolvedRules.value = []
  formRef.value?.clearValidate()
  loading.value = true
  try {
    const [recipientList] = await Promise.all([
      recipientService.simpleList(),
      searchRules(),
      loadLegacyRuleNames()
    ])
    recipients.value = recipientList
    await loadTemplateOptions()
    if (id) {
      const config = await configService.get(id)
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
      await loadSelectedRuleNames(formData.value.sceneRuleIds)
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
  // 规则编号是雪花 id，转成 JS Number 会丢精度；保持字符串由后端按 Long 接收。
  sceneRuleIds: [...new Set(formData.value.sceneRuleIds.map(String))],
  pushRecipients: formData.value.pushRecipientIds.map((id) => ({ id }))
})
const submit = async () => {
  if (!(await formRef.value?.validate())) return
  loading.value = true
  try {
    const payload = toPayload()
    if (type.value === 'create') {
      await configService.create(payload)
      message.success('创建成功')
    } else {
      await configService.update(payload)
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
