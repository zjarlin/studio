<template>
    <Dialog v-model="dialogVisible" :title="dialogTitle" width="48%">
        <el-form ref="formRef" :model="formData" :rules="formRules" v-loading="formLoading" label-position="right">
            <el-row :gutter="20">
                <el-col :span="24">
                    <el-form-item label="警告配置名称" prop="alarmName" :label-width="formLabelWidth">
                        <el-input v-model="formData.alarmName" placeholder="请输入配置名称" />
                    </el-form-item>
                </el-col>
            </el-row>
            <el-row :gutter="20">
                <el-col :span="24">
                    <el-form-item label="关联项目" prop="projectId" :label-width="formLabelWidth">
                        <el-select v-model="formData.projectId" placeholder="请选择">
                            <el-option v-for="item in classList" :key="item.id" :label="item.name"
                                :value="item.id"></el-option>
                        </el-select>
                    </el-form-item>
                </el-col>
            </el-row>
            <el-row :gutter="20">
                <el-col :span="12">
                    <el-form-item label="警告级别" prop="alarmLevel" :label-width="formLabelWidth">
                        <el-radio-group v-model="formData.alarmLevel">
                            <el-radio border v-for="dict in getIntDictOptions(DICT_TYPE.IOT_ALARM_LEVEL)"
                                :key="dict.value" :label="dict.label" :value="dict.value">
                            </el-radio>
                        </el-radio-group>
                    </el-form-item>
                </el-col>
                <el-col :span="12">
                    <el-form-item label="是否推送" prop="noticeStatus" :label-width="formLabelWidth">
                        <!-- <el-switch v-model="formData.noticeStatus" :inactive-value="0" :active-value="1" /> -->
                        <el-radio-group v-model="formData.noticeStatus">
                            <el-radio border label="是" :value="1"></el-radio>
                            <el-radio border label="否" :value="0"></el-radio>
                        </el-radio-group>
                    </el-form-item>
                </el-col>
            </el-row>
            <el-row :gutter="20">
                <!-- <el-col :span="12">
                    <el-form-item label="设备分类" prop="categoryId" :label-width="formLabelWidth">
                        <el-tree-select v-model="formData.categoryId" :data="classList" node-key="id"
                            :props="defaultProps" :render-after-expand="false" style="width: 100%"
                            @node-click="handleNodeClick" />
                            <el-cascader v-model="formData.categoryId" :props="defaultProps" :options="classList" @change="handleNodeClick" class="w-100%" />
                    </el-form-item>
                </el-col> -->
                <el-col :span="12">
                    <el-form-item label="关联规则" prop="ruleId" :label-width="formLabelWidth">
                        <el-select v-model="formData.ruleId" placeholder="请选择">
                            <el-option v-for="item in ruleTemplate" :key="item.id" :label="item.ruleName"
                                :value="item.id"></el-option>
                        </el-select>
                    </el-form-item>
                </el-col>
            </el-row>
            <el-row :gutter="20">
                <el-col :span="24">
                    <el-form-item>
                        <div class="text-right w-100%">
                            <span>若无合适的关联场景，<u><span style="cursor: pointer;color: #409eff;"
                                        @click="$router.push('/Rules/linkage/index')">请创建联动规则</span></u></span>
                        </div>
                    </el-form-item>
                </el-col>
            </el-row>
            <el-row :gutter="20">
                <el-col :span="12">
                    <el-form-item label="推送人" prop="noticeUser" :label-width="formLabelWidth">
                        <el-select v-model="formData.noticeUserName" placeholder="请选择">
                            <el-option v-for="item in userList" :key="item.id" :label="item.nickname"
                                :value="item.nickname"></el-option>
                        </el-select>
                    </el-form-item>
                </el-col>
                <el-col :span="12">
                    <el-form-item label="推送方式" prop="noticeType" :label-width="formLabelWidth">
                        <el-select v-model="formData.noticeType" placeholder="请选择"
                            @change="changeType(formData.noticeType)">
                            <el-option v-for="dict in getStrDictOptions(DICT_TYPE.IOT_ALARM_NOTICE_TYPE)"
                                :key="dict.value" :label="dict.label" :value="dict.value"></el-option>
                        </el-select>
                    </el-form-item>
                </el-col>
            </el-row>
            <el-row :gutter="20">
                <el-col :span="24">
                    <el-form-item label="推送模板" prop="noticeTemplate" :label-width="formLabelWidth"
                        v-if="formData.noticeType">
                        <el-radio-group v-model="formData.noticeTemplate"
                            @change="changeTemplate(formData.noticeTemplate)">
                            <el-radio :label="item.code" border v-for="item in Template" :key="item.id">
                                {{ item.name }}
                            </el-radio>
                        </el-radio-group>
                    </el-form-item>
                </el-col>
            </el-row>
            <el-form-item label="推送内容" :label-width="formLabelWidth" v-if="formData.noticeTemplate">
                <div style="border: 1px solid grey; padding: 10px;width: 100%;">
                    <p v-html="templateHtml"></p>
                </div>
            </el-form-item>
        </el-form>
        <template #footer>
            <el-button :disabled="formLoading" type="primary" @click="submitForm">确 定</el-button>
            <el-button @click="dialogVisible = false">取 消</el-button>
        </template>
    </Dialog>
