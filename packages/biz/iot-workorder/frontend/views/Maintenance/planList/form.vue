<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle">
    <el-form ref="formRef" v-loading="formLoading" :model="formData" :rules="formRules" label-width="80px"
      label-position="top">
      <el-row :gutter="20">
        <el-col :span="12">
          <el-form-item label="计划名称" prop="faultType">
            <el-input v-model="formData.faultType" :disabled="disabled" placeholder="请输入计划名称" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="设备名称" prop="deviceId">
            <el-select v-model="formData.deviceId" clearable placeholder="请选择设备名称" :disabled="disabled">
              <el-option v-for="dict in deviceList" :key="dict.id" :label="dict.name" :value="dict.id" />
            </el-select>
          </el-form-item>
        </el-col>
      </el-row>
      <el-row :gutter="20">
        <el-col :span="12">
          <el-form-item label="设备位置" prop="faultType">
            <el-input v-model="formData.faultType" :disabled="disabled" placeholder="请输入设备位置" />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="预计完成时间" prop="deadlineTime">
            <el-date-picker v-model="formData.deadlineTime" type="datetime" placeholder="请选择…" :disabled="disabled"
              style="width:100%" />
          </el-form-item>
        </el-col>
      </el-row>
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
import { inject } from 'vue'

import { CommonStatusEnum } from '@ui-kit/utils/constants'
import { DICT_TYPE, getDictOptions } from '@ui-kit/host'
import { getAccessToken } from '@ui-kit/host';
import type { UploadProps } from 'element-plus'
import {
  Plus
} from '@element-plus/icons-vue'
import { requireService } from '@zjarlin/cordis-ext/frontend/vue'
import { EquipmentService, RepairTaskService, type RepairTaskVO } from '../../../../shared/index.ts'
import type { RoleVO } from '@ui-kit/system-services/system/role'
import { resolveSystemServices } from '@ui-kit/system-services/services'

const equipmentService = requireService(EquipmentService)
const repairService = requireService(RepairTaskService)
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const { role } = resolveSystemServices(inject)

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
  handlerId: ''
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
const roleList = ref<RoleVO[]>([]) // 角色列表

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
    handlerId: ''
  }
  formRef.value?.resetFields()
}

const loadScopeOptions = async () => {
  const [roles] = await Promise.all([
    role.getSimpleRoleList(),
  ])
  roleList.value = roles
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