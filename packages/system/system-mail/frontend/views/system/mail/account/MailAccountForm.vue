<template>
  <FormDialog
    ref="dialogRef"
    :schema="allSchemas.formSchema"
    :rules="rules"
    :load="mailAccount.getMailAccount"
    :create="mailAccount.createMailAccount"
    :update="mailAccount.updateMailAccount"
    @success="emit('success')"
  />
</template>
<script lang="ts" setup>
import { inject } from 'vue'

import FormDialog from '@ui-kit/components/FormDialog/FormDialog.vue'
import type { FormDialogExpose } from '@ui-kit/components/FormDialog/types'
import { resolveSystemServices } from '@ui-kit/system-services/services'
import { allSchemas, rules } from './account.data'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const { mailAccount } = resolveSystemServices(inject)

defineOptions({ name: 'SystemMailAccountForm' })

const emit = defineEmits<{ success: [] }>() // 操作成功后的回调，用于列表刷新

/** 弹窗只在 `open` 时拉详情；空表单不会被当成一次「修改」。 */
const dialogRef = ref<FormDialogExpose>()
const open = (type: 'create' | 'update', id?: number) => dialogRef.value?.open(type, id)
defineExpose({ open })
</script>
