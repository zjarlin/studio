<template>
    <Dialog v-model="dialogVisible" :title="dialogTitle">
        <el-form ref="formRef" v-loading="formLoading" :model="formData" :rules="formRules" label-width="120px"
            label-position="top">
            <el-form-item label="类型" prop="type">
                <el-select v-model="formData.type" placeholder="请选择类型">
                    <el-option v-for="item in DeviceApi.DEVICE_CATEGORY_TYPE_OPTIONS" :key="item.value"
                        :label="item.label" :value="item.value" />
                </el-select>
            </el-form-item>
            <el-form-item label="上级菜单">
                <el-tree-select v-model="formData.parentId" :data="menuTree" :default-expanded-keys="[0]"
                    :props="defaultProps" check-strictly node-key="id" />
            </el-form-item>
            <el-form-item label="分类名称" prop="name">
                <el-input v-model.trim="formData.name" placeholder="请输入" />
                <!-- 二级类目选择框 -->
                <!-- <el-select v-else v-model.trim="formData.name" placeholder="请选择" style="width: 100%">
                    <el-option v-for="item in productData" :key="item.id" :label="item.name" :value="item.name" />
                </el-select> -->
                <!-- <el-tree-select  v-else v-model="formData.name" clearable :data="productData" node-key="id" :props="defaultProps"
                     style="width: 100%" /> -->
            </el-form-item>
            <el-form-item label="显示排序" prop="sort">
                <el-input v-model.number="formData.sort" type="number" placeholder="请输入显示顺序" />
            </el-form-item>
        </el-form>
        <template #footer>
            <el-button :disabled="formLoading" type="primary" @click="submitForm">确 定</el-button>
            <el-button @click="dialogVisible = false">取 消</el-button>
        </template>
    </Dialog>
</template>

<script lang="ts" setup>
import { defaultProps, handleTree } from '@/utils/tree'
import * as DeviceApi from '@/api/equipment/equipmentClass/index'


const message = useMessage() // 消息弹窗


/** 获取下拉框[上级菜单]的数据  */
const menuTree = ref<Tree[]>([]) // 树形结构
const getTree = async () => {
    menuTree.value = []
    const res = await DeviceApi.getDeviceCategorySimpleList()
    let menu: any = { id: 0, name: '主类目', children: [] }
    menu.children = handleTree(res)
    menuTree.value.push(menu)

}
const dialogVisible = ref(false) // 弹窗的是否展示
const dialogTitle = ref('') // 弹窗的标题
const formLoading = ref(false) // 表单的加载中：1）修改时的数据加载；2）提交的按钮禁用
const formType = ref('') // 表单的类型：create - 新增；update - 修改
const formData: any = ref({
    type: 'FOLDER', // 分类类型
    name: '', // 产品分类名称
    sort: '', // 产品分类排序
    parentId: 0,
    status: '', // 状态
    description: '', // 描述
})
const formRules = reactive({
    type: [{ required: true, message: '分类类型不能为空', trigger: 'change' }],
    name: [{ required: true, message: '不能为空', trigger: 'blur' }],
    sort: [{ required: false, message: '产品分类排序不能为空', trigger: 'blur' }],
    status: [{ required: false, message: '状态不能为空', trigger: 'change' }],
})
const formRef = ref() // 表单 Ref

/** 打开弹窗 */
const open = async (type: string, row?: any) => {

    dialogVisible.value = true
    dialogTitle.value = type
    formType.value = type
    resetForm()
    // 修改时，设置数据
    if (row) {
        formLoading.value = true
        try {
            // formData.value = await productApi.getProduct(id)
            formData.value = {
                ...row,
                type: DeviceApi.normalizeDeviceCategoryType(row.type),
            }
        } finally {
            formLoading.value = false
        }
    }
    getTree()
}

/** 重置表单 */
const resetForm = () => {
    formData.value = {
        type: 'FOLDER', // 分类类型
        name: '', // 产品分类名称
        sort: '0', // 产品分类排序
        parentId: 0,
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

        const data: any = formData.value as unknown

        if (formType.value === '新增') {
            await DeviceApi.createDeviceCategory(data)
            message.success('创建成功')
        } else {
            await DeviceApi.updateDeviceCategory(data)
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
