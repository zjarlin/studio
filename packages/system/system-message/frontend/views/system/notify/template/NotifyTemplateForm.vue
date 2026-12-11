<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle">
    <!--
      字段表来自契约（`/system/contract/form-option?modelCode=notifyTemplate`）。
      契约与旧表单的差别都是**协议事实**：
        · 没有 `nickname`（发件人姓名）—— JVM `GET /system/notify-template/page`
          的响应键里没有它；
        · 没有 `type` —— 那是交付库里历史遗留的 NOT NULL 列，写侧固定落 0
          （见 `message-write.ts` 的 `legacyColumns`），契约里不暴露。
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
      <el-button @click="submitForm" type="primary" :disabled="formLoading">确 定</el-button>
      <el-button @click="dialogVisible = false">取 消</el-button>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import { NotifyTemplateService } from '@zjarlin/system-message-ui/shared'
import MetadataForm from '@zjarlin/runtime-crud-ui/MetadataForm.vue'
import { ContractFormService } from '@zjarlin/runtime-crud-ui/shared'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { CommonStatusEnum } from '@zjarlin/ui-foundation/enum/constants'
import type { NotifyTemplateVO } from '@zjarlin/system-message-ui/shared'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const notifyTemplate = useService(NotifyTemplateService)
const contractForm = useService(ContractFormService)

defineOptions({ name: 'SystemNotifyTemplateForm' })

const { t } = useI18n() // 国际化
const message = useMessage() // 消息弹窗

const dialogVisible = ref(false)
const dialogTitle = ref('')
const formLoading = ref(false)
const formType = ref<'create' | 'update'>('create')
const formRef = ref<InstanceType<typeof MetadataForm>>()

/**
 * 表单模型 = 契约里可写的列；`params` 不在表单上（模板参数是数组，由发送侧解析），
 * 但读回来的记录里带着它，提交时原样带回。
 */
interface NotifyTemplateFormModel {
  id?: number
  code: string
  name: string
  content: string
  status: number
  remark: string
  params?: unknown
}
const emptyForm = (): NotifyTemplateFormModel => ({
  id: undefined,
  code: '',
  name: '',
  content: '',
  status: CommonStatusEnum.ENABLE,
  remark: '',
})
const formData = ref<NotifyTemplateFormModel>(emptyForm())

/** 契约投影只取一次。 */
const option = ref<Record<string, unknown> | null>(null)
const ensureOption = async () => {
  if (option.value !== null) return
  const contract = await contractForm.formOption('notifyTemplate')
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
    if (id !== undefined) {
      formData.value = await notifyTemplate.getNotifyTemplate(id) as unknown as NotifyTemplateFormModel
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
    const data = formData.value as unknown as NotifyTemplateVO
    if (formType.value === 'create') {
      await notifyTemplate.createNotifyTemplate(data)
      message.success(t('common.createSuccess'))
    } else {
      await notifyTemplate.updateNotifyTemplate(data)
      message.success(t('common.updateSuccess'))
    }
    dialogVisible.value = false
    emit('success')
  } finally {
    formLoading.value = false
  }
}
</script>
