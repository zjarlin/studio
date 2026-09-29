<template>
    <Drawer v-model="drawerVisible" :title="title" size="50%">
        <el-form ref="formRefOne" :model="formData" :disabled="formDisabled" :rules="formRules" v-loading="formLoading"
            label-position="top">
            <el-form-item label="联动规则名称" prop="ruleName" :label-width="formLabelWidth">
                <el-input v-model="formData.ruleName" clearable placeholder="请输入" />
            </el-form-item>
            <el-form-item label="关联项目" prop="projectId" :label-width="formLabelWidth">
                <el-select v-model="formData.projectId" placeholder="请选择">
                    <el-option v-for="item in classList" :key="item.id" :label="item.name" :value="item.id"></el-option>
                </el-select>
            </el-form-item>
            <el-form-item label="生效时间" prop="effectiveTime" :label-width="formLabelWidth">
                <el-radio-group v-model="formData.effectiveTime" @change="handleEffectiveTimeChange">
                    <el-radio label="0" size="small" border>一直生效</el-radio>
                    <el-radio label="1" size="small" border>指定时间</el-radio>
                </el-radio-group>
            </el-form-item>
            <el-form-item label="选择指定周期时间" prop="specifyWeeksArr" :label-width="formLabelWidth"
                v-show="formData.effectiveTime == 1">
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
            <div v-for="(item, index) in subForms" :key="index">
                <p class="m-2" v-if="subForms.length > 1">
                    <span>触发条件{{ Number(index) + 1 }} &nbsp;&nbsp;</span>
                    <el-button type="danger" :icon="Delete" circle @click="removeSubForm(index)" size="small" />
                </p>
                <el-form :ref="(el) => setSubFormRef(el, index)" :model="item.conditionsVOS" :disabled="formDisabled"
                    inline :rules="item.rules" v-loading="formLoading" label-position="top">
                    <el-form-item label="" prop="conditionType" :label-width="formLabelWidth">
                        <el-select v-model="item.conditionsVOS.conditionType" @change="TriggerEffect(Number(index))"
                            placeholder="触发动作" clearable class="m-2" style="width: 240px">
                            <el-option label="匹配产品触发" :value="0" />
                            <el-option label="指定设备触发" :value="1" />
                            <!-- <el-option label="按策略定时触发" value="2" /> -->
                        </el-select>
                    </el-form-item>
                    <el-form-item label="" prop="productId" :label-width="formLabelWidth">
                        <el-select v-model="item.conditionsVOS.productId"
                            @change="ChangeProperty(item.conditionsVOS.productId, index)" clearable class="m-2"
                            placeholder="请选择产品" style="width: 240px">
                            <el-option v-for="pritem in productList" :key="pritem.id" :label="pritem.name"
                                :value="pritem.id" />
                        </el-select>
                    </el-form-item>
                    <el-form-item label="" prop="deviceId" :label-width="formLabelWidth"
                        v-if="item.conditionsVOS.conditionType !== 0">
                        <el-select v-model="item.conditionsVOS.deviceId" class="m-2" placeholder="请选择设备" clearable
                            style="width: 240px">
                            <el-option v-for="deitem in deviceData[index]" :key="deitem.id" :label="deitem.deviceName"
                                :value="deitem.id" />
                        </el-select>
                    </el-form-item>
                    <el-form-item label="" prop="modelId" :label-width="formLabelWidth">
                        <el-select v-model="item.conditionsVOS.modelId" class="m-2" placeholder="属性" clearable
                            style="width: 240px">
                            <el-option v-for="peritem in propertyData[index]" :key="peritem.id" :label="peritem.name"
                                :value="peritem.id" />
                        </el-select>
                    </el-form-item>
                    <el-form-item label="" prop="comparisonMode" :label-width="formLabelWidth">
                        <el-select v-model.number="item.conditionsVOS.comparisonMode" clearable class="m-2"
                            placeholder="请选择比较条件" style="width: 240px">
                            <el-option v-for="dict in getStrDictOptions(DICT_TYPE.IOT_OPERATOR)" :key="dict.value"
                                :label="dict.label" :value="dict.value" />
                        </el-select>
                    </el-form-item>
                    <el-form-item label="" prop="comparisonValue" clearable :label-width="formLabelWidth">
                        <el-input v-model="item.conditionsVOS.comparisonValue" placeholder="请输入阀值" class="m-2"
                            style="width: 240px" />
                    </el-form-item>
                </el-form>
            </div>
            <el-button plain type="primary" @click="addSubForm" class="m-2">
                <Icon class="mr-5px" icon="ep:plus" />
                新增触发器
            </el-button>


            <p><strong>执行动作</strong></p>
            <div v-for="(subForm, index) in subFormsTwo" :key="index">
                <p class="m-2" v-if="subFormsTwo.length > 1">
                    <span>执行动作{{ Number(index) + 1 }} &nbsp;&nbsp;</span>
                    <el-button type="danger" :icon="Delete" circle @click="removeSubFormTwo(index)" size="small" />
                </p>
                <el-form inline :model="subForm.commandsVOS" :disabled="formDisabled"
                    :ref="(el) => setSubFormRefTw0(el, index)" :rules="subForm.rules" v-loading="formLoading"
                    label-position="top">
                    <el-form-item label="" prop="businessType" :label-width="formLabelWidth">
                        <el-select v-model="subForm.commandsVOS.businessType" @change="ActionEffect(Number(index))"
                            clearable class="m-2" placeholder="请选择动作" style="width: 240px">
                            <el-option label="产品生效" :value="1" />
                            <el-option label="设备生效" :value="2" />
                        </el-select>
                    </el-form-item>
                    <el-form-item label="" prop="productId" :label-width="formLabelWidth">
                        <el-select v-model="subForm.commandsVOS.productId" clearable
                            @change="ChangeService(subForm.commandsVOS.productId, index)" class="m-2"
                            placeholder="请选择产品" style="width: 240px">
                            <el-option v-for="item in productList" :key="item.id" :label="item.name" :value="item.id" />
                        </el-select>
                    </el-form-item>
                    <el-form-item label="" prop="deviceId" :label-width="formLabelWidth"
                        v-if="subForm.commandsVOS.businessType !== 1">
                        <el-select v-model="subForm.commandsVOS.deviceId" clearable class="m-2" placeholder="请选择设备"
                            style="width: 240px">
                            <el-option v-for="item in deviceDataTwo[index]" :key="item.id" :label="item.deviceName"
                                :value="item.id" />
                        </el-select>
                    </el-form-item>
                    <el-form-item label="" prop="modelId" :label-width="formLabelWidth">
                        <el-select v-model="subForm.commandsVOS.modelId" clearable class="m-2" placeholder="请选择服务"
                            style="width: 240px">
                            <el-option v-for="item in ServiceData[index]" :key="item.id" :label="item.name"
                                :value="item.id" />
                        </el-select>
                    </el-form-item>
                </el-form>
            </div>
            <el-button plain type="primary" @click="addSubFormTwo" class="m-2">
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
import { DICT_TYPE, getStrDictOptions } from '@/utils/dict';
import { Delete, } from '@element-plus/icons-vue'
import { onMounted } from 'vue';
import { addRule, editRule, getRuledetail } from '@/api/Rules/linkage';
import * as projectApi from '@/api/equipment/project'
import { number } from 'vue-types';

