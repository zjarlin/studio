<template>
    <!-- @confirm="submitForm" @cancel="handleCancel" @close="handleClose" 默认 -->
    <Drawer v-model="drawerVisible" :title="title" size="50%">
        <el-form ref="formRefOne" :model="formData" :disabled="formDisabled" :rules="formRules" v-loading="formLoading"
            label-position="top">
            <el-form-item label="联动规则名称" prop="ruleName" :label-width="formLabelWidth">
                <el-input v-model="formData.ruleName" clearable placeholder="请输入" />
            </el-form-item>
            <!-- <el-form-item label="关联项目" prop="projectId" :label-width="formLabelWidth">
                <el-select v-model="formData.projectId" placeholder="请选择">
                    <el-option v-for="item in classList" :key="item.id" :label="item.name" :value="item.id"></el-option>
                </el-select>
            </el-form-item> -->
            <el-form-item label="生效时间" prop="effectiveTime" :label-width="formLabelWidth">
                <el-radio-group v-model="formData.effectiveTime" @change="handleEffectiveTimeChange">
                    <el-radio label="0" size="small" border>一直生效</el-radio>
                    <el-radio label="1" size="small" border>指定时间</el-radio>
                </el-radio-group>
            </el-form-item>
            <el-form-item label="选择指定周期时间" prop="specifyWeeksArr" :label-width="formLabelWidth">
                <el-checkbox-group v-model="formData.specifyWeeksArr">
                    <el-checkbox label="周一" value="0" />
                    <el-checkbox label="周二" value="1" />
                    <el-checkbox label="周三" value="2" />
                    <el-checkbox label="周四" value="3" />
                    <el-checkbox label="周五" value="4" />
                    <el-checkbox label="周六" value="5" />
                    <el-checkbox label="周日" value="6" />
                </el-checkbox-group>
                <div style="width: 30px;"></div>
                <el-time-picker v-model="formData.specifyTimesArr" @clear="handleClearTime" value-format="HH:mm:ss"
                    clearable is-range range-separator="To" start-placeholder="开始时间" end-placeholder="结束时间"
                    style="width: 150px;" />
            </el-form-item>
            <!-- <el-form-item label="选择指定时间" prop="specifyTimesArr" :label-width="formLabelWidth">
                <el-time-picker v-model="formData.specifyTimesArr" @clear="handleClearTime" value-format="HH:mm:ss"
                    clearable is-range range-separator="To" start-placeholder="开始时间" end-placeholder="结束时间"
                    style="width: 150px;" />
            </el-form-item> -->

            <el-form-item label="状态" prop="status" :label-width="formLabelWidth">
                <el-select v-model="formData.status" clearable placeholder="请选择">
                    <el-option label="启用" value="0" />
                    <el-option label="停用" value="1" />
                </el-select>
            </el-form-item>
            <el-form-item label="触发机制" prop="triggering" :label-width="formLabelWidth">
                <el-select v-model="formData.triggering" clearable placeholder="请选择">
                    <el-option label="全部" :value="0" />
                    <el-option label="任意一个" :value="1" />
                </el-select>
            </el-form-item>
            <el-form-item label="联动规则描述" prop="remark" :label-width="formLabelWidth">
                <el-input v-model="formData.remark" clearable :rows="3" type="textarea" placeholder="请描述联动规则" />
            </el-form-item>
            <p><strong>触发条件</strong></p>
            <div v-for="(SaveItem, index) in formData.conditionsVOS" :key="index">
                <p class="m-2" v-if="formData.conditionsVOS.length > 1">
                    <span>触发条件{{ index + 1 }} &nbsp;&nbsp;</span>
                    <el-button type="danger" :icon="Delete" circle @click="RemoveForm(index, '触发条件')" size="small" />
                </p>
                <el-form :model="SaveItem" :disabled="formDisabled" inline :rules="formRules.formTwo[index]"
                    v-loading="formLoading" label-position="top">
                    <el-form-item label="" prop="conditionType" :label-width="formLabelWidth">
                        <el-select v-model="SaveItem.conditionType" @change="TriggerEffect(index)" placeholder="触发动作"
                            clearable class="m-2" style="width: 240px">
                            <el-option label="匹配产品触发" :value="0" />
                            <el-option label="指定设备触发" :value="1" />
                            <!-- <el-option label="按策略定时触发" value="2" /> -->
                        </el-select>
                    </el-form-item>
                    <el-form-item label="" prop="productId" :label-width="formLabelWidth">
                        <el-select v-model="SaveItem.productId" @change="ChangeProperty(SaveItem.productId, index)"
                            clearable class="m-2" placeholder="请选择产品" style="width: 240px">
                            <el-option v-for="item in productList" :key="item.id" :label="item.name" :value="item.id" />
                        </el-select>
                    </el-form-item>
                    <el-form-item label="" prop="deviceId" :label-width="formLabelWidth"
                        v-if="SaveItem.conditionType !== 0">
                        <el-select v-model="SaveItem.deviceId" class="m-2" placeholder="请选择设备" clearable
                            style="width: 240px">
                            <el-option v-for="item in deviceData[index]" :key="item.id" :label="item.deviceName"
                                :value="item.id" />
                        </el-select>
                    </el-form-item>
                    <el-form-item label="" prop="modelId" :label-width="formLabelWidth">
                        <el-select v-model="SaveItem.modelId" class="m-2" placeholder="属性" clearable
                            style="width: 240px">
                            <el-option v-for="item in propertyData[index]" :key="item.id" :label="item.name"
                                :value="item.id" />
                        </el-select>
                    </el-form-item>
                    <el-form-item label="" prop="comparisonMode" :label-width="formLabelWidth">
                        <el-select v-model.number="SaveItem.comparisonMode" clearable class="m-2" placeholder="请选择比较条件"
                            style="width: 240px">
                            <el-option v-for="dict in getStrDictOptions(DICT_TYPE.IOT_OPERATOR)" :key="dict.value"
                                :label="dict.label" :value="dict.value" />
                        </el-select>
                    </el-form-item>
                    <el-form-item label="" prop="comparisonValue" clearable :label-width="formLabelWidth">
                        <el-input v-model="SaveItem.comparisonValue" placeholder="请输入阀值" class="m-2"
                            style="width: 240px" />
                    </el-form-item>
                </el-form>
            </div>
            <el-button plain type="primary" @click="AddForm('触发条件')" class="m-2">
                <Icon class="mr-5px" icon="ep:plus" />
                新增触发器
            </el-button>

            <p><strong>执行动作</strong></p>
            <div v-for="(SaveItem, index) in formData.commandsVOS" :key="index">
                <p class="m-2" v-if="formData.commandsVOS.length > 1">
                    <span>执行动作{{ index + 1 }} &nbsp;&nbsp;</span>
                    <el-button type="danger" :icon="Delete" circle @click="RemoveForm(index, '执行动作')" size="small" />
                </p>
                <el-form inline :model="SaveItem" :disabled="formDisabled" :rules="formRules.formThree[index]"
                    v-loading="formLoading" label-position="top">
                    <el-form-item label="" prop="businessType" :label-width="formLabelWidth">
                        <el-select v-model="SaveItem.businessType" @change="ActionEffect(index)" clearable class="m-2"
                            placeholder="请选择动作" style="width: 240px">
                            <el-option label="产品生效" :value="1" />
                            <el-option label="设备生效" :value="2" />
                        </el-select>
                    </el-form-item>
                    <el-form-item label="" prop="productId" :label-width="formLabelWidth">
                        <el-select v-model="SaveItem.productId" clearable
                            @change="ChangeService(SaveItem.productId, index)" class="m-2" placeholder="请选择产品"
                            style="width: 240px">
                            <el-option v-for="item in productList" :key="item.id" :label="item.name" :value="item.id" />
                        </el-select>
                    </el-form-item>
                    <el-form-item label="" prop="deviceId" :label-width="formLabelWidth"
                        v-if="SaveItem.businessType !== 1">
                        <el-select v-model="SaveItem.deviceId" clearable class="m-2" placeholder="请选择设备"
                            style="width: 240px">
                            <el-option v-for="item in deviceDataTwo[index]" :key="item.id" :label="item.deviceName"
                                :value="item.id" />
                        </el-select>
                    </el-form-item>
                    <el-form-item label="" prop="modelId" :label-width="formLabelWidth">
                        <el-select v-model="SaveItem.modelId" clearable class="m-2" placeholder="请选择服务"
                            style="width: 240px">
                            <el-option v-for="item in ServiceData[index]" :key="item.id" :label="item.name"
                                :value="item.id" />
                        </el-select>
                    </el-form-item>
                </el-form>
            </div>
            <el-button plain type="primary" @click="AddForm('执行动作')" class="m-2">
                <Icon class="mr-5px" icon="ep:plus" />
                新增执行动作
            </el-button>
        </el-form>

        <template #footer>
            <el-button plain @click="drawerVisible = false, formRefOne?.resetFields()">取 消</el-button>
            <el-button type="primary" @click="submitForm" v-if="formType !== '查看'">确 定</el-button>
        </template>
    </Drawer>
