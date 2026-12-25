<template>
  <Drawer v-model="drawerVisible" :title="title">
    <!--
      每次打开重新挂载（`v-if="drawerVisible"`）：Avue 对 option 是 deep watch，
      复用同一个实例时上一次打开的列状态（校验提示、禁用态）会跟着进来。
    -->
    <MetadataForm
      v-if="drawerVisible && option"
      ref="formRef"
      v-model="formData"
      :option="option"
      :mode="formType"
      :loading="formLoading"
    />
    <UiSkeleton v-else :rows="4" animated />
    <template #footer>
      <UiButton plain @click="drawerVisible = false">取 消</UiButton>
      <UiButton type="primary" :loading="formLoading" @click="submitForm">确 定</UiButton>
    </template>
  </Drawer>
</template>
<script setup lang="ts">
import { UiSkeleton, UiButton } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import Drawer from '@zjarlin/ui-overlay/drawer'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import MetadataForm from '@zjarlin/runtime-crud-ui/MetadataForm.vue'
import { ContractFormService } from '@zjarlin/runtime-crud-ui/shared'
import { DICT_TYPE, getIntDictOptions } from '@zjarlin/system-dict-ui/dict'
import { PushRecipientService, type PushRecipient } from '../../../../../shared/index.ts'
import type { EntityId } from '@zjarlin/grm-db-core'
import { recipientFormOptionOf } from './recipient-form-option.mjs'
const recipient = useService(PushRecipientService)
const contractForm = useService(ContractFormService)
const message = useMessage()
const emit = defineEmits<{ success: [] }>()
const title = ref('新增接收人')
const formType = ref<'create' | 'update'>('create')
const drawerVisible = ref(false)
const formLoading = ref(false)
const editingId = ref<EntityId | undefined>(undefined)
const formRef = ref<InstanceType<typeof MetadataForm>>()
const emptyForm = (): PushRecipient => ({ name: '', mobile: '', email: '', status: 1 })
const formData = ref<PushRecipient>(emptyForm())
/**
 * 契约投影只取一次：同一张表的字段不会在一次会话里变，而每次打开都拉一遍会让
 * 抽屉先闪一下骨架屏。失败时不缓存 —— 下次打开还能重试。
 */
const baseOption = ref<Awaited<ReturnType<ContractFormService['formOption']>>['option'] | null>(null)
const option = ref<Record<string, unknown> | null>(null)
/**
 * 从契约拿字段表，再叠加本页的业务语义（联系人至少一项、状态单选 + 字典）。
 *
 * 为什么不在这里兜底成一份手写 option：兜底会让契约故障（迁移没跑、模型码写错）
 * 表现成「页面正常、只是字段是旧的」，那正是这套改造要消灭的形态。加载失败就报错
 * 并关掉抽屉，让根因可见。
 */
const ensureOption = async () => {
  if (baseOption.value !== null) {
    return
  }
  const contract = await contractForm.formOption('iotPushRecipient')
  baseOption.value = contract.option
  option.value = {
    ...recipientFormOptionOf(contract.option, getIntDictOptions(DICT_TYPE.COMMON_STATUS)),
  }
}
const open = async (type: 'create' | 'update', row?: PushRecipient) => {
  formType.value = type
  title.value = type === 'create' ? '新增接收人' : '编辑接收人'
  editingId.value = type === 'update' ? row?.id : undefined
  formData.value = type === 'update' && row ? { ...emptyForm(), ...row } : emptyForm()
  drawerVisible.value = true
  formLoading.value = true
  try {
    await ensureOption()
  } catch (error) {
    message.error(error instanceof Error ? error.message : '加载表单元数据失败')
    drawerVisible.value = false
  } finally {
    formLoading.value = false
  }
  await nextTick()
  // 不调 `resetFields()`：Avue 会重置到挂载那一刻的初始值，跨次编辑会拿到上一条
  // 记录的字段。每次打开都换新 model，只在换完之后清一次上一轮的错误提示。
  formRef.value?.clearValidate()
}
defineExpose({ open })
const submitForm = async () => {
  const valid = await formRef.value?.validate()
  if (valid !== true) {
    return
  }
  formLoading.value = true
  try {
    const payload: PushRecipient = {
      ...formData.value,
      mobile: formData.value.mobile?.trim() || undefined,
      email: formData.value.email?.trim() || undefined
    }
    if (formType.value === 'create') {
      await recipient.create(payload)
      message.success('创建成功')
    } else {
      await recipient.update({ ...payload, id: editingId.value })
      message.success('修改成功')
    }
    drawerVisible.value = false
    emit('success')
  } finally {
    formLoading.value = false
  }
}
</script>
