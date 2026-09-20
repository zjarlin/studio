<template>
    <!-- @confirm="submitForm" @cancel="handleCancel" @close="handleClose" 默认 -->
    <Drawer v-model="drawerVisible" :title="title">
        <el-form ref="formRef" :model="formData" :rules="formRules" v-loading="formLoading" label-position="top">
            <el-form-item label="设备名称" prop="deviceName" :label-width="formLabelWidth">
                <el-input v-model="formData.deviceName" placeholder="请输入" />
            </el-form-item>
            <el-form-item label="设备标识" prop="deviceKey" :label-width="formLabelWidth">
                <el-input v-model="formData.deviceKey" placeholder="请输入" />
            </el-form-item>
            <el-form-item label="所属产品" prop="productId" :label-width="formLabelWidth">
                <el-select v-model="formData.productId" clearable placeholder="请选择产品"
                    @change="productChange(formData.productId)">
                    <el-option v-for="dict in props.productData" :key="dict.id" :label="dict.name" :value="dict.id" />
                </el-select>
            </el-form-item>
            <el-form-item label="所属网关" prop="gatewayId" v-if="gatewayIdBol" :label-width="formLabelWidth">
                <el-select v-model="formData.gatewayId" clearable placeholder="请选择网关">
                    <el-option v-for="dict in productList" :key="dict.id" :label="dict.deviceName" :value="dict.id" />
                </el-select>
            </el-form-item>
            <el-form-item label="心跳保活时间/s" prop="keepaliveTime" :label-width="formLabelWidth">
                <el-input v-model="formData.keepaliveTime" placeholder="请输入" />
            </el-form-item>
            <el-form-item label="启用状态" prop="enableStatus" :label-width="formLabelWidth">
                <el-switch v-model="formData.enableStatus" :active-value="0" :inactive-value="1" />
            </el-form-item>
        </el-form>

        <template #footer>
            <el-button plain @click="drawerVisible = false">取 消</el-button>
            <el-button type="primary" @click="submitForm">确 定</el-button>
        </template>
    </Drawer>
</template>

<script setup lang='ts'>
import Drawer from '@/components/Drawer/index.vue'
import * as equipmentApi from '@/api/equipment/equipmentx';
import { onMounted } from 'vue';
import { useFixedDeviceCategory } from '@/hooks/iot/useFixedDeviceCategory'


const props: any = defineProps({
    productData: Array
})

const message = useMessage()
const { categoryId: fixedCategoryId, ensureCategory, applyLegacyFamily } =
    useFixedDeviceCategory('electricMeter', '电表')


const formLabelWidth = '120px'
const title = ref('提示')
const formType = ref('')
const drawerVisible = ref(false)
const formRef = ref()
const formLoading = ref(false)
const formData: any = ref({
    deviceFamily: 'electricMeter', // 设备类别
    categoryId: '',
    deviceName: '', // 设备名称
    deviceKey: '', // 设备标识符
    keepaliveTime: '', // 设备心跳保活时间
    productId: '', // 设备所属产品ID
    gatewayId: '', // 设备所属网关ID
    enableStatus: 0, // 设备启用状态

})

const formRules = reactive({
    name: [{ required: false, message: '设备名称不能为空', trigger: 'blur' }],
    productId: [{ required: false, message: '请选择产品', trigger: 'change' }],
    gatewayId: [{ required: false, message: '请选择网关', trigger: 'change' }]
})

// 监听产品选择 子设备
const gatewayIdBol = ref(false)
const productChange = async (id: any) => {
    console.log('id', id);

    const product = props.productData.find((item: any) => item.id === id)
    console.log('product', product);

    if (product) {
        product.deviceType === 1 ? gatewayIdBol.value = true : gatewayIdBol.value = false
    }
}
// 监听产品选择 网关
let productList: any = ref([])
const productListFn = async () => {
    const res = await equipmentApi.getEquipmentPage({
        deviceType: 2
    })
    productList.value = res.list
};


/** 重置表单 */
const resetForm = () => {

    formData.value = {
        deviceFamily: 'electricMeter', // 设备类别
        categoryId: fixedCategoryId.value || '',
        deviceName: '', // 设备名称
        deviceKey: '', // 设备标识符
        keepaliveTime: '', // 设备心跳保活时间
        productId: '', // 设备所属产品ID
        gatewayId: '', // 设备所属网关ID
        enableStatus: 0, // 设备启用状态
    }
    formRef.value?.resetFields()
}

/** 打开弹窗 */
const open = async (type: string, row?: any) => {

    drawerVisible.value = true
    title.value = type
    formType.value = type
    await ensureCategory()
    resetForm()
    // 修改时，设置数据
    if (row) {

        formLoading.value = true
        try {
            formData.value = await equipmentApi.getEquipment(row.id)
            await applyLegacyFamily(formData.value)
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
        await applyLegacyFamily(formData.value)
        const data = formData.value as unknown
        if (formType.value === '新增') {
            await equipmentApi.createEquipment(data)
            message.success('创建成功')
        } else {
            await equipmentApi.updateEquipment(data)
            message.success('修改成功')
        }
        drawerVisible.value = false
        // 发送操作成功的事件
        emit('success')
    } finally {
        formLoading.value = false
    }
}


onMounted(async () => {
    await ensureCategory()
    productListFn()

})

</script>
