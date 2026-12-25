<template>
  <Form ref="formRef" :labelWidth="200" :rules="rules" :schema="schema">
    <template #sex="form">
      <UiRadioGroup v-model="form['sex']">
        <UiRadio :value="1">{{ t('profile.user.man') }}</UiRadio>
        <UiRadio :value="2">{{ t('profile.user.woman') }}</UiRadio>
      </UiRadioGroup>
    </template>
  </Form>
  <div style="text-align: center">
    <XButton :title="t('common.save')" type="primary" @click="submit()" />
    <XButton :title="t('common.reset')" type="danger" @click="init()" />
  </div>
</template>
<script lang="ts" setup>
import { UiRadioGroup, UiRadio, XButton, type FormRules } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { UserProfileService } from '@zjarlin/system-user-ui/shared'
import type { FormExpose, FormSchema } from '@zjarlin/ui-foundation/types'
import type { UserProfileUpdateReqVO } from '@zjarlin/system-user-ui/shared'
import { accountState } from '@zjarlin/system-auth/account'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const profile = useService(UserProfileService)
defineOptions({ name: 'BasicInfo' })
const { t } = useI18n()
const message = useMessage() // 消息弹窗
// 定义事件
const emit = defineEmits<{
  (e: 'success'): void
}>()
// 表单校验
const rules = reactive<FormRules>({
  nickname: [{ required: true, message: t('profile.rules.nickname'), trigger: 'blur' }],
  email: [
    { required: true, message: t('profile.rules.mail'), trigger: 'blur' },
    {
      type: 'email',
      message: t('profile.rules.truemail'),
      trigger: ['blur', 'change']
    }
  ],
  mobile: [
    { required: true, message: t('profile.rules.phone'), trigger: 'blur' },
    {
      pattern: /^1[3|4|5|6|7|8|9][0-9]\d{8}$/,
      message: t('profile.rules.truephone'),
      trigger: 'blur'
    }
  ]
})
const schema = reactive<FormSchema[]>([
  {
    field: 'nickname',
    label: t('profile.user.nickname'),
    component: 'Input'
  },
  {
    field: 'mobile',
    label: t('profile.user.mobile'),
    component: 'Input'
  },
  {
    field: 'email',
    label: t('profile.user.email'),
    component: 'Input'
  },
  {
    field: 'sex',
    label: t('profile.user.sex'),
    component: 'InputNumber',
    value: 0
  }
])
const formRef = ref<FormExpose>() // 表单 Ref
const submit = () => {
  const currentForm = unref(formRef)
  const elForm = currentForm?.getElFormRef()
  if (!currentForm || !elForm) return
  elForm.validate(async (valid) => {
    if (valid) {
      const data = currentForm.formModel as UserProfileUpdateReqVO
      await profile.updateUserProfile(data)
      message.success(t('common.updateSuccess'))
      const updatedProfile = await init()
      if (accountState.profile && updatedProfile.nickname) {
        accountState.profile.nickname = updatedProfile.nickname
      }
      // 发送成功事件
      emit('success')
    }
  })
}
const init = async () => {
  const res = await profile.getUserProfile()
  unref(formRef)?.setValues(res)
  return res
}
onMounted(async () => {
  await init()
})
</script>
