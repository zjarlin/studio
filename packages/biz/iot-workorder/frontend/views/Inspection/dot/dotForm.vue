<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle" width="30%">
    <el-form ref="formRef" v-loading="formLoading" :model="formData" :rules="formRules" label-width="80px"
      label-position="top">

      <el-form-item label="巡检点名称" prop="pointName">
        <el-input v-model="formData.pointName" placeholder="请输入名称" :disabled="disabled" />
      </el-form-item>
      <el-form-item label="巡检点类型" prop="pointType">
        <el-select v-model="formData.pointType" clearable placeholder="请选择类型" :disabled="disabled">
          <el-option v-for="dict in getStrDictOptions(DICT_TYPE.IOT_PATROL_POINT_TYPE)" :key="dict.value"
            :label="dict.label" :value="dict.value" />
        </el-select>
      </el-form-item>
      <el-form-item label="巡检点位置" prop="locationName">
        <el-input v-model="formData.locationName" placeholder="请输入位置" :disabled="disabled" />
      </el-form-item>
      <el-form-item label="备注" prop="remark">
        <el-input v-model="formData.remark" type="textarea" :rows="3" :disabled="disabled" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button :disabled="formLoading" type="primary" @click="submitForm">确 定</el-button>
      <el-button @click="dialogVisible = false">取 消</el-button>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import { DICT_TYPE, getStrDictOptions } from '@ui-kit/host'
import { requireService } from '@zjarlin/cordis-ext/frontend/vue'
import { PatrolPointService, type PatrolPointVO } from '../../../../shared/index.ts'

const pointService = requireService(PatrolPointService)

const { t } = useI18n() // 国际化
const message = useMessage() // 消息弹窗

const disabled = ref(false) // 表单是否禁用
const dialogVisible = ref(false) // 弹窗的是否展示
const dialogTitle = ref('') // 弹窗的标题
const formLoading = ref(false) // 表单的加载中：1）修改时的数据加载；2）提交的按钮禁用
const formType = ref('') // 表单的类型：create - 新增；update - 修改
const formData = ref<PatrolPointVO>({
  pointName: '',
  pointType: '',
  locationName: '',
  remark: ''
})
const formRules = reactive({
  pointName: [{ required: true, message: '巡检点名称不能为空', trigger: 'blur' }],
  pointType: [{ required: true, message: '巡检点类型不能为空', trigger: 'change' }],
  locationName: [{ required: true, message: '巡检点位置不能为空', trigger: 'blur' }]
})
const formRef = ref() // 表单 Ref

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
      const notice = await pointService.getPoint(id)
      formData.value = notice
    } finally {
      formLoading.value = false
    }
  }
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
      await pointService.createPoint(formData.value)
      message.success(t('common.createSuccess'))
    } else {
      await pointService.updatePoint(formData.value)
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
    pointName: '',
    pointType: '',
    locationName: '',
    remark: ''
  }
  formRef.value?.resetFields()
}
</script>