<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle" width="900">
    <!--
      字段表来自契约（`/system/contract/form-option?modelCode=notice`）。
      两处由页面接管：
        · `content`  —— 富文本（契约只说是字符串），用 `#content` 接 `<Editor>`；
        · `roleIds`  —— 角色多选，选项来自角色接口，用 `columnPatch` 注入。
      契约里没有 `remark` 列（JVM 上建公告也 500），所以这里不再渲染它。
    -->
    <MetadataForm
      v-if="dialogVisible && option"
      ref="formRef"
      v-model="formData"
      :option="option"
      :column-patch="columnPatch"
      :mode="formType === 'detail' ? 'update' : formType"
      :loading="formLoading"
    >
      <template #content>
        <Editor v-model="formData.content" height="180px" :readonly="formType === 'detail'" />
      </template>
    </MetadataForm>
    <el-skeleton v-else :rows="8" animated />
    <template v-if="formType !== 'detail'" #footer>
      <el-button type="primary" @click="submitForm">确 定</el-button>
      <el-button @click="dialogVisible = false">取 消</el-button>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import { RoleService } from '@zjarlin/system-user-ui/shared'
import { NoticeService } from '@zjarlin/system-message-ui/shared'
import MetadataForm from '@zjarlin/runtime-crud-ui/MetadataForm.vue'
import { ContractFormService } from '@zjarlin/runtime-crud-ui/shared'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import type { RoleVO } from '@zjarlin/system-user-ui/shared'
import type { NoticeVO } from '@zjarlin/system-message-ui/shared'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const noticeService = useService(NoticeService)
const role = useService(RoleService)
const contractForm = useService(ContractFormService)

defineOptions({ name: 'SystemNoticeForm' })

const { t } = useI18n() // 国际化
const message = useMessage() // 消息弹窗

const dialogVisible = ref(false)
const dialogTitle = ref('')
const formLoading = ref(false)
const formType = ref<'create' | 'update' | 'detail'>('create')
const formRef = ref<InstanceType<typeof MetadataForm>>()

/**
 * 表单模型 = 契约里可写的列。
 *
 * 三个时间列的**空字符串必须删键**：后端把它们反序列化成 `LocalDateTime`，
 * `""` 直接 400（`Cannot deserialize value … from String ""`）。所以在 `submitForm`
 * 里统一裁一次，而不是在控件上想办法。
 */
type NoticeFormModel = Omit<NoticeVO, 'id'> & { id?: number }
const emptyForm = (): NoticeFormModel => ({
  id: undefined,
  title: '',
  // 与 `system_notice_type` 字典一致的字符串值
  messageType: 'announcement',
  // 新建默认草稿，发布动作单独触发
  publishStatus: '0',
  content: '',
  level: '0',
  publisherDept: '',
  publishedTime: '',
  roleIds: [],
})
const formData = ref<NoticeFormModel>(emptyForm())

/** 角色下拉的选项：来自角色接口，契约表达不了。 */
const roles = ref<RoleVO[]>([])
type ColumnPatch = Record<string, Record<string, unknown>>
const columnPatch = computed((): ColumnPatch => {
  if (roles.value.length === 0) return {} as ColumnPatch
  return {
    roleIds: {
      type: 'select',
      multiple: true,
      filterable: true,
      collapseTags: true,
      collapseTagsTooltip: true,
      clearable: true,
      dicData: roles.value.map((item) => ({ label: item.name, value: item.id })),
    },
  }
})

/** 契约投影只取一次。 */
const option = ref<Record<string, unknown> | null>(null)
const ensureOption = async () => {
  if (option.value !== null) return
  const contract = await contractForm.formOption('notice')
  option.value = contract.option as Record<string, unknown>
}

/** 打开弹窗 */
const open = async (type: 'create' | 'update' | 'detail', id?: number) => {
  dialogVisible.value = true
  dialogTitle.value = t('action.' + type)
  formType.value = type
  formData.value = emptyForm()
  formLoading.value = true
  try {
    await ensureOption()
    const [, record] = await Promise.all([
      loadRoles(),
      id === undefined ? Promise.resolve(undefined) : noticeService.getNotice(id),
    ])
    if (record !== undefined) {
      formData.value = toFormModel(record as unknown as NoticeVO)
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

const loadRoles = async () => {
  if (roles.value.length > 0) return
  roles.value = await role.getSimpleRoleList()
}

/** `get` 响应 → 表单模型：兼容历史数据（老记录可能只有 `type` / `status`）。 */
const toFormModel = (record: NoticeVO): NoticeFormModel => ({
  id: record.id,
  title: record.title ?? '',
  messageType: record.messageType ?? (record as unknown as { type?: string }).type ?? 'announcement',
  publishStatus: String(record.publishStatus ?? '0'),
  content: record.content ?? '',
  level: record.level === undefined || record.level === null ? '0' : String(record.level),
  publisherDept: record.publisherDept ?? '',
  publishedTime: (record.publishedTime ?? '') as string,
  roleIds: Array.isArray(record.roleIds) ? record.roleIds : [],
})

/**
 * 提交前裁掉空的时间列。
 *
 * 与旧表单逐字同口径：`publishedTime` / `startTime` / `endTime` 为空时整个键删掉，
 * 让后端按默认值处理；留下 `""` 会被 `LocalDateTime` 的反序列化挡成 400。
 */
const toSubmitPayload = (data: NoticeFormModel): NoticeFormModel => {
  const payload = { ...data }
  for (const key of ['publishedTime', 'startTime', 'endTime'] as const) {
    const value = payload[key]
    if (value === '' || value === undefined || value === null) {
      delete payload[key]
    }
  }
  return payload
}

/** 提交表单 */
const emit = defineEmits(['success'])
const submitForm = async () => {
  const valid = await formRef.value?.validate()
  if (valid !== true) return
  formLoading.value = true
  try {
    const data = toSubmitPayload(formData.value) as unknown as NoticeVO
    if (formType.value === 'create') {
      await noticeService.createNotice(data)
      message.success(t('common.createSuccess'))
    } else {
      await noticeService.updateNotice(data)
      message.success(t('common.updateSuccess'))
    }
    dialogVisible.value = false
    emit('success')
  } catch (error) {
    // 保存失败必须显式提示，避免用户以为已经保存成功
    message.error(error instanceof Error ? error.message : '保存失败')
  } finally {
    formLoading.value = false
  }
}
</script>