</template>

<script setup lang='ts'>
import Drawer from '@/components/Drawer/index.vue'
import { getOptionsApi } from './axiosApi';
import { DICT_TYPE, getIntDictOptions, getStrDictOptions } from '@/utils/dict';
import { Delete, } from '@element-plus/icons-vue'
import { onMounted } from 'vue';
import { addRule, editRule, getRuledetail } from '@/api/Rules/linkage';
import * as DeviceApi from '@/api/equipment/equipmentClass/index'
import { handleTree } from '@/utils/tree'

const message = useMessage()


/** 查询设备分类列表 */
const classList: any = ref([])
const getClassList = async () => {
    try {
        const data = await DeviceApi.getDeviceCategoryPage({ pageNo: 1, pageSize: 100 })
        classList.value = handleTree(data)

    } catch (error) { }
};


const formDisabled = ref(false)
const formLabelWidth = '120px'
const title = ref('提示')
const formType = ref('')
const drawerVisible = ref(false)
const formRefOne = ref()
const formLoading = ref(false)
const formData: any = ref({
    ruleName: '', // 规则名称
    projectId: '',
    effectiveTime: '0', // 生效时间
    specifyWeeksArr: [], // 指定周期
    specifyTimesArr: [], // 指定时间
    // jobIdentification: '', // 作业标识
    status: '', // 状态
    triggering: 0, // 触发方式
    remark: '', // 备注描述
    // 	触发条件列表
    conditionsVOS: [
        {
            // ruleId: '', // 规则id
            productId: '', // 产品id
            deviceId: '', // 设备id
            modelId: '', // 物模型id 属性/命令标识
            conditionType: '', // 触发条件类型
            comparisonMode: '',
            comparisonValue: '',
            // identifier: '', // 属性/命令标识
        }
    ],
    // 执行动作列表
    commandsVOS: [
        {
            // ruleId: '', // 规则id
            businessType: '', // 业务类型
            productId: '', // 产品id
            deviceId: '', // 设备id
            modelId: '', // 物模型id
            // identifier: '', // 命令标识
        }
    ]
})