const message = useMessage()


/** 查询设备分类列表 */
const classList: any = ref([])
const getClassList = async () => {
    try {
        classList.value = await projectApi.getProjectSimpleList()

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
    conditionsVOS: [],
    commandsVOS: []
})


const formRules: any = reactive({
    ruleName: [{ required: true, message: '规则名称不能为空', trigger: 'blur' }],
    projectId: [{ required: true, message: '不能为空', trigger: 'change' }],
    effectiveTime: [{ required: true, message: '请选择', trigger: 'change' }],
    // specifyWeeksArr: [{ type: 'array',required: formData.effectiveTime == '1', message: '请选择', trigger: 'change' }],
    // specifyTimesArr: [{ required: false, message: '请选择', trigger: 'change' }],
    status: [{ required: true, message: '请选择', trigger: 'change' }],
    triggering: [{ required: true, message: '请选择', trigger: 'change' }],
})




// 条件验证表单
const subFormRefs: any = ref([])
// 设置子表单ref
const setSubFormRef = (el, index) => {
    if (el) {
        subFormRefs.value[index] = el
    }
}

const subForms: any = ref([])
// 子表单B的默认数据
const defaultSubFormData = () => ({
    // id: Date.now() + Math.random(), // 唯一ID
    // 	触发条件列表
    conditionsVOS: {
        // ruleId: '', // 规则id
        productId: '', // 产品id
        deviceId: '', // 设备id
        modelId: '', // 物模型id 属性/命令标识
        conditionType: '', // 触发条件类型
        comparisonMode: '',
        comparisonValue: '',
        // identifier: '', // 属性/命令标识
    },
    // 每个子表单独立的验证规则
    rules: {
        conditionType: [{ required: true, message: '请选择', trigger: 'change' }],
        productId: [{ required: true, message: '请选择', trigger: 'change' }],
        deviceId: [{ required: true, message: '请选择', trigger: 'change' }],
        modelId: [{ required: true, message: '请选择', trigger: 'blur' }],
        comparisonMode: [{ required: true, message: '请选择', trigger: 'change' }],
        comparisonValue: [{ required: true, message: '请选择', trigger: 'change' }],
    }
})
// 添加子表单
const addSubForm = () => {
    subForms.value.push(defaultSubFormData())
    // 等待DOM更新后设置ref
    nextTick(() => {
        subFormRefs.value.length = subForms.value.length
    })
}

