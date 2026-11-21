<template>
  <Drawer v-model="drawerVisible" :title="drawerTitle" @close="resetForm">
    <el-form ref="formRef" v-loading="formLoading" :model="formData"  :rules="formRules" label-position="top"
      label-width="120px">
      <el-form-item label="设备名称" prop="deviceName">
        <el-input v-model="formData.deviceName" placeholder="请输入设备名称" />
      </el-form-item>
      <el-form-item label="设备编码" prop="deviceKey">
        <el-input v-model="formData.deviceKey" placeholder="请输入设备编码" />
      </el-form-item>
      <el-form-item label="产品" prop="productId">
        <el-select v-model="formData.productId" clearable placeholder="请选择产品"
          @change="productChange(formData.productId)">
          <el-option v-for="dict in productData" :key="dict.id" :label="dict.name" :value="dict.id" />
        </el-select>
      </el-form-item>
      <el-form-item label="所属网关" prop="gatewayId" v-if="gatewayIdBol">
        <el-select v-model="formData.gatewayId" clearable placeholder="请选择网关">
          <el-option v-for="dict in productList" :key="dict.id" :label="dict.deviceName" :value="dict.id" />
        </el-select>
      </el-form-item>
      <el-form-item label="心跳保活时间/s" prop="keepaliveTime">
        <el-input v-model="formData.keepaliveTime" placeholder="请输入心跳时间" />
      </el-form-item>
      <el-form-item label="设备启用状态" prop="enableStatus">
        <el-switch v-model="formData.enableStatus" :active-value="0" :inactive-value="1" />
      </el-form-item>
    </el-form>
    <template #footer v-if="formType == '新增' || formType == '修改'">
      <el-button :disabled="formLoading" type="primary" @click="submitForm">确 定</el-button>
      <el-button @click="drawerVisible = false">取 消</el-button>
    </template>
  </Drawer>
</template>
<script lang="ts" setup>
import { DICT_TYPE, getIntDictOptions } from '@ui-kit/host'
import { requireService } from '@zjarlin/cordis-ext/frontend/vue'
import { DeviceDataService, EquipmentService } from '../../../../shared/index.ts'
import { useFixedDeviceCategory } from './device-category/useFixedDeviceCategory'

const equipmentService = requireService(EquipmentService)
const deviceDataService = requireService(DeviceDataService)


const message = useMessage() // 消息弹窗
const { categoryId: fixedCategoryId, ensureCategory, applyLegacyFamily } =
  useFixedDeviceCategory('cabinet', '配电柜')


const drawerVisible = ref(false) // 弹窗的是否展示
const drawerTitle = ref('') // 弹窗的标题
const formLoading = ref(false) // 表单的加载中：1）修改时的数据加载；2）提交的按钮禁用
const formType = ref('') // 表单的类型：create - 新增；update - 修改
const formData: any = ref({
  deviceName: '', // 设备名称
  deviceKey: '', // 设备标识符
  categoryId: '',
  deviceFamily: 'cabinet', // 设备类别
  keepaliveTime: '', // 设备心跳保活时间
  productId: '', // 设备所属产品ID
  enableStatus: '', // 设备启用状态
})
const formRules = reactive({
  deviceName: [{ required: true, message: '设备名称不能为空', trigger: 'blur' }],
  deviceKey: [{ required: true, message: '设备标识不能为空', trigger: 'blur' }],
  deviceFamily: [{ required: false, message: '设备类型不能为空', trigger: 'blur' }],
  productId: [{ required: true, message: '产品ID不能为空', trigger: 'change' }],
})
const formRef = ref() // 表单 Ref


// 监听产品选择 子设备
const productData = ref<any[]>([])
const gatewayIdBol = ref(false)
const productChange = async (id: any) => {
  const product = productData.value.find((item: any) => item.id === id)

  if (product) {
    product.deviceType === 1 ? gatewayIdBol.value = true : gatewayIdBol.value = false
  }
}
// 监听产品选择 网关
let productList: any = ref([])
const productListFn = async () => {
  const res = await equipmentService.getEquipmentPage({
    deviceType: 2
  })
  productList.value = res.list
};


/** 打开弹窗 */
const open = async (type: string, id?: number) => {
  const res = await deviceDataService.getProductData('/iot/product/page', { pageNo: 1, pageSize: 20, })
  productData.value = res.list || []
  drawerVisible.value = true
  drawerTitle.value = type
  formType.value = type
  await ensureCategory()
  resetForm()
  // 修改时，设置数据
  if (id) {
    formLoading.value = true
    try {
      formData.value = await equipmentService.getEquipment(id)
      await applyLegacyFamily(formData.value)
    } finally {
      formLoading.value = false
    }
  }

}

/** 重置表单 */
const resetForm = () => {
  formData.value = {
    deviceName: '', // 设备名称
    deviceKey: '', // 设备标识符
    categoryId: fixedCategoryId.value || '',
    deviceFamily: 'cabinet', // 设备类别
    keepaliveTime: '', // 设备心跳保活时间
    productId: '', // 设备所属产品ID
    enableStatus: '', // 设备启用状态
  }
  formRef.value?.resetFields()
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
    await applyLegacyFamily(formData.value)
    const data = formData.value
    if (formType.value === '新增') {
      await equipmentService.createEquipment(data)
      message.success('创建成功')
    } else {
      await equipmentService.updateEquipment(data)
      message.success('修改成功')
    }
    drawerVisible.value = false
    // 发送操作成功的事件
    emit('success')
  } finally {
    formLoading.value = false
  }
}


onMounted(() => {
  productListFn()
})
</script>
