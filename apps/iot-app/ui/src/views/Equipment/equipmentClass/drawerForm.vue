<template>
    <Drawer v-model="drawerVisible" :title="drawerTitle" >
        <el-form ref="formRef" v-loading="formLoading" :model="formData" :rules="formRules" label-position="top" label-width="120px">
            <el-form-item label="类型" prop="type">
                <el-select v-model="formData.type" placeholder="请选择类型">
                    <el-option v-for="item in categoryApi.DEVICE_CATEGORY_TYPE_OPTIONS" :key="item.value"
                        :label="item.label" :value="item.value" />
                </el-select>
            </el-form-item>
            <el-form-item label="设备分类名称" prop="name">
                <el-input v-model="formData.name" placeholder="请输入分类名称" />
            </el-form-item>
            <el-form-item label="显示排序" prop="sort">
                <el-input v-model="formData.sort" placeholder="请输入显示顺序" />
            </el-form-item>
            <el-form-item label="状态" prop="status">
                <el-select v-model="formData.status" clearable placeholder="请选择状态">
                    <el-option v-for="dict in getIntDictOptions(DICT_TYPE.IOT_PRODUCT_STATUS)" :key="dict.value"
                        :label="dict.label" :value="dict.value" />
                </el-select>
            </el-form-item>
            <el-form-item label="描述" prop="model">
                <el-input v-model="formData.description" placeholder="请描述" type="textarea" />
            </el-form-item>
        </el-form>
        <template #footer>
            <el-button :disabled="formLoading" type="primary" @click="submitForm">确 定</el-button>
            <el-button @click="drawerVisible = false">取 消</el-button>
        </template>
    </Drawer>
</template>
<script lang="ts" setup>
import Drawer from '@/components/Drawer/index.vue'
import { DICT_TYPE, getIntDictOptions } from '@/utils/dict'
import * as categoryApi from '@/api/equipment/equipmentClass/index'


const message = useMessage() // 消息弹窗

const drawerVisible = ref(false) // 弹窗的是否展示
const drawerTitle = ref('') // 弹窗的标题
const formLoading = ref(false) // 表单的加载中：1）修改时的数据加载；2）提交的按钮禁用
const formType = ref('') // 表单的类型：create - 新增；update - 修改
const formData: any = ref({
    type: 'FOLDER', // 分类类型
    name: '', // 产品分类名称
    sort: '', // 产品分类排序
    status: '', // 状态
    description: '', // 描述
})
const formRules = reactive({
    type: [{ required: true, message: '分类类型不能为空', trigger: 'change' }],
    name: [{ required: true, message: '产品分类名称不能为空', trigger: 'blur' }],
    sort: [{ required: false, message: '产品分类排序不能为空', trigger: 'blur' }],
    status: [{ required: false, message: '状态不能为空', trigger: 'change' }],
})
const formRef = ref() // 表单 Ref

/** 打开弹窗 */
const open = async (type: string, row?: any) => {

    drawerVisible.value = true
    drawerTitle.value = type
    formType.value = type
    resetForm()
    // 修改时，设置数据
    if (row) {
        formLoading.value = true
        try {
            // formData.value = await productApi.getProduct(id)
            formData.value = {
                ...row,
                type: categoryApi.normalizeDeviceCategoryType(row.type),
            }
        } finally {
            formLoading.value = false
        }
    }
}

/** 重置表单 */
const resetForm = () => {
    formData.value = {
        type: 'FOLDER', // 分类类型
        name: '', // 产品分类名称
        sort: '0', // 产品分类排序
        status: '启用', // 状态
        description: '', // 描述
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
        if (formData.value.status === '启用') {
            formData.value.status = 0
        }
        const data:any = formData.value as unknown

        if (formType.value === '新增') {
            await categoryApi.createDeviceCategory(data)
            message.success('创建成功')
        } else {
            await categoryApi.updateDeviceCategory(data)
            message.success('修改成功')
        }
        drawerVisible.value = false
        // 发送操作成功的事件
        emit('success')
    } finally {
        formLoading.value = false
    }
}
</script>