// 删除子表单
const removeSubForm = async (index) => {
    if (subForms.value.length <= 1) {
        ElMessage.warning('至少需要保留一个子表单')
        return
    }

    try {
        await ElMessageBox.confirm(
            '确定要删除这个子表单吗？',
            '提示',
            {
                confirmButtonText: '确定',
                cancelButtonText: '取消',
                type: 'warning'
            }
        )
        nextTick(() => {
            subForms.value.splice(index, 1)
            subFormRefs.value.splice(index, 1)
        })

        ElMessage.success('删除成功')
    } catch {
        // 用户取消删除
    }
}

// 验证单个子表单
const validateSubForm = async (index) => {
    const subFormRef = subFormRefs.value[index]
    console.log(subFormRef);

    if (!subFormRef) return

    try {
        await subFormRef.validate()
        ElMessage.success(`条件子表单 ${index + 1} 验证通过`)
    } catch (error) {
        ElMessage.warning(`条件子表单 ${index + 1} 验证失败`)
    }
}



/* 执行动作 */

// 条件验证表单
const subFormRefsTwo: any = ref([])
// 设置子表单ref
const setSubFormRefTw0 = (el, index) => {
    if (el) {
        subFormRefsTwo.value[index] = el
    }
}

const subFormsTwo: any = ref([])
// 子表单B的默认数据
const defaultSubFormDataTwo = () => ({
    // id: Date.now() + Math.random(), // 唯一ID
    // 执行动作列表
    commandsVOS:
    {
        // ruleId: '', // 规则id
        businessType: '', // 业务类型
        productId: '', // 产品id
        deviceId: '', // 设备id
        modelId: '', // 物模型id
        // identifier: '', // 命令标识
    },
    // 每个子表单独立的验证规则
    rules: {
        businessType: [{ required: true, message: '请选择', trigger: 'change' }],
        productId: [{ required: true, message: '请选择', trigger: 'change' }],
        deviceId: [{ required: true, message: '请选择', trigger: 'change' }],
        modelId: [{ required: true, message: '请选择', trigger: 'change' }],
    }

})
// 添加子表单
const addSubFormTwo = () => {
    subFormsTwo.value.push(defaultSubFormDataTwo())
    // 等待DOM更新后设置ref
    nextTick(() => {
        subFormRefsTwo.value.length = subFormsTwo.value.length
    })
}

// 删除子表单
const removeSubFormTwo = async (index) => {
    if (subFormsTwo.value.length <= 1) {
        ElMessage.warning('至少需要保留一个子表单')
        return
    }

    try {
        await ElMessageBox.confirm(
            '确定要删除这个子表单吗？',
            '提示',
            {
                confirmButtonText: '确定',
                cancelButtonText: '取消',
                type: 'warning'
            }
        )

        nextTick(() => {
            subFormsTwo.value.splice(index, 1)
            subFormRefsTwo.value.splice(index, 1)
        })
        ElMessage.success('删除成功')
    } catch {
        // 用户取消删除
    }
}

