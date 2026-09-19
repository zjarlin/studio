<template>
    <!-- @confirm="submitForm" @cancel="handleCancel" @close="handleClose" 默认 -->
    <Drawer v-model="drawerVisible" :title="title">
        <el-form ref="formRef" :model="formData" :rules="formRules" v-loading="formLoading" label-position="top">
            <el-form-item label="推送人姓名" prop="nickname" :label-width="formLabelWidth">
                <el-input v-model="formData.nickname" placeholder="请输入" :disabled="title == '修改'" />
            </el-form-item>
            <el-form-item label="手机号码" prop="mobile" :label-width="formLabelWidth">
                <el-input v-model="formData.mobile" placeholder="请输入" />
            </el-form-item>
            <el-form-item label="邮箱地址" prop="email" :label-width="formLabelWidth">
                <el-input v-model="formData.email" type="email" placeholder="请输入" />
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
import * as UserApi from '@/api/system/user';


const message = useMessage()


const formLabelWidth = '120px'
const title = ref('提示')
const formType = ref('')
const drawerVisible = ref(false)
const formRef = ref()
const formLoading = ref(false)
let formData: any = ref({
    username: '',
    nickname: '',
    mobile: '',
    email: '',
    password: '123456',
})

const formRules = reactive({
    nickname: [{ required: true, message: '设备名称不能为空', trigger: 'blur' }],
    mobile: [{ required: false, message: '请输入', trigger: 'blur' }],
    email: [
        {
            required: false,
            message: '请输入',
            trigger: 'blur',
        },
        {
            type: 'email',
            message: '请输入正确的邮箱地址',
            trigger: ['blur', 'change'],
        },
    ],
})


/** 重置表单 */
const resetForm = () => {

    formData.value = {
        username: '',
        nickname: '',
        mobile: '',
        email: '',
        password: '123456',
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
        formLoading.value = true;
        try {
            formData.value = row;
            console.log(formData.value);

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
        formData.value.password = '123456'
        const data = formData.value
        console.log(data);


        if (formType.value === 'create') {

            // await UserApi.createUser(data)
            // message.success('创建成功')
        } else {
            await UserApi.updateUser(data)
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

})

</script>
