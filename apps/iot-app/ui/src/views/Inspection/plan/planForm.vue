<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle" width="30%">
    <el-form ref="formRef" v-loading="formLoading" :model="formData" :rules="formRules" label-width="80px"
      label-position="top">
      <el-row :gutter="20">
        <el-col :span="12">
          <el-form-item label="计划名称" prop="planName">
            <el-input v-model="formData.planName" placeholder="请输入名称" :disabled="disabled" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="巡检路线" prop="routeId">
            <el-select v-model="formData.routeId" clearable placeholder="请选择路线" :disabled="disabled">
              <el-option v-for="line in lineList" :key="line.id" :label="line.routeName" :value="line.id" />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>
      <el-row :gutter="20">
        <el-col :span="12">
          <el-form-item label="开始日期" prop="startDate">
            <el-date-picker v-model="formData.startDate" type="date" placeholder="请选择日期" value-format="YYYY-MM-DD"
              style="width: 100%" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="结束日期" prop="endDate">
            <el-date-picker v-model="formData.endDate" type="date" placeholder="请选择日期" value-format="YYYY-MM-DD"
              style="width: 100%" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row :gutter="20">
        <el-col :span="12">
          <el-form-item label="开始时间" prop="startTime">
            <el-time-picker v-model="formData.startTime" arrow-control placeholder="请选择时间" value-format="HH:mm:ss"
              style="width: 100%" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="结束时间" prop="endTime">
            <el-time-picker v-model="formData.endTime" arrow-control placeholder="请选择时间" value-format="HH:mm:ss"
              style="width: 100%" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-form-item label="计划周期" prop="cycleType">
        <el-select v-model="formData.cycleType" placeholder="请选择周期" clearable>
          <el-option v-for="dict in getDictOptions(DICT_TYPE.IOT_PATROL_PLAN_CYCLE_TYPE)" :key="dict.value"
            :label="dict.label" :value="dict.value" />
        </el-select>
      </el-form-item>

      <el-form-item label="选择角色" prop="handlerId">
        <el-select v-model="formData.handlerId" clearable collapse-tags collapse-tags-tooltip filterable multiple
          placeholder="为空表示不限制角色" :disabled="disabled">
          <el-option v-for="role in roleList" :key="role.id" :label="role.name" :value="role.id" />
        </el-select>
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="formLoading" type="primary" @click="submitForm">确 定</el-button>
      <el-button @click="dialogVisible = false">取 消</el-button>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import { CommonStatusEnum } from '@/utils/constants'
import { DICT_TYPE, getDictOptions } from '@/utils/dict'
import * as LineApi from '@/api/workOrder/patrol-route'
import * as PlanApi from '@/api/workOrder/patrol-plan'

import * as RoleApi from '@/api/system/role'

const { t } = useI18n() // 国际化
const message = useMessage() // 消息弹窗

const disabled = ref(false) // 表单是否禁用
const dialogVisible = ref(false) // 弹窗的是否展示
const dialogTitle = ref('') // 弹窗的标题
const formLoading = ref(false) // 表单的加载中：1）修改时的数据加载；2）提交的按钮禁用
const formType = ref('') // 表单的类型：create - 新增；update - 修改
const formData: any = ref({
  planName: '',
  routeId: undefined,
  startDate: '',
  endDate: '',
  startTime: '',
  endTime: '',
  cycleType: '',
  handlerId: undefined
})
const formRules = reactive({
  planName: [{ required: true, message: '计划名称不能为空', trigger: 'blur' }],
  routeId: [{ required: true, message: '巡检路线不能为空', trigger: 'blur' }],
  startDate: [{ required: true, message: '开始日期不能为空', trigger: 'blur' }],
  endDate: [{ required: true, message: '结束日期不能为空', trigger: 'blur' }],
  startTime: [{ required: true, message: '开始时间不能为空', trigger: 'blur' }],
  endTime: [{ required: true, message: '结束时间不能为空', trigger: 'blur' }],
  cycleType: [{ required: true, message: '计划周期不能为空', trigger: 'blur' }],
})
const formRef = ref() // 表单 Ref
const roleList = ref<RoleApi.RoleVO[]>([]) // 角色列表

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
      const notice = await PlanApi.getPlan(id)
      formData.value = notice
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
      await PlanApi.createPlan(formData.value)
      message.success(t('common.createSuccess'))
    } else {
      await PlanApi.updatePlan(formData.value)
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
    planName: '',
    routeId: undefined,
    startDate: '',
    endDate: '',
    startTime: '',
    endTime: '',
    cycleType: '',
    handlerId: undefined
  }
  formRef.value?.resetFields()
}

const loadScopeOptions = async () => {
  const [roles] = await Promise.all([
    RoleApi.getSimpleRoleList(),
  ])
  roleList.value = roles
}

// 巡检路线列表
const lineList: any = ref([])
async function getLineList() {
  lineList.value = await LineApi.getLineList()
}

onMounted(() => {
  getLineList()
})
</script>