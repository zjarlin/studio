<template>
    <Dialog v-model="dialogVisible" :title="dialogTitle" :draggable="false">
        <el-form ref="formRef" :model="formData" :rules="formRules" label-position="top">
            <el-row :gutter="20">
                <el-col :span="12">
                    <el-form-item label="预警规则名称" prop="alertRuleName">
                        <el-input v-model="formData.alertRuleName" placeholder="请输入" />
                    </el-form-item>
                </el-col>
                <el-col :span="12">
                    <el-form-item label="关联项目" prop="projectId">
                        <el-select v-model="formData.projectId" placeholder="请选择" @change="handleChange">
                            <el-option v-for="item in props.classList" :key="item.id" :label="item.name"
                                :value="item.id"></el-option>
                        </el-select>
                    </el-form-item>
                </el-col>
            </el-row>
            <el-row :gutter="20">
                <!-- <el-col :span="12">
                    <el-form-item label="设备分类" prop="deviceId">
                        <el-input v-model="formData.deviceId" placeholder="请输入" />
                    </el-form-item>
                </el-col> -->
                <el-col :span="12">
                    <el-form-item label="关联设备" prop="deviceId">
                        <el-select v-model="formData.deviceId" placeholder="请选择" @change="handleDeviceChange">
                            <el-option v-for="item in devlist" :key="item.id" :label="item.deviceName"
                                :value="item.id"></el-option>
                        </el-select>
                    </el-form-item>
                </el-col>
            </el-row>
            <!-- <el-row :gutter="20">
                <el-col :span="12">
                    <el-form-item label="预警阈值" prop="warningLabel">
                        <el-checkbox-group v-model="formData.warningLabel">
                            <el-checkbox label="水电" name="type">水电</el-checkbox>
                        </el-checkbox-group>
                    </el-form-item>
                </el-col>
            </el-row> -->
        </el-form>
        <p class="mb-10px"><strong>预警阈值:</strong>{{ formData.warningLabel }}</p>
        <el-card class="box-card" shadow="never">
            <template #header>
                <div class="card-header">
                    <el-checkbox v-model="formData.mom" :true-label="'1'" :false-label="'0'" label="环比上月均值" size="large"
                        @change="checkedChange(formData.mom, 'mom')" />
                </div>
            </template>
            <div>
                <span>1.用电阈值</span>
                <p>
                    <span>根据各房屋上月每日用电均值进行设置，超出日常值</span>
                    <span class="input-val">
                        <input type="number" min="0" max="100" step="5" placeholder="请输入"
                            v-model="formData.momElectric">
                        <span>%</span>
                    </span>
                    <span>进行自动预警提醒；</span>
                </p>
            </div>
            <div>
                <span>2.用水阈值</span>
                <p>
                    <span>根据各房屋上月每日用水均值进行设置，超出日常值</span>
                    <span class="input-val">
                        <input type="number" min="0" max="100" step="5" placeholder="请输入" v-model="formData.momWater">
                        <span>%</span>
                    </span>
                    <span>进行自动预警提醒；</span>
                </p>
            </div>
            <div>
                <span>3.余额阈值</span>
                <p>
                    <span>根据该用户水电账户余额低于</span>
                    <span class="input-val">
                        <input type="number" min="0" max="100" step="5" placeholder="请输入" v-model="formData.momBalance">
                        <span>元</span>
                    </span>
                    <span>时进行自动预警提醒；</span>
                </p>
            </div>
        </el-card>
        <el-card class="box-card" shadow="never">
            <template #header>
                <div class="card-header">
                    <el-checkbox v-model="formData.yoy" :true-label="'1'" :false-label="'0'" label="同比去年该月均值"
                        size="large" @change="checkedChange(formData.yoy, 'yoy')" />
                </div>
            </template>
            <div>
                <span>1.用电阈值</span>
                <p>
                    <span>根据各房屋上月每日用电均值进行设置，超出日常值</span>
                    <span class="input-val">
                        <input type="number" min="0" max="100" step="5" placeholder="请输入"
                            v-model="formData.yoyElectric">
                        <span>%</span>
                    </span>
                    <span>进行自动预警提醒；</span>
                </p>
            </div>
            <div>
                <span>2.用水阈值</span>
                <p>
                    <span>根据各房屋上月每日用水均值进行设置，超出日常值</span>
                    <span class="input-val">
                        <input type="number" min="0" step="5" placeholder="请输入" v-model="formData.yoyWater">
                        <span>%</span>
                    </span>
                    <span>进行自动预警提醒；</span>
                </p>
            </div>
            <div>
                <span>3.余额阈值</span>
                <p>
                    <span>根据该用户水电账户余额低于</span>
                    <span class="input-val">
                        <input type="number" min="0" step="5" placeholder="请输入" v-model="formData.yoyBalance">
                        <span>元</span>
                    </span>
                    <span>时进行自动预警提醒；</span>
                </p>
            </div>
        </el-card>
        <template #footer>
            <el-button type="primary" plain @click="cancel">取消</el-button>
            <el-button type="primary" @click="confirm">保存</el-button>
        </template>
    </Dialog>
