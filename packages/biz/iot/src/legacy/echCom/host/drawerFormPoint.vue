<template>
    <!-- @confirm="submitForm" @cancel="handleCancel" @close="handleClose" 默认 -->
    <Drawer v-model="drawerVisible" :title="title">
        <el-form ref="formRef" :model="formData" :rules="formRules" v-loading="formLoading" label-position="top">
            <el-form-item label="点位名称" prop="pointName" :label-width="formLabelWidth">
                <el-input v-model="formData.pointName" placeholder="请输入" />
            </el-form-item>
            <el-form-item label="探测器编码(部件编码)" prop="pointKey" :label-width="formLabelWidth">
                <el-input v-model="formData.pointKey" placeholder="请输入" />
            </el-form-item>
            <el-form-item label="设备类型" prop="pointType" :label-width="formLabelWidth">
                <el-select v-model="formData.pointType" clearable placeholder="请选择">
                    <el-option v-for="item in pointTypeOptions" :key="item.value" :label="item.label"
                        :value="item.value" />
                </el-select>
            </el-form-item>
            <el-form-item label="主机号" prop="hostNo" :label-width="formLabelWidth">
                <el-input v-model="formData.hostNo" placeholder="请输入" />
            </el-form-item>
            <el-form-item label="回路号" prop="circuitNo" :label-width="formLabelWidth">
                <el-input v-model="formData.circuitNo" placeholder="请输入" />
            </el-form-item>
            <el-form-item label="地址号" prop="addressNo" :label-width="formLabelWidth">
                <el-input v-model="formData.addressNo" placeholder="请输入" />
            </el-form-item>
            <el-form-item label="位置信息" prop="address" :label-width="formLabelWidth">
                <el-input v-model="formData.address" placeholder="请输入" />
            </el-form-item>
        </el-form>
        <template #footer>
            <el-button plain @click="drawerVisible = false">取 消</el-button>
            <el-button type="primary" @click="submitForm">确 定</el-button>
        </template>
    </Drawer>
</template>

<script setup lang='ts'>
import { addHostApi, updateHostApi } from '@iot/api/FireHost/host';
import Drawer from '@ui-kit/components/Drawer/index.vue'
import { useDeviceCategory } from '@iot/features/device-category/model'
import { onMounted } from 'vue';

const props = defineProps({
    deviceId: {
        type: String,
        default: ''
    }
})
const route: any = useRoute();
const { getLegacyDeviceCategoryOptions } = useDeviceCategory()

const message = useMessage()


const formLabelWidth = '120px'
const title = ref('提示')
const formType = ref('')
const drawerVisible = ref(false)
const formRef = ref()
const formLoading = ref(false)
const pointTypeOptions = ref<{ label: string; value: string }[]>([])
const formData: any = ref({
    deviceId: route.query?.id,
    pointName: '', // 名称
    pointKey: '', // 编码
    pointType: '', // 类型
    hostNo: '', // 主机号
    circuitNo: '', // 回路号
    addressNo: '', // 地址号
    address: '', // 位置
})

const formRules = reactive({
    pointName: [{ required: true, message: '名称不能为空', trigger: 'blur' }],
    pointKey: [{ required: true, message: '编码不能为空', trigger: 'blur' }],
    addressNo: [{ required: true, message: '地址号不能为空', trigger: 'blur' }],
    circuitNo: [{ required: true, message: '回路号不能为空', trigger: 'blur' }],
    address: [{ required: true, message: '位置不能为空', trigger: 'blur' }],
    pointType: [{ required: true, message: '请选择类型', trigger: 'change' }],
    hostNo: [{ required: true, message: '请选择主机号', trigger: 'blur' }]
})


/** 重置表单 */
const resetForm = () => {

    formData.value = {
        deviceId: route.query?.id,
        pointName: '', // 名称
        pointType: '', // 类型
        hostNo: '', // 主机号
        circuitNo: '', // 回路号
        addressNo: '', // 地址号
        address: '', // 位置
    }
    formRef.value?.resetFields()
}

/** 打开弹窗 */
const open = async (type: string, row?: any) => {

    drawerVisible.value = true
    title.value = type
    formType.value = type
    resetForm()
    // 修改时，设置数据
    if (row) {

        formLoading.value = true
        try {
            formData.value = JSON.parse(JSON.stringify(row))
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
        const data = formData.value as unknown
        if (formType.value === '新增') {

            await addHostApi(data)
            message.success('创建成功')
        } else {
            await updateHostApi(data)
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
    getLegacyDeviceCategoryOptions(['smokeDetector', 'manualAlarm', 'soundAlarm', 'combustible', 'smokeVideo'])
        .then((options) => {
            pointTypeOptions.value = options
        })
        .catch(() => {
            pointTypeOptions.value = []
        })
})

</script>
