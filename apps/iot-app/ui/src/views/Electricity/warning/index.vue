<template>
    <el-row :gutter="7">
        <el-col :span="4">
            <ContentWrap class="h-85vh">
                <header class="flex items-center mb-10px ">
                    <span class="mr-5px "
                        style="width: 3px;height: 15px;background-color: #3472FA;display: inline-block;"></span>
                    <strong>项目名称</strong>
                </header>
                <div class="tenant-list flex flex-wrap px-10px">
                    <div class="tenant-item flex items-center p-5px w-100%"
                        :class="{ 'tenantAct': tenantAct == item.id }" v-for="item in classList" :key="item.id"
                        @click="handleChange(item.id)">
                        <Icon icon="ep:avatar" class="mr-5px " :size="14"></Icon>
                        <span class="tenant-item__label text-14px">{{ item.name }}</span>
                        <el-tag class="tenant-item__type" type="primary" effect="plain" size="small">项目</el-tag>
                    </div>
                </div>
            </ContentWrap>
        </el-col>
        <el-col :span="20">
            <ContentWrap class="h-85vh">
                <el-form ref="queryFormRef" :inline="true" :model="queryParams">
                    <div class="flex items-center justify-between">
                        <div>
                            <el-form-item label="预警规则名称" prop="alertRuleName">
                                <el-input v-model="queryParams.alertRuleName" class="!w-180px" placeholder="请输入" />
                            </el-form-item>
                            <el-form-item label="设备id" prop="deviceId">
                                <el-input v-model="queryParams.deviceId" class="!w-180px" placeholder="请输入" />
                            </el-form-item>
                        </div>
                        <div>
                            <el-form-item>
                                <el-button type="primary" @click="handleQuery">
                                    <Icon class="mr-5px" icon="ep:search" />
                                    查询
                                </el-button>
                                <el-button @click="resetQuery" color="#FE993A" style="color: #fff;">
                                    <Icon class="mr-5px" icon="ep:refresh" />
                                    重置
                                </el-button>
                            </el-form-item>
                        </div>
                    </div>
                </el-form>
                <div class="flex items-center mb-10px">
                    <el-button type="primary" @click="openForm('新增')">
                        <Icon class="mr-5px" icon="ep:plus" />
                        新增配置
                    </el-button>
                    <el-button :disabled="checkedIds.length === 0" type="danger" @click="handleAllDelete">
                        <Icon class="mr-5px" icon="ep:delete" />
                        批量删除
                    </el-button>
                </div>
                <el-table v-loading="loading" border :data="list" row-key="id"
                    @selection-change="handleSelectionChange">
                    <el-table-column type="selection" width="55" align="center" />
                    <el-table-column label="预警规则名称" prop="alertRuleName" />
                    <el-table-column label="设备id" prop="deviceId" />
                    <el-table-column label="设备预警阈值" prop="warningLabel" />
                    <el-table-column label="操作">
                        <template #default="scope">
                            <el-button size="small" type="primary" link
                                @click="openForm('修改', scope.row)">编辑</el-button>
                            <el-button size="small" link type="danger"
                                @click="handleDelete(scope.row.id)">删除</el-button>
                        </template>
                    </el-table-column>
                </el-table>
                <!-- 分页 -->
                <Pagination v-model:limit="queryParams.pageSize" v-model:page="queryParams.pageNo" :total="total"
                    @pagination="getList" />
            </ContentWrap>
        </el-col>
    </el-row>


    <DialogForm ref="formRef" @success="getList()" :classList="classList" />
</template>

<script setup lang='ts'>
import { getPage, remove, removeAll } from '@/api/Electricity/warning'
import DialogForm from './dialogForm.vue'
import * as projectApi from '@/api/equipment/project'



const message = useMessage() // 消息弹窗

const tenantAct = ref('')
const classList: any = ref([])
const getclass = async () => {
    classList.value = await projectApi.getProjectSimpleList()
    if (classList.value.length > 0) {
        handleChange(classList.value[0].id)
    } else {
        getList()
    }
}; getclass()

const handleChange = (value: any) => {
    tenantAct.value = value
    queryParams.projectId = value
    getList()
}



const loading = ref(true) // 列表的加载中
const total = ref(0) // 列表的总页数
const list: any = ref([]) // 列表的数据


const queryFormRef = ref() // 搜索的表单
const queryParams = reactive({
    pageNo: 1,
    pageSize: 10,
    alertRuleName: '',
    deviceId: '',
    projectId: ''
})
/** 搜索按钮操作 */
const handleQuery = () => {
    queryParams.pageNo = 1
    getList()
}

/** 重置按钮操作 */
const resetQuery = () => {
    queryFormRef.value.resetFields()
    handleQuery()
}
/** 查询分页列表 */
const getList = async () => {
    loading.value = true
    try {
        const res = await getPage(queryParams)
        console.log(res);
        if (res) {
            list.value = res.list
            total.value = res.total
        }

    } finally {
        loading.value = false
    }
}

/** 删除按钮操作 */
const handleDelete = async (id: number) => {
    try {
        // 删除的二次确认
        await message.delConfirm()
        // 发起删除
        await remove(id)
        message.success('删除成功')
        // 刷新列表
        await getList()
    } catch { }
}

/** 添加/修改操作 */
const formRef = ref()
const openForm = (type: string, row?: any) => {
    formRef.value.open(type, row)
}

/** 批量删除按钮操作 */
const checkedIds = ref<number[]>([])
const handleSelectionChange = (rows: any[]) => {
    checkedIds.value = rows.map((row) => row.id)

}

const handleAllDelete = async () => {
    try {
        // 删除的二次确认

        // 发起批量删除
        await removeAll(checkedIds.value)
        // 刷新列表
        await getList()
    } catch { }
}


onMounted(() => {
    getList()

})

</script>

<style scoped>
.tenant-item {
    cursor: pointer;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
}

.tenantAct {
    width: 100%;
    color: #fff;
    background-color: #3472FA;
}

.tenant-item__label {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.tenant-item__type {
    flex: none;
    height: 20px;
    line-height: 18px;
    padding: 0 5px;
}

.tenantAct .tenant-item__type {
    color: #fff;
    border-color: rgba(255, 255, 255, 0.65);
    background: rgba(255, 255, 255, 0.12);
}
</style>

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