</template>

<script setup lang='ts'>
import { ref, onMounted, } from 'vue';
import * as equipmentApi from '@/api/equipment/equipmentx/index';


import { getConfig, setSave } from '@/api/Electricity/warning';


const props: any = defineProps({
    classList: Array,
})

const devlist = ref([])
const handleChange = async (id: any) => {
    try {
        const data = await equipmentApi.getEquipmentPage({ pageNo: 1, pageSize: 100, projectId: id })
        devlist.value = data.list
        console.log(devlist.value);

    } finally {

    }
}



const formData: any = ref({
    mom: 0, // 0 默认值。
    momElectric: '',
    momWater: '',
    momBalance: '',
    yoy: 0, // 0 默认值。
    yoyElectric: '',
    yoyWater: '',
    yoyBalance: '',
    warningLabel: '水电',
    alertRuleName: '',
    projectId: '',
    deviceId: '',
})

const formRules = reactive({
    ruleName: [{ required: true, message: '不能为空', trigger: 'blur' }],
    checkboxGroup: [{ required: true, message: '不能为空', trigger: 'blur' }],
})

const getData = async () => {
    try {
        const res = await getConfig({})
        console.log(res);
        if (res) {
            formData.value = res;
            handleChange(formData.value.projectId)
        }

    } finally {
        console.log('',);
    }

}


const checkedChange = async (value, type) => {
    console.log(value, type);
    if (type == 'mom') {
        formData.value.mom = value
    } else {
        formData.value.yoy = value
    }
}


const cancel = async () => {
    ElMessage.info('取消保存')
    formData.value.mom = '0'
    formData.value.yoy = '0'
    dialogVisible.value = false
    // await setSave(formData.value)
    // await getData()
}
const confirm = async () => {
    await setSave(formData.value)
    await getData()
    dialogVisible.value = false
    ElMessage.success('保存成功')
}



/** 打开弹窗 */
const dialogVisible = ref();
const dialogTitle = ref('');
const formType = ref('');
const formLoading = ref(false);
const open = async (type: string, id?: number) => {
    dialogVisible.value = true
    dialogTitle.value = type
    formType.value = type
    formData.value = {
        mom: 0, // 0 默认值。
        momElectric: '',
        momWater: '',
        momBalance: '',
        yoy: 0, // 0 默认值。
        yoyElectric: '',
        yoyWater: '',
        yoyBalance: '',
        warningLabel: '',
        alertRuleName: '',
        projectId: '',
        deviceId: '',
    }

    // 修改时，设置数据
    if (id) {
        formLoading.value = true
        try {
            await getData()
        } finally {
            formLoading.value = false
        }
    }
}

defineExpose({ open })

// 根据选择判断水电还是温度
function handleDeviceChange(deviceId) {
    // 通过 deviceId 在 devlist 中找到对应的完整 item
    const selectedItem: any = devlist.value.find((item: any) => item.id === deviceId);

    if (selectedItem) {
        console.log('选中的完整数据:', selectedItem.categoryName);
        if (selectedItem.categoryName == '水表' || selectedItem.categoryName == '电表') {
            formData.value.warningLabel = ' 水电'
        } else {
            formData.value.warningLabel = ' ' + selectedItem.categoryName
        }
    }
}

onMounted(() => {
    // getData()

})

</script>

<style lang="scss" scoped>
.box-card {
    margin-bottom: 20px;
    box-sizing: border-box;

    ::v-deep(.el-card__header) {
        padding: 0px 20px;
    }

    .card-header {
        height: 50px;
        line-height: 50px;
    }

    div {
        width: 100%;
        padding-bottom: 10px;
        box-sizing: border-box;

        p {
            padding: 5px;
            box-sizing: border-box;

            .input-val {
                margin: 0 10px;
                display: inline-block;
                width: 115px;
                height: 32px;
                border: 1px solid #2499F8;
                box-sizing: border-box;

                input {
                    text-align: center;
                    width: 80px;
                    margin: 0;
                    border: none;
                    outline: none;
                }

                span:nth-child(2) {
                    width: 33px;
                    height: 100%;
                    display: inline-block;
                    padding: 5px 10px;
                    text-align: center;
                    background-color: #2499F833;
                    border-left: 1px solid #2499F8;
                    box-sizing: border-box;
                }
            }
        }
    }
}
</style>