const rulesTwo = ref(false)
const rulesThree = ref(false)
const formRules: any = reactive({
    ruleName: [{ required: true, message: '规则名称不能为空', trigger: 'blur' }],
    projectId: [{ required: true, message: '不能为空', trigger: 'change' }],
    effectiveTime: [{ required: true, message: '请选择', trigger: 'change' }],
    // specifyWeeksArr: [{ type: 'array',required: formData.effectiveTime == '1', message: '请选择', trigger: 'change' }],
    // specifyTimesArr: [{ required: false, message: '请选择', trigger: 'change' }],
    status: [{ required: true, message: '请选择', trigger: 'change' }],
    triggering: [{ required: true, message: '请选择', trigger: 'change' }],

    formTwo: [{
        conditionType: [{ required: true, message: '请选择', trigger: 'blur' }],
        productId: [{ required: true, message: '请选择', trigger: 'blur' }],
        deviceId: [{ required: true, message: '请选择', trigger: 'blur' }],
        modelId: [{ required: rulesTwo.value, message: '请选择', trigger: 'blur' }],
        comparisonMode: [{ required: true, message: '请选择', trigger: 'blur' }],
        comparisonValue: [{ required: true, message: '请选择', trigger: 'blur' }],
    }],
    formThree: [{
        businessType: [{ required: true, message: '请选择', trigger: 'blur' }],
        productId: [{ required: true, message: '请选择', trigger: 'blur' }],
        deviceId: [{ required: rulesThree.value, message: '请选择', trigger: 'blur' }],
        modelId: [{ required: true, message: '请选择', trigger: 'blur' }],
    }],

})

