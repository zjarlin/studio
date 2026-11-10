<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle" width="30%">
    <el-form ref="formRef" v-loading="formLoading" :model="formData" :rules="formRules" label-width="80px"
      label-position="top">
      <el-row :gutter="20">
        <el-col :span="12">
          <el-form-item label="选择角色" prop="roleIds">
            <el-select v-model="formData.roleIds" clearable collapse-tags collapse-tags-tooltip filterable multiple
              placeholder="请选择…" :disabled="disabled">
              <el-option v-for="role in roleList" :key="role.id" :label="role.name" :value="role.id" />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>
    </el-form>
    <template #footer>
      <el-button :disabled="formLoading" type="primary" @click="submitForm">确 定</el-button>
      <el-button @click="dialogVisible = false">取 消</el-button>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import { CommonStatusEnum } from '@ui-kit/utils/constants'
import * as OrderApi from '@iot/api/iot/work-order/index'
import * as RoleApi from '@zjarlin/system-api/system/role'
import * as ProjectApi from '@iot/api/iot/equipment/project'

defineOptions({ name: 'SystemNoticeForm' })

const { t } = useI18n() // 国际化
const message = useMessage() // 消息弹窗

const disabled = ref(false) // 表单是否禁用
const dialogVisible = ref(false) // 弹窗的是否展示
const dialogTitle = ref('') // 弹窗的标题
const formLoading = ref(false) // 表单的加载中：1）修改时的数据加载；2）提交的按钮禁用
const formType = ref('') // 表单的类型：create - 新增；update - 修改
const formData = ref({
  id: undefined,
  title: '',
  type: '',
  content: '',
  status: CommonStatusEnum.ENABLE,
  roleIds: [] as number[],
  projectIds: [] as number[],
  remark: ''
})
const formRules = reactive({
  title: [{ required: true, message: '公告标题不能为空', trigger: 'blur' }],
  type: [{ required: true, message: '公告类型不能为空', trigger: 'change' }],
  // status: [{ required: true, message: '状态不能为空', trigger: 'change' }],
  content: [{ required: true, message: '公告内容不能为空', trigger: 'blur' }]
})
const formRef = ref() // 表单 Ref
const roleList = ref<RoleApi.RoleVO[]>([]) // 角色列表
const projectList = ref<any[]>([]) // 项目列表

/** 打开弹窗 */
const open = async (type: string, id?: number) => {
  if (type == '查看') {
    disabled.value = true
  }
  else {
    disabled.value = false
  }
  dialogVisible.value = true
  dialogTitle.value = t('action.' + type)
  formType.value = type
  resetForm()
  // 修改时，设置数据
  if (id) {
    formLoading.value = true
    try {
      const notice = await OrderApi.getOrder(id)
      formData.value = normalizeNoticeFormData(notice)
    } finally {
      formLoading.value = false
    }
  }
  await loadScopeOptions()
}
defineExpose({ open }) // 提供 open 方法，用于打开弹窗

/** 提交表单 */
const emit = defineEmits(['success']) // 定义 success 事件，用于操作成功后的回调
const submitForm = async () => {
  // 校验表单
  if (!formRef) return
  const valid = await formRef.value.validate()
  if (!valid) return
  // 提交请求
  formLoading.value = true
  try {
    if (formType.value === 'create') {
      // await OrderApi.createOrder(formData.value)
      message.success(t('common.createSuccess'))
    } else {
      // await OrderApi.updateNotice(formData.value)
      message.success(t('common.updateSuccess'))
    }
    dialogVisible.value = false
    // 发送操作成功的事件
    emit('success')
  } finally {
    formLoading.value = false
  }
}

/** 重置表单 */
const resetForm = () => {
  formData.value = {
    id: undefined,
    title: '',
    type: '',
    content: '',
    status: CommonStatusEnum.ENABLE,
    roleIds: [],
    projectIds: [],
    remark: ''
  }
  formRef.value?.resetFields()
}

const loadScopeOptions = async () => {
  const [roles, projects] = await Promise.all([
    RoleApi.getSimpleRoleList(),
    ProjectApi.getProjectSimpleList()
  ])
  roleList.value = roles
  projectList.value = projects
}

const normalizeNoticeFormData = (notice: any) => {
  return {
    ...notice,
    roleIds: Array.isArray(notice?.roleIds) ? notice.roleIds : [],
    projectIds: Array.isArray(notice?.projectIds) ? notice.projectIds : []
  }
}
</script>