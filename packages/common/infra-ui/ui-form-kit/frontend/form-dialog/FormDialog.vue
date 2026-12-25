import { useMessage } from '@zjarlin/ui-ports/host/message'
import { UiButton, UiForm } from '@zjarlin/ui-overlay'
<template>
  <Dialog v-model="visible" :title="title" :width="width" :scroll="scroll" :max-height="maxHeight">
    <Form
      ref="formRef"
      v-loading="loading"
      :rules="rules"
      :schema="schema"
      :label-width="labelWidth"
      :is-col="isCol"
    />
    <template #footer>
      <UiButton :disabled="loading" @click="visible = false">{{ t('common.cancel') }}</UiButton>
      <UiButton :disabled="loading" :loading="loading" type="primary" @click="submit">
        {{ t('common.ok') }}
      </UiButton>
    </template>
  </Dialog>
</template>

<script lang="ts" setup generic="T extends object = Record<string, unknown>">
import { UiButton } from '@zjarlin/ui-overlay'
import { computed, nextTick, ref } from 'vue'
import type { FormSchema, Recordable } from '@zjarlin/ui-foundation/types/schema'

import { useI18n } from '@zjarlin/i18n/host'
// 只走表单域的入口，不穿透到 `../form/src/Form.vue`：`FormDialog` 是「弹窗 + 表单」的
// 组合件，与表单域之间是**包际**关系（`@zjarlin/ui-form-kit/form` 的那几个导出），
// 而不是「同一个目录里的两个文件」。
import { Form, type FormExpose } from '../form'
import Dialog from '@zjarlin/ui-overlay/dialog'
import type { FormDialogExpose, FormDialogMode } from './types'

/**
 * schema 驱动的「弹窗 + 表单 + 校验 + 提交」容器。
 *
 * 这一层只负责**弹窗生命周期**：打开、回填、校验、按模式调用 create/update、关闭、发 success。
 * 字段定义仍来自 `FormSchema[]`（通常由 `useCrudSchemas` 从 `CrudSchema[]` 摊平），
 * 因此它不认识任何业务字段，也不理解 VO 结构；`T` 由传入的 `load`/`create`/`update` 推出来。
 *
 * 之所以值得单独成立：邮件账号、字典、短信渠道、OAuth 客户端等页面都在手抄同一段
 * `dialogVisible / dialogTitle / formType / formLoading + open() + submitForm()`，
 * 抄错一处就是「新增时残留上次的值」或「修改时没回填」。这里把这些不变量固定下来。
 */
const props = withDefaults(
  defineProps<{
    /** 表单字段定义（`Form` 的 schema）。 */
    schema: FormSchema[]
    /** 表单校验规则（`UiForm` 的 rules）。 */
    rules?: Record<string, unknown>
    /** 修改态按 id 取详情；返回值直接回填到表单。 */
    load?: (id: number) => Promise<T> | T
    /** 新增提交。 */
    create?: (data: T) => Promise<unknown> | unknown
    /** 修改提交。 */
    update?: (data: T) => Promise<unknown> | unknown
    /** 提交成功提示；不给则按模式取 `common.createSuccess` / `common.updateSuccess`。 */
    successMessage?: string
    /** 弹窗标题；不给则按模式取 `action.create` / `action.update`。 */
    title?: string
    width?: string | number
    labelWidth?: string | number
    isCol?: boolean
    scroll?: boolean
    maxHeight?: string | number
    /** 回填前的裁剪：详情里多余的字段不进表单，避免把只读字段一起提交。 */
    normalize?: (detail: T) => Recordable
    /** 提交前的裁剪：去掉空串、补齐派生字段等项目专属处理。 */
    toPayload?: (data: T) => object
  }>(),
  {
    rules: () => ({}),
    width: '40%',
    labelWidth: 'auto',
    isCol: false,
    scroll: false,
    maxHeight: '400px'
  }
)

const emit = defineEmits<{ success: [] }>()
const { t } = useI18n()
const message = useMessage()

const visible = ref(false)
const loading = ref(false)
const mode = ref<FormDialogMode>('create')
const formRef = ref<FormExpose>()

const title = computed(() => props.title || t('action.' + mode.value))

/**
 * 回填：先按 schema 整体清空再写详情，最后清掉上一次的校验态。
 *
 * 「清校验态」不是可选项：`UiForm` 的 error 状态挂在字段上，不随 `setValues` 复位。
 * 少了这一步，上一次「必填为空」的红色提示会留在已经填好值的输入框下面，
 * 看起来像校验规则坏了。
 */
function reset(detail?: Recordable) {
  const form = formRef.value
  if (!form) return
  const empty: Recordable = {}
  for (const item of props.schema) {
    if (item.field && item.component !== 'Divider') empty[item.field] = item.value ?? ''
  }
  form.setValues(empty)
  if (detail) form.setValues(props.normalize ? props.normalize(detail as T) : detail)
  form.getElFormRef()?.clearValidate?.()
}

/** 打开弹窗。传入 `id` 时进入修改态并按它取详情。 */
async function open(next: FormDialogMode, id?: number) {
  // 修改态必须有 `id` 与 `load`：缺一个就退化成新增。
  // 否则用户以为在编辑，实际会把一份空表单 PUT 上去，覆盖掉原记录。
  const editable = next === 'update' && id !== undefined && props.load !== undefined
  mode.value = editable ? 'update' : next === 'update' ? 'create' : next
  visible.value = true
  // `Dialog` 是 `destroy-on-close`：关闭后表单实例真的被销毁，重新打开时
  // 要多等一帧 ref 才回来。少了这一帧，回填会静默丢失（弹窗开着、字段全空）。
  await nextTick()
  if (!formRef.value) await nextTick()
  if (editable) {
    loading.value = true
    try {
      reset((await props.load?.(id as number)) as unknown as Recordable)
    } finally {
      loading.value = false
    }
    return
  }
  reset()
}

/** 提交：校验 → 按模式调 create/update → 关闭 → 通知列表刷新。 */
async function submit() {
  const form = formRef.value
  if (!form) return
  const valid = await form
    .getElFormRef()
    ?.validate()
    .catch(() => false)
  if (!valid) return
  const handler = mode.value === 'create' ? props.create : props.update
  if (!handler) return
  loading.value = true
  try {
    const data = form.formModel as unknown as T
    await handler(props.toPayload ? (props.toPayload(data) as T) : data)
    message.success(
      props.successMessage ||
        t(mode.value === 'create' ? 'common.createSuccess' : 'common.updateSuccess')
    )
    visible.value = false
    emit('success')
  } finally {
    loading.value = false
  }
}

defineExpose({
  open,
  /** 只读快照：外部只需要知道「现在开着没有」，改可见性走 `open` / 取消按钮。 */
  get visible() {
    return visible.value
  }
} as FormDialogExpose)
</script>