const AddForm = (type) => {

    if (type === '触发条件') {
        formData.value.conditionsVOS.push({
            ruleId: '', // 规则id
            productId: '', // 产品id
            deviceId: '', // 设备id
            modelId: '', // 物模型id
            conditionType: '', // 触发条件类型
            comparisonMode: '',
            comparisonValue: '',
            // identifier: '', // 属性/命令标识
        })
    } else {
        formData.value.commandsVOS.push({
            ruleId: '', // 规则id
            businessType: '', // 业务类型
            productId: '', // 产品id
            deviceId: '', // 设备id
            modelId: '', // 物模型id
            // identifier: '', // 命令标识
        })
    }
}

const RemoveForm = (index: number, type: string) => {

    if (type == '触发条件') {
        formData.value.conditionsVOS.splice(index, 1)
    } else {
        formData.value.commandsVOS.splice(index, 1)
    }
}


const handleClearTime = () => {
    formData.value.specifyTimesArr = []
}

const handleEffectiveTimeChange = (value: string) => {
    if (value == '0') {
        formData.value.specifyWeeksArr = []
        formData.value.specifyTimesArr = []
    }
}


const TriggerEffect = (index: number) => {
    nextTick(() => {
        formData.value.conditionsVOS[index].deviceId = ''
        // formData.value.conditionsVOS[index].modelId = ''
    })
}
const ActionEffect = (index: number) => {
    nextTick(() => {
        formData.value.commandsVOS[index].deviceId = ''
        // formData.value.commandsVOS[index].modelId = ''
    })
}

const propertyData: any = ref([])
const PropertyList: any = ref([])
const deviceData: any = ref([]);
const deviceList: any = ref([]);
const ChangeProperty = async (productId, index, clearBool: boolean = true) => {

    // 获取物模型列表
    const res = await getOptionsApi('/iot/thing-model/page', { type: 1, productId })
    if (res) {
        PropertyList.value = res.list
        propertyData.value.splice(index, 1)
        propertyData.value[index] = PropertyList.value

    }

    // 获取设备列表
    const getDevice = await getOptionsApi('/iot/device/page', { productId })
    if (getDevice) {
        deviceList.value = getDevice.list
        deviceData.value.splice(index, 1)
        deviceData.value[index] = deviceList.value

    }

    if (clearBool) {
        nextTick(() => {
            formData.value.conditionsVOS[index].deviceId = ''
            formData.value.conditionsVOS[index].modelId = ''
        })
    }

}


const ServiceData: any = ref([])
const ServiceList: any = ref([])
const deviceDataTwo: any = ref([]);
const deviceListTwo: any = ref([]);

const ChangeService = async (productId, index, clearBool: boolean = true) => {

    const res = await getOptionsApi('/iot/thing-model/page', { type: 2, productId })
    if (res) {
        ServiceList.value = res.list
        ServiceData.value.splice(index, 1)
        ServiceData.value[index] = ServiceList.value
    }

    // 获取设备列表
    const getDevice = await getOptionsApi('/iot/device/page', { productId })
    if (getDevice) {
        deviceListTwo.value = getDevice.list
        deviceDataTwo.value.splice(index, 1)
        deviceDataTwo.value[index] = deviceListTwo.value
    }

    if (clearBool) {
        nextTick(() => {
            formData.value.commandsVOS[index].deviceId = ''
            formData.value.commandsVOS[index].modelId = ''
        })
    }

}

