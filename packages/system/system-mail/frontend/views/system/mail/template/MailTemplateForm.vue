<template>
  <FormDialog
    ref="dialogRef"
    :width="800"
    :scroll="true"
    :max-height="500"
    :schema="allSchemas.formSchema"
    :rules="rules"
    :load="mailTemplate.getMailTemplate"
    :create="mailTemplate.createMailTemplate"
    :update="mailTemplate.updateMailTemplate"
    @success="emit('success')"
  />
</template>
<script lang="ts" setup>
import { inject } from 'vue'

import FormDialog from '@ui-kit/components/FormDialog/FormDialog.vue'
import type { FormDialogExpose } from '@ui-kit/components/FormDialog/types'
import { resolveSystemServices } from '@ui-kit/system-services/services'
import { createAllSchemas, rules } from './template.data'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const { mailAccount, mailTemplate } = resolveSystemServices(inject)
const { allSchemas } = createAllSchemas(await mailAccount.getSimpleMailAccountList())

defineOptions({ name: 'SystemMailTemplateForm' })

const emit = defineEmits<{ success: [] }>() // 操作成功后的回调，用于列表刷新

/** 打开弹窗：`open('create')` 新增，`open('update', id)` 修改。 */
const dialogRef = ref<FormDialogExpose>()
const open = (type: 'create' | 'update', id?: number) => dialogRef.value?.open(type, id)
defineExpose({ open })
</script>
