<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle">
    <el-form ref="formRef" v-loading="formLoading" :model="formData" :rules="formRules" label-width="80px"
      label-position="top">
      <el-row :gutter="20">
        <el-col :span="12">
          <el-form-item label="设备名称" prop="deviceId">
            <el-select v-model="formData.deviceId" clearable placeholder="请选择设备名称" :disabled="disabled">
              <el-option v-for="dict in deviceList" :key="dict.id" :label="dict.name" :value="dict.id" />
            </el-select>
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="故障类型" prop="faultType">
            <el-select v-model="formData.faultType" clearable placeholder="请选择故障类型" :disabled="disabled">
              <el-option v-for="dict in getDictOptions(DICT_TYPE.IOT_FAILURE_TYPE)" :key="dict.value"
                :label="dict.label" :value="dict.value" />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>
      <el-row :gutter="20">
        <el-col :span="12">
          <el-form-item label="预计完成时间" prop="deadlineTime">
            <el-date-picker v-model="formData.deadlineTime" type="datetime" placeholder="请选择…" :disabled="disabled"
              style="width:100%" />
          </el-form-item>
        </el-col>
      </el-row>

      <el-row>
        <el-col :span="24">
          <el-form-item label="故障描述" prop="faultDescription">
            <el-input v-model="formData.faultDescription" type="textarea" :rows="3" :disabled="disabled" />
          </el-form-item>
        </el-col>
      </el-row>
      <el-row>
        <el-col :span="24">
          <el-form-item label="故障图片" prop="deviceImage">
            <el-upload class="avatar-uploader" :action="uploadUrl" :show-file-list="false"
              :on-success="handleAvatarSuccess" :headers="uploadHeaders" :before-upload="beforeAvatarUpload">
              <div style="width: 190px;">
                <img v-if="formData.deviceImage" :src="formData.deviceImage" width="178px" height="178px" />
                <el-icon v-else class="avatar-uploader-icon">
                  <Plus />
                </el-icon>
              </div>
            </el-upload>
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
import { appConfig, DICT_TYPE, getAccessToken, getDictOptions } from '@ui-kit/host'
import type { UploadProps } from 'element-plus'
import {
  Plus
} from '@element-plus/icons-vue'
import { requireService } from '@zjarlin/cordis-ext/frontend/vue'
import { EquipmentService, RepairTaskService, type RepairTaskVO } from '../../../../shared/index.ts'

const equipmentService = requireService(EquipmentService)
const repairService = requireService(RepairTaskService)

const { t } = useI18n() // 国际化
const message = useMessage() // 消息弹窗

const disabled = ref(false) // 表单是否禁用
const dialogVisible = ref(false) // 弹窗的是否展示
const dialogTitle = ref('') // 弹窗的标题
const formLoading = ref(false) // 表单的加载中：1）修改时的数据加载；2）提交的按钮禁用
const formType = ref('') // 表单的类型：create - 新增；update - 修改
const formData = ref<RepairTaskVO>({
  type: 2,
  deviceId: '',
  faultType: '',
  deadlineTime: '',
  faultDescription: '',
  deviceImage: ''
})
const formRules = reactive({
  deviceId: [{ required: true, message: '设备名称不能为空', trigger: 'blur' }],
  faultType: [{ required: true, message: '故障类型不能为空', trigger: 'change' }],
  deadlineTime: [{ required: true, message: '预计完成时间不能为空', trigger: 'change' }],
  faultDescription: [{ required: true, message: '故障描述不能为空', trigger: 'blur' }],
  // deviceImage: [{ required: true, message: '故障图片不能为空', trigger: 'blur' }]
})
const formRef = ref() // 表单 Ref

// 设备列表
const deviceList: any = ref([])
async function getDeviceList() {
  deviceList.value = await equipmentService.getSimpleDeviceList()
}

/** 打开弹窗 */
const open = async (type: string, id?: number) => {
  getDeviceList()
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
      const notice = await repairService.getRepair(id)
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
    // 提交暂不启用（历史行为）：维修/保养/故障三张表单共用维修任务表，
    // 重建时走 `repairService.createRepair` / `repairService.updateRepair`。
    if (formType.value === 'create') {
      message.success(t('common.createSuccess'))
    } else {
      message.success(t('common.updateSuccess'))
    }
    dialogVisible.value = false
    // 发送操作成功的事件
    emit('success')
  } finally {
    formLoading.value = false
  }
}

// 重置表单
const resetForm = () => {
  formData.value = {
    type: 2,
    deviceId: '',
    faultType: '',
    deadlineTime: '',
    faultDescription: '',
    deviceImage: ''
  }
  formRef.value?.resetFields()
}

// 上传图片
const uploadHeaders = ref()
const uploadUrl = `${appConfig.apiBase.replace(/\/+$/, '')}/infra/file/upload`
const handleAvatarSuccess: UploadProps['onSuccess'] = (
  response
) => {
  formData.value.deviceImage = response.data
}

const beforeAvatarUpload: UploadProps['beforeUpload'] = (rawFile) => {
  uploadHeaders.value = {
    Authorization: 'Bearer ' + getAccessToken(),
  }

  if (rawFile.type !== 'image/jpeg' && rawFile.type !== 'image/png') {
    ElMessage.error('Avatar picture must be JPG format!')
    return false
  } else if (rawFile.size / 1024 / 1024 > 2) {
    ElMessage.error('Avatar picture size can not exceed 2MB!')
    return false
  }
  return true
}
</script>

<style scoped>
.el-icon.avatar-uploader-icon {
  font-size: 28px;
  color: #8c939d;
  width: 178px;
  height: 178px;
  text-align: center;
  border: #bec3c9 solid 1px;
}
</style>