/** 重置表单 */
const resetForm = () => {
    formDisabled.value = false
    formData.value = {
        ruleName: '', // 规则名称
        projectId: '',
        effectiveTime: '0', // 生效时间
        specifyWeeksArr: [], // 指定周期
        specifyTimesArr: [], // 指定时间
        // jobIdentification: '', // 作业标识
        status: '', // 状态
        triggering: 0, // 触发方式
        remark: '', // 备注描述
        // 	条件列表
        conditionsVOS: [
            {
                // ruleId: '', // 规则id
                productId: '', // 产品id
                deviceId: '', // 设备id
                modelId: '', // 物模型id 属性/命令标识
                conditionType: '', // 触发条件类型
                comparisonMode: '',
                comparisonValue: '',
                // identifier: '', // 属性/命令标识
            }
        ],
        commandsVOS: [
            {
                // ruleId: '', // 规则id
                businessType: '', // 业务类型
                productId: '', // 产品id
                deviceId: '', // 设备id
                modelId: '', // 物模型id 命令标识
                // identifier: '', // 命令标识
            }
        ]
    }

    console.log(formRefOne.value);
    formRefOne.value?.resetFields()

}

/** 打开弹窗 */
const open = async (type: string, row?: any) => {

    drawerVisible.value = true
    title.value = type
    formType.value = type
    resetForm()

    getClassList()

    if (row) {
        formLoading.value = true;
        if (type == '查看') {
            formDisabled.value = true;
        }

        try {
            formData.value = await getRuledetail(row.id)
            for (let index = 0; index < formData.value.conditionsVOS.length; index++) {
                const element = formData.value.conditionsVOS[index];
                ChangeProperty(element.productId, index, false)
            }
            for (let index = 0; index < formData.value.commandsVOS.length; index++) {
                const element = formData.value.commandsVOS[index];
                ChangeService(element.productId, index, false)
            }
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
    if (!formRefOne.value) return;


    await formRefOne.value.validate(async (valid) => {

        const hasEmptyValue = formData.value.conditionsVOS.some(item => {
            return (item.productId ?? '') === '' ||
                (item.modelId ?? '') === '' ||
                (item.conditionType ?? '') === '' ||
                (item.comparisonMode ?? '') === '' ||
                (item.comparisonValue ?? '') === ''
        });

        const hasEmptyValue2 = formData.value.commandsVOS.some(item => {
            return (item.productId ?? '') === '' || (item.modelId ?? '') === '' || (item.businessType ?? '') === ''
        });

        const deviceIdVal = formData.value.conditionsVOS.some(item => {

            if (item.conditionType !== 0) {
                return item.deviceId === '' || item.deviceId === null || item.deviceId === undefined
            }
        })
        const deviceIdVal2 = formData.value.commandsVOS.some(item => {
            if (item.businessType !== 1) {
                return item.deviceId === '' || item.deviceId === null || item.deviceId === undefined
            }
        })

        if (!valid || hasEmptyValue || hasEmptyValue2 || deviceIdVal || deviceIdVal2) {
            message.error('请填写必填项！,若有添加触发条件和执行动作请完整填写信息')
            return
        } else {
            // 提交请求
            formLoading.value = true
            try {
                const data = formData.value as unknown
                console.log(data);

                if (formType.value === '新增') {
                    await addRule(data)
                    message.success('创建成功')
                } else {
                    await editRule(data)
                    message.success('修改成功')
                }
                drawerVisible.value = false
                // 发送操作成功的事件
                emit('success')
            } finally {
                formLoading.value = false
            }
        }
    })

}

const productList: any = ref([]);
const getApi = async () => {

    const getProduct = await getOptionsApi('/iot/product/page')
    if (getProduct) {
        productList.value = getProduct.list
    }

}; getApi()

onMounted(() => {
    console.log('%c世界没有参天树,我叫蛋黄你记住！👈(^._.^)ﾉ', 'color:red;font-size:4vmax;text-shadow:0 0 5px #000;')
})

</script>
