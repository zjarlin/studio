<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle" width="800">
    <!--
      字段表来自契约（`/system/contract/form-option?modelCode=smsTemplate`）。
      `channelId` 在契约里只是一个整数列，选项来自**另一个接口**（短信渠道列表），
      所以用 `columnPatch` 把它补成下拉；`type` / `status` 的字典由契约自己的
      `dictionaryCode` 给出，不需要页面再写一份。
    -->
    <MetadataForm
      v-if="dialogVisible && option"
      ref="formRef"
      v-model="formData"
      :option="option"
      :column-patch="columnPatch"
      :mode="formType"
      :loading="formLoading"
    />
    <el-skeleton v-else :rows="4" animated />
    <template #footer>
      <el-button :disabled="formLoading" type="primary" @click="submitForm">确 定</el-button>
      <el-button @click="dialogVisible = false">取 消</el-button>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import { SmsChannelService, SmsTemplateService } from '@zjarlin/system-sms-ui/shared'
import MetadataForm from '@zjarlin/runtime-crud-ui/MetadataForm.vue'
import { ContractFormService } from '@zjarlin/runtime-crud-ui/shared'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { CommonStatusEnum } from '@zjarlin/ui-foundation/enum/constants'
import type { SmsChannelVO } from '@zjarlin/system-sms-ui/shared'
import type { SmsTemplateVO } from '@zjarlin/system-sms-ui/shared'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const smsTemplate = useService(SmsTemplateService)
const smsChannel = useService(SmsChannelService)
const contractForm = useService(ContractFormService)

defineOptions({ name: 'SystemSmsTemplateForm' })

const { t } = useI18n() // 国际化
const message = useMessage() // 消息弹窗

const dialogVisible = ref(false)
const dialogTitle = ref('')
const formLoading = ref(false)
const formType = ref<'create' | 'update'>('create')
const formRef = ref<InstanceType<typeof MetadataForm>>()

/** 表单模型 = 契约里可写的列；`id` / `createTime` / `channelCode` 由后端补。 */
type SmsTemplateFormModel = Omit<SmsTemplateVO, 'id' | 'createTime' | 'channelCode'> & {
  id?: SmsTemplateVO['id']
  createTime?: SmsTemplateVO['createTime']
  channelCode?: SmsTemplateVO['channelCode']
}
const emptyForm = (): SmsTemplateFormModel => ({
  id: undefined,
  type: undefined,
  status: CommonStatusEnum.ENABLE,
  code: '',
  name: '',
  content: '',
  remark: '',
  apiTemplateId: '',
  channelId: undefined
})
const formData = ref<SmsTemplateFormModel>(emptyForm())

/** 渠道列表：`channelId` 的下拉选项来自这里，不是契约。 */
const channels = ref<SmsChannelVO[]>([])

/** 契约投影 + 渠道下拉（`columnPatch` 只在列 `prop` 命中时生效）。 */
const option = ref<Record<string, unknown> | null>(null)
const ensureOption = async () => {
  if (option.value !== null) return
  const contract = await contractForm.formOption('smsTemplate')
  option.value = contract.option as Record<string, unknown>
}

const columnPatch = computed(() => {
  const dicData = channels.value.map((item) => ({ label: item.signature, value: item.id }))
  return {
    // 有选项时才把 `channelId` 改成下拉；否则保持契约给的整数输入框，至少能用。
    ...(dicData.length === 0 ? {} : { channelId: { type: 'select', dicData } }),
  }
})

/** 打开弹窗 */
const open = async (type: 'create' | 'update', id?: number) => {
  dialogVisible.value = true
  dialogTitle.value = t('action.' + type)
  formType.value = type
  formData.value = emptyForm()
  formLoading.value = true
  try {
    await ensureOption()
    // 渠道选项与记录本身并行拉，少一次串行等待。
    const [, record] = await Promise.all([
      channels.value.length > 0
        ? Promise.resolve()
        : smsChannel.getSimpleSmsChannelList().then((list) => { channels.value = list }),
      id === undefined ? Promise.resolve(undefined) : smsTemplate.getSmsTemplate(id),
    ])
    if (record !== undefined) {
      formData.value = record as unknown as SmsTemplateFormModel
    }
  } catch (error) {
    message.error(error instanceof Error ? error.message : '加载表单元数据失败')
    dialogVisible.value = false
  } finally {
    formLoading.value = false
  }
  await nextTick()
  formRef.value?.clearValidate()
}
defineExpose({ open })

/** 提交表单 */
const emit = defineEmits(['success'])
const submitForm = async () => {
  const valid = await formRef.value?.validate()
  if (valid !== true) return
  formLoading.value = true
  try {
    const data = formData.value as unknown as SmsTemplateVO
    if (formType.value === 'create') {
      await smsTemplate.createSmsTemplate(data)
      message.success(t('common.createSuccess'))
    } else {
      await smsTemplate.updateSmsTemplate(data)
      message.success(t('common.updateSuccess'))
    }
    dialogVisible.value = false
    emit('success')
  } finally {
    formLoading.value = false
  }
}
</script>