</template>
<script lang="ts" setup>
import { onMounted } from 'vue';
import { createRuleConfig, updateRuleConfig } from '@/api/alarm/rule';
import { DICT_TYPE, getIntDictOptions, getStrDictOptions } from '@/utils/dict';
import { getOptionsApi } from './axiosApi';
import * as projectApi from '@/api/equipment/project'



const classList: any = ref([])
const defaultProps = {
    children: 'children',
    label: 'name',
}
const handleNodeClick = (data: any) => {
    console.log(data);

    formData.value.categoryId = data.id
}
/** 查询设备分类列表 */
const getClassList = async () => {
    try {
        classList.value = await projectApi.getProjectSimpleList()

    } catch (error) { }
};

const Template: any = ref([]);
const mailTemplate = ref([]);
const smsTemplate = ref([]);

const changeType = async (val: any) => {
    console.log('val', val);
    if (val == 1) {
        // 获取邮件模板
        Template.value = mailTemplate.value
    } else {
        //  获取短信模板
        Template.value = smsTemplate.value
    }
};


const templateHtml: any = ref('')
const changeTemplate = async (val: any) => {
    console.log('val', val);
    Template.value.find(item => {
        console.log('item', item);
        console.log(item.code == val);

        if (item.code == val) {
            templateHtml.value = item.content
        }
    })
}


const ruleTemplate: any = ref([]);
const userList: any = ref([])
const getOptions = async () => {
    // 关联规则
    const getRuleApi = await getOptionsApi('/iot/rule/page')
    if (getRuleApi) {
        ruleTemplate.value = getRuleApi.list
    }

    // 推送用户
    const getUserApi = await getOptionsApi('/system/user/page')
    if (getUserApi) {
        userList.value = getUserApi.list
    }

    // 邮件模板
    const getMailTemplateApi = await getOptionsApi('/system/mail-template/page')
    if (getMailTemplateApi) {
        mailTemplate.value = getMailTemplateApi.list
    }

    // 短信模板
    const getSmsTemplateApi = await getOptionsApi('/system/sms-template/page')
    if (getSmsTemplateApi) {
        smsTemplate.value = getSmsTemplateApi.list
    }

}; getOptions()


const message = useMessage()


const formLabelWidth = '120px'
const dialogTitle = ref('提示')
const formType = ref('')
const dialogVisible = ref(false)
const formRef = ref()
const formLoading = ref(false)
let formData: any = ref({
    alarmName: '', // 告警名称
    alarmLevel: '', // 告警级别
    ruleId: '', // 告警规则ID
    noticeStatus: 1, // 推送状态
    noticeType: '', // 推送方式
    noticeUser: '', // 推送人
    noticeTemplate: '', // 推送模板
    projectId: '',
})

const formRules = reactive({
    alarmName: [{ required: true, message: '不能为空', trigger: 'blur' }],
    alarmLevel: [{ required: true, message: '请选择', trigger: 'change' }],
    ruleId: [{ required: true, message: '请选择', trigger: 'change' }],
    projectId: [{ required: true, message: '请选择', trigger: 'change' }],
})


/** 重置表单 */
const resetForm = () => {

    formData.value = {
        alarmName: '', // 告警名称
        alarmLevel: '', // 告警级别
        ruleId: '', // 告警规则ID
        noticeStatus: 1, // 推送状态
        noticeType: '', // 推送方式
        noticeUser: '', // 推送人
        noticeTemplate: '', // 推送模板
        projectId: '',
    }
    formRef.value?.resetFields()
}

/** 打开弹窗 */
const open = async (type: string, row?: any) => {

    dialogVisible.value = true
    dialogTitle.value = type
    formType.value = type
    resetForm()
    // 修改时，设置数据
    if (row) {
        await changeType(row.noticeType);
        await changeTemplate(row.noticeTemplate);

        formLoading.value = true;
        try {
            formData.value = JSON.parse(JSON.stringify(row))
        } finally {
            formLoading.value = false
        }
    }

    await getClassList()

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
        userList.value.find(item => {
            console.log('item', item);

            if (item.nickname == formData.value.noticeUserName) {
                formData.value.noticeUser = item.id
            }
        })
        console.log('formData.value', formData.value);

        const data = formData.value as unknown
        if (formType.value === '新增') {
            await createRuleConfig(data)
            message.success('创建成功')
        } else {
            await updateRuleConfig(data)
            message.success('修改成功')
        }
        dialogVisible.value = false
        // 发送操作成功的事件
        emit('success')
    } finally {
        formLoading.value = false
    }
}

onMounted(() => {

})
</script>
