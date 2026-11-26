<template>
  <Drawer v-model="drawerVisible" :title="title">
    <el-form ref="formRef" :model="formData" :rules="formRules" v-loading="formLoading" label-position="top">
      <el-form-item label="姓名" prop="name" :label-width="formLabelWidth">
        <el-input v-model="formData.name" placeholder="请输入接收人姓名" maxlength="100" show-word-limit />
      </el-form-item>
      <el-form-item label="手机号码" prop="mobile" :label-width="formLabelWidth">
        <el-input v-model="formData.mobile" placeholder="选填，手机号或邮箱至少填写一项" maxlength="32" />
      </el-form-item>
      <el-form-item label="邮箱地址" prop="email" :label-width="formLabelWidth">
        <el-input v-model="formData.email" type="email" placeholder="选填，手机号或邮箱至少填写一项" maxlength="100" />
      </el-form-item>
      <el-form-item label="状态" prop="status" :label-width="formLabelWidth">
        <!-- 与 common_status 字典一致：1=开启/启用，0=关闭/停用 -->
        <el-radio-group v-model="formData.status">
          <el-radio-button :value="1">启用</el-radio-button>
          <el-radio-button :value="0">停用</el-radio-button>
        </el-radio-group>
      </el-form-item>
    </el-form>

    <template #footer>
      <el-button plain @click="drawerVisible = false">取 消</el-button>
      <el-button type="primary" :loading="formLoading" @click="submitForm">确 定</el-button>
    </template>
  </Drawer>
</template>

<script setup lang="ts">
import Drawer from '@ui-kit/components/drawer/Drawer.vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { PushRecipientService, type PushRecipient } from '../../../../../shared/index.ts'
import type { EntityId } from '@zjarlin/ui-foundation/types'
import type { FormInstance, FormRules } from 'element-plus'

const recipient = useService(PushRecipientService)
const message = useMessage()
const emit = defineEmits<{ success: [] }>()

const formLabelWidth = '120px'
const title = ref('新增接收人')
const formType = ref<'create' | 'update'>('create')
const drawerVisible = ref(false)
const formRef = ref<FormInstance>()
const formLoading = ref(false)
const editingId = ref<EntityId | undefined>(undefined)

const formData = ref<PushRecipient>({
  name: '',
  mobile: '',
  email: '',
  status: 1
})

/** 手机号或邮箱至少填一项 */
const validateContact = (_rule: any, _value: any, callback: any) => {
  const hasMobile = Boolean(formData.value.mobile?.trim())
  const hasEmail = Boolean(formData.value.email?.trim())
  if (!hasMobile && !hasEmail) {
    callback(new Error('手机号和邮箱至少填写一项'))
  } else {
    callback()
  }
}

const formRules = reactive<FormRules>({
  name: [{ required: true, message: '请输入接收人姓名', trigger: 'blur' }],
  mobile: [
    { validator: validateContact, trigger: ['blur', 'change'] },
    { pattern: /^1[3-9]\d{9}$/, message: '请输入正确的手机号码', trigger: 'blur' }
  ],
  email: [
    { validator: validateContact, trigger: ['blur', 'change'] },
    { type: 'email', message: '请输入正确的邮箱地址', trigger: ['blur', 'change'] }
  ]
})

const resetForm = () => {
  editingId.value = undefined
  formData.value = { name: '', mobile: '', email: '', status: 1 }
  formRef.value?.resetFields()
}

const open = async (type: 'create' | 'update', row?: PushRecipient) => {
  drawerVisible.value = true
  formType.value = type
  title.value = type === 'create' ? '新增接收人' : '编辑接收人'
  resetForm()
  if (type === 'update' && row) {
    formLoading.value = true
    try {
      editingId.value = row.id
      formData.value = { ...row }
    } finally {
      formLoading.value = false
    }
  }
}

defineExpose({ open })

const submitForm = async () => {
  if (!formRef.value) return
  const valid = await formRef.value.validate().catch(() => false)
  if (!valid) return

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