// 验证单个子表单
const validateSubFormTwo = async (index) => {
    const subFormRefTwo = subFormRefsTwo.value[index]
    console.log(subFormRefTwo);

    if (!subFormRefTwo) return

    try {
        await subFormRefTwo.validate()
        ElMessage.success(`动作子表单 ${index + 1} 验证通过`)
    } catch (error) {
        ElMessage.warning(`动作子表单 ${index + 1} 验证失败`)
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
        // formData.value.conditionsVOS[index].deviceId = ''
        subForms.value[index].conditionsVOS.deviceId = ''
    })
}
const ActionEffect = (index: number) => {
    nextTick(() => {
        // formData.value.commandsVOS[index].deviceId = ''
        subFormsTwo.value[index].commandsVOS.deviceId = ''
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
            // formData.value.conditionsVOS[index].deviceId = ''
            subForms.value[index].conditionsVOS.deviceId = ''
            // formData.value.conditionsVOS[index].modelId = ''
            subForms.value[index].conditionsVOS.modelId = ''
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
            // formData.value.commandsVOS[index].deviceId = ''
            // formData.value.commandsVOS[index].modelId = ''

            subFormsTwo.value[index].commandsVOS.deviceId = ''
            subFormsTwo.value[index].commandsVOS.modelId = ''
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
        conditionsVOS: [],
        commandsVOS: []
    }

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
            // subForms.value.conditionsVOS = formData.value.conditionsVOS
            // subFormsTwo.value.commandsVOS = formData.value.commandsVOS
            for (let index = 0; index < subForms.value.conditionsVOS.length; index++) {
                const element = subForms.value.conditionsVOS[index];
                ChangeProperty(element.productId, index, false)
            }
            for (let index = 0; index < subFormsTwo.value.commandsVOS.length; index++) {
                const element = subFormsTwo.value.commandsVOS[index];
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
    let valid = ref(false);
    console.log(subForms.value);
    console.log(subFormsTwo.value);

    subForms.value.map(item => {
        formData.value.conditionsVOS.push(item.conditionsVOS)
    })
    subFormsTwo.value.map(item => {
        formData.value.commandsVOS.push(item.commandsVOS)
    })

    console.log(formData.value);


    valid.value = await formRefOne.value.validate((valid) => {
        if (!valid) {
            return false;
        } else {
            return true;
        }
    })


    const formBPromises: any[] = [];

    subFormRefs.value.forEach((item, index) => {
        if (item) {
            formBPromises.push(
                new Promise((resolve) => {
                    item.validate((valids, fields) => {
                        if (!valids) {
                            valid.value = false;
                            message.error(`条件子表单-${index + 1}验证失败，请检查字段`);
                            return false;
                        }
                        resolve(valids);
                    });
                })
            );
        }

    });
    subFormRefsTwo.value.forEach((item, index) => {
        if (item) {
            formBPromises.push(
                new Promise((resolve) => {
                    item.validate((valids, fields) => {
                        console.log(valids, 'fields', fields);

                        if (!valids) {
                            valid.value = false;
                            message.error(`动作子表单-${index + 1}验证失败，请检查字段`);
                            return false;
                        }
                        resolve(valids);
                    });
                })
            );
        }
    });

    // 等待所有子表单验证完成
    Promise.all(formBPromises).then(() => {
        if (valid.value) {
            console.log(formData.value);

            submitAllForms();
        }
    });

    if (!valid.value) {
        ElMessage.error('请填写必填项')
        return
    }

    const submitAllForms = async () => {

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
    }

}

const productList: any = ref([]);
const getApi = async () => {

    const getProduct = await getOptionsApi('/iot/product/page?pageNo=1&pageSize=100')
    if (getProduct) {
        productList.value = getProduct.list
    }

}; getApi()


// 初始化时添加一个子表单
addSubForm()
addSubFormTwo()

onMounted(() => {
    // console.log('%c世界没有参天树,我叫蛋黄你记住！👈(^._.^)ﾉ', 'color:red;font-size:4vmax;text-shadow:0 0 5px #000;')


})

</script>
