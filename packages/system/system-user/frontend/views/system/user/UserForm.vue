<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle" width="720">
    <!--
      字段表来自契约（`/system/contract/form-option?modelCode=systemUser`）。
      三处与旧表单不同，都是**协议事实**而不是这次改造引入的偏好：
        · 归属部门是 `deptIds`（数组），不是旧表单的 `deptId`；JVM `GET /system/user/get`
          回的就是 `deptIds`，写侧也按它解析（`user-write.ts` 的键序表）。
        · 用户账号 / 密码**仅新增可见**（编辑账号走的是另一条端点），用 `hiddenColumns`。
        · 岗位是 `postIds` 多选，选项来自岗位接口。
    -->
    <MetadataForm
      v-if="dialogVisible && option"
      ref="formRef"
      v-model="formData"
      :option="option"
      :column-patch="columnPatch"
      :hidden-columns="hiddenColumns"
      :mode="formType"
      :loading="formLoading"
    >
      <template #deptIds>
        <el-tree-select v-model="formData.deptIds" :data="deptTree" :props="defaultTreeProps"
          multiple check-strictly node-key="id" placeholder="请选择归属部门" />
      </template>
    </MetadataForm>
    <el-skeleton v-else :rows="6" animated />
    <template #footer>
      <el-button type="primary" @click="submitForm">确 定</el-button>
      <el-button @click="dialogVisible = false">取 消</el-button>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { DeptService, UserService } from '@zjarlin/system-user-ui/shared'
import MetadataForm from '@zjarlin/runtime-crud-ui/MetadataForm.vue'
import { ContractFormService } from '@zjarlin/runtime-crud-ui/shared'
import { defaultTreeProps, listToTree } from '@zjarlin/tree-kit/shared'
import { CommonStatusEnum } from '@zjarlin/ui-foundation/enum/constants'
import type { PostVO } from '@zjarlin/system-post-ui/shared'
import { PostService } from '@zjarlin/system-post-ui/shared'
import type { UserVO } from '@zjarlin/system-user-ui/shared'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const dept = useService(DeptService)
const user = useService(UserService)
const post = useService(PostService)
const contractForm = useService(ContractFormService)

defineOptions({ name: 'SystemUserForm' })

const { t } = useI18n() // 国际化
const message = useMessage() // 消息弹窗

const dialogVisible = ref(false)
const dialogTitle = ref('')
const formLoading = ref(false)
const formType = ref<'create' | 'update'>('create')
const formRef = ref<InstanceType<typeof MetadataForm>>()

/** 表单模型 = 契约里可写的列（`UserVO` 的只读列在这里不出现）。 */
interface UserFormModel {
  id?: number
  nickname: string
  deptIds: string[]
  mobile: string
  email: string
  username: string
  /** 仅新增可见；编辑态整键不提交（空串会被后端判「密码不能为空」）。 */
  password?: string
  sex?: number
  postIds: string[]
  remark: string
  status: number
  userType?: number
}
const emptyForm = (): UserFormModel => ({
  id: undefined,
  nickname: '',
  deptIds: [],
  mobile: '',
  email: '',
  username: '',
  password: '',
  sex: undefined,
  postIds: [],
  remark: '',
  status: CommonStatusEnum.ENABLE,
  // 管理端建的用户恒为 ADMIN(2)；契约把它标成必填，但由后端/这里统一给值。
  userType: 2
})
const formData = ref<UserFormModel>(emptyForm())

/**
 * 「仅新增可见」的两列。
 *
 * 编辑态把 `username` / `password` 从投影里整列摘掉：Avue 的 `display:false` 只
 * 控制渲染，校验与初值仍参与；摘列才能让「编辑时不该提交这两个键」成为结构事实。
 */
const hiddenColumns = computed(() => (formType.value === 'create' ? [] : ['username', 'password']))

/** 岗位下拉的选项：来自岗位接口，契约表达不了。 */
const posts = ref<PostVO[]>([])
type ColumnPatch = Record<string, Record<string, unknown>>
const columnPatch = computed((): ColumnPatch => {
  if (posts.value.length === 0) return {} as ColumnPatch
  return {
    postIds: {
      type: 'select',
      multiple: true,
      dicData: posts.value.map((item) => ({ label: item.name, value: item.id })),
    },
  }
})

/** 契约投影只取一次。 */
const option = ref<Record<string, unknown> | null>(null)
const ensureOption = async () => {
  if (option.value !== null) return
  const contract = await contractForm.formOption('systemUser')
  option.value = contract.option as Record<string, unknown>
}

const deptTree = ref<Record<string, unknown>[]>([])

/** 打开弹窗 */
const open = async (type: 'create' | 'update', id?: number) => {
  dialogVisible.value = true
  dialogTitle.value = t('action.' + type)
  formType.value = type
  formData.value = emptyForm()
  formLoading.value = true
  try {
    await ensureOption()
    const [, record] = await Promise.all([
      loadOptions(),
      id === undefined ? Promise.resolve(undefined) : user.getUser(id),
    ])
    if (record !== undefined) {
      formData.value = toFormModel(record as unknown as UserVO)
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

const loadOptions = async () => {
  const [tree, list] = await Promise.all([
    deptTree.value.length > 0
      ? Promise.resolve(deptTree.value)
      : dept.getSimpleDeptList().then((items) => listToTree(items)),
    posts.value.length > 0 ? Promise.resolve(posts.value) : post.getSimplePostList(),
  ])
  deptTree.value = tree as unknown as Record<string, unknown>[]
  posts.value = list as PostVO[]
}

/**
 * `get` 响应 → 表单模型。
 *
 * 只挑表单上有的列：响应里还有 `depts` / `roles` / `posts` 这些**关联对象**，
 * 原样塞进表单会在提交时被写回去（写侧把它们当关联写请求处理）。
 */
const toFormModel = (record: UserVO): UserFormModel => ({
  id: record.id,
  nickname: record.nickname ?? '',
  deptIds: (record as unknown as { deptIds?: string[] }).deptIds ?? [],
  mobile: record.mobile ?? '',
  email: record.email ?? '',
  username: record.username ?? '',
  // 不回填 password：编辑态不提交这一列，空串会被写侧判「密码不能为空」。
  sex: record.sex,
  postIds: record.postIds ?? [],
  remark: record.remark ?? '',
  status: record.status,
  userType: (record as unknown as { userType?: number }).userType,
})

/** 提交表单 */
const emit = defineEmits(['success'])
const submitForm = async () => {
  const valid = await formRef.value?.validate()
  if (valid !== true) return
  formLoading.value = true
  try {
    const data = formData.value as unknown as UserVO
    if (formType.value === 'create') {
      await user.createUser(data)
      message.success(t('common.createSuccess'))
    } else {
      // 编辑态不携带密码：写侧把提交过的空串当成「要改密码」，回 400。
      delete (data as { password?: string }).password
      await user.updateUser(data)
      message.success(t('common.updateSuccess'))
    }
    dialogVisible.value = false
    emit('success')
  } finally {
    formLoading.value = false
  }
}
</script>
