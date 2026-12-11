<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle">
    <!--
      字段表来自契约（`/system/contract/form-option?modelCode=smsChannel`）：
      标签、顺序、必填、`common_status` 与 `system_sms_channel_code` 字典都由它给出。
      必填口径以 JVM 实测为准（`signature` / `code` / `status`），旧表单把 `apiKey`
      也标成必填，但后端并不拒绝缺它。
    -->
    <MetadataForm
      v-if="dialogVisible && option"
      ref="formRef"
      v-model="formData"
      :option="option"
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
import { SmsChannelService } from '@zjarlin/system-sms-ui/shared'
import MetadataForm from '@zjarlin/runtime-crud-ui/MetadataForm.vue'
import { ContractFormService } from '@zjarlin/runtime-crud-ui/shared'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import type { SmsChannelVO } from '@zjarlin/system-sms-ui/shared'
import { CommonStatusEnum } from '@zjarlin/ui-foundation/enum/constants'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const smsChannel = useService(SmsChannelService)
const contractForm = useService(ContractFormService)

defineOptions({ name: 'SystemSmsChannelForm' })

const { t } = useI18n() // 国际化
const message = useMessage() // 消息弹窗

const dialogVisible = ref(false)
const dialogTitle = ref('')
const formLoading = ref(false)
const formType = ref<'create' | 'update'>('create')
const formRef = ref<InstanceType<typeof MetadataForm>>()

/** 表单模型 = 契约里可写的列；`id` / `createTime` 在新建时没有。 */
type SmsChannelFormModel = Omit<SmsChannelVO, 'id' | 'createTime'> & {
  id?: SmsChannelVO['id']
  createTime?: SmsChannelVO['createTime']
}
const emptyForm = (): SmsChannelFormModel => ({
  id: undefined,
  signature: '',
  code: '',
  status: CommonStatusEnum.ENABLE,
  remark: '',
  apiKey: '',
  apiSecret: '',
  callbackUrl: ''
})
const formData = ref<SmsChannelFormModel>(emptyForm())

/** 契约投影只取一次；失败不缓存，下次打开还能重试。 */
const option = ref<Record<string, unknown> | null>(null)
const ensureOption = async () => {
  if (option.value !== null) return
  const contract = await contractForm.formOption('smsChannel')
  option.value = contract.option as Record<string, unknown>
}

/** 打开弹窗 */
const open = async (type: 'create' | 'update', id?: number) => {
  dialogVisible.value = true
  dialogTitle.value = t('action.' + type)
  formType.value = type
  formData.value = emptyForm()
  formLoading.value = true
  try {
    await ensureOption()
    if (id) {
      formData.value = await smsChannel.getSmsChannel(id) as unknown as SmsChannelFormModel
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
    const data = formData.value as unknown as SmsChannelVO
    if (formType.value === 'create') {
      await smsChannel.createSmsChannel(data)
      message.success(t('common.createSuccess'))
    } else {
      await smsChannel.updateSmsChannel(data)
      message.success(t('common.updateSuccess'))
    }
    dialogVisible.value = false
    emit('success')
  } finally {
    formLoading.value = false
  }
}
</script>
