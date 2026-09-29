<template>
  <Dialog v-model="dialogVisible" :title="dialogTitle" @close="resetForm">
    <el-form ref="formRef" :disabled="disabled" v-loading="formLoading" :model="formData" :rules="formRules"
      label-width="100px">
      <el-form-item label="设备名称" prop="deviceName">
        <el-input v-model="formData.deviceName" placeholder="请输入设备名称" />
      </el-form-item>
      <el-form-item label="设备编码" prop="deviceKey">
        <el-input v-model="formData.deviceKey" placeholder="请输入设备编码" />
      </el-form-item>
      <el-form-item label="设备分类">
        <el-input :model-value="categoryLabel" disabled />
      </el-form-item>
      <el-form-item label="产品" prop="productId">
        <el-select v-model="formData.productId" clearable placeholder="请选择产品">
          <el-option v-for="dict in productData" :key="dict.id" :label="dict.name" :value="dict.id" />
        </el-select>
      </el-form-item>
      <el-form-item label="设备启用状态" prop="enableStatus">
        <el-switch v-model="formData.enableStatus" :active-value="0" :inactive-value="1" />
        <!-- <dict-tag :type="DICT_TYPE.IOT_DEVICE_ENABLE_STATUS" :value="formData.enableStatus" /> -->
      </el-form-item>
    </el-form>

    <AMap v-if="!formLoading" ref="mapRef" :lnglat="{ lng: formData.longitude, lat: formData.latitude }"></AMap>

    <template #footer v-if="formType == '新增' || formType == '修改'">
      <el-button :disabled="formLoading" type="primary" @click="submitForm">确 定</el-button>
      <el-button @click="dialogVisible = false">取 消</el-button>
    </template>
  </Dialog>
</template>
<script lang="ts" setup>
import AMap from '@/components/Map/index.vue';
import * as equipmentApi from '@/api/equipment/equipmentx';
import { getProductData } from '../select';
import { useFixedDeviceCategory } from '@/hooks/iot/useFixedDeviceCategory'



const message = useMessage() // 消息弹窗
const { categoryId: fixedCategoryId, categoryLabel, ensureCategory, applyLegacyFamily } =
  useFixedDeviceCategory('combustible', '可燃')


const mapRef:any = ref(null)

const disabled = ref(false)
const dialogVisible = ref(false) // 弹窗的是否展示
const dialogTitle = ref('') // 弹窗的标题
const formLoading = ref(false) // 表单的加载中：1）修改时的数据加载；2）提交的按钮禁用
const formType = ref('') // 表单的类型：create - 新增；update - 修改
const formData: any = ref({
  deviceName: '', // 设备名称
  deviceKey: '', // 设备标识符
  serialNumber: '', // 设备序列号
  categoryId: '',
  deviceFamily: 'combustible', // 设备类别
  productId: '', // 设备所属产品ID
  enableStatus: '', // 设备启用状态
  address: '',
  longitude: null,
  latitude: null,
})
const formRules = reactive({
  deviceName: [{ required: true, message: '设备名称不能为空', trigger: 'blur' }],
  deviceKey: [{ required: true, message: '设备标识不能为空', trigger: 'blur' }],
  deviceFamily: [{ required: true, message: '设备类型不能为空', trigger: 'blur' }],
  serialNumber: [{ required: false, message: '序列号不能为空', trigger: 'blur' }],
  productId: [{ required: true, message: '产品ID不能为空', trigger: 'change' }],
})
const formRef = ref() // 表单 Ref

/** 打开弹窗 */
const productData = ref<any[]>([])
const open = async (type: string, id?: number) => {
  const res = await getProductData('/iot/product/page', { pageNo: 1, pageSize: 20, })
  productData.value = res.list || []
  dialogVisible.value = true
  dialogTitle.value = type
  formType.value = type
  await ensureCategory()
  resetForm()
  // 修改时，设置数据
  if (id) {
    formLoading.value = true
    try {
      formData.value = await equipmentApi.getEquipment(id)
      await applyLegacyFamily(formData.value)
    } finally {
      formLoading.value = false
    }
  }
  if (type == '详情') {
    disabled.value = true
  }
}

/** 重置表单 */
const resetForm = () => {
  formData.value = {
    deviceName: '', // 设备名称
    deviceKey: '', // 设备标识符
    serialNumber: '', // 设备序列号
    categoryId: fixedCategoryId.value || '',
    deviceFamily: 'combustible', // 设备类别
    productId: '', // 设备所属产品ID
    enableStatus: '', // 设备启用状态
    address: '',
    longitude: null,
    latitude: null,
  }
  disabled.value = false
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
    formData.value.longitude = mapRef.value?.form.lng
    formData.value.latitude = mapRef.value?.form.lat
    await applyLegacyFamily(formData.value)

    const data = formData.value as unknown
    if (formType.value === '新增') {
      await equipmentApi.createEquipment(data)
      message.success('创建成功')
    } else {
      await equipmentApi.updateEquipment(data)
      message.success('修改成功')
    }
    dialogVisible.value = false
    // 发送操作成功的事件
    emit('success')
  } finally {
    formLoading.value = false
  }
}
</script>
