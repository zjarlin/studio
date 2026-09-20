<template>
    <ContentWrap>
        <div class="flex justify-between items-center">
            <strong style="font-size: 16px;border-left: 3px solid #000;padding-left: 8px;">推送人</strong>
            <el-form class="-mb-15px" :inline="true">
                <el-form-item>
                    <el-button type="primary" plain @click="$router.push('/system/user')">
                        <Icon class="mr-5px" icon="ep:plus" />
                        新增用户s
                    </el-button>
                    <el-button type="primary" @click="openImport()">
                        <Icon class="mr-5px" icon="ep:download" />
                        导入用户
                    </el-button>
                    <el-button :loading="exportLoading" plain type="success" @click="handleExport">
                        <Icon class="mr-5px" icon="ep:upload" />
                        导出用户
                    </el-button>
                    <el-button :disabled="checkedIds.length === 0" plain type="danger" @click="handleAllDelete">
                        <Icon class="mr-5px" icon="ep:delete" />
                        批量删除
                    </el-button>
                </el-form-item>
            </el-form>
        </div>
    </ContentWrap>
    <el-row :gutter="20">
        <!-- 左侧租户 -->
        <el-col :span="4">
            <ContentWrap class="h-1/1">
                <div class="flex items-center justify-between mb-10px">
                    <strong style="font-size: 16px;border-left: 3px solid #000;padding-left: 8px;">项目名称</strong>
                </div>
                <div class="tenant-list flex flex-wrap px-10px">
                    <div class="tenant-item flex items-center p-5px w-100%"
                        :class="{ 'tenantAct': tenantAct == item.id }" v-for="item in tenants" :key="item.id"
                        @click="handleChange(item.id)">
                        <Icon icon="ep:avatar" class="mr-5px " :size="14"></Icon>
                        <span class="text-14px">{{ item.name }}</span>
                    </div>
                </div>
            </ContentWrap>
        </el-col>
        <el-col :span="20">
            <ContentWrap>
                <div class="flex justify-between items-center ">
                    <el-form ref="queryFormRef" :inline="true" :model="queryParams" >
                    <el-form-item label="推送人姓名" prop="nickname">
                        <el-input v-model="queryParams.nickname" class="!w-180px" placeholder="请输入" />
                    </el-form-item>
                    <el-form-item label="手机号码" prop="mobile">
                        <el-input v-model="queryParams.mobile" class="!w-180px" placeholder="请输入" />
                    </el-form-item>
                    <el-form-item label="邮箱地址" prop="email">
                        <el-input v-model="queryParams.email" class="!w-180px" placeholder="请输入" />
                    </el-form-item>
                    <el-form-item label="最后上线时间" prop="createTime">
                        <el-input v-model="queryParams.createTime" class="!w-180px" placeholder="请输入" />
                    </el-form-item>
                    <el-form-item>
                        <el-button @click="handleQuery">
                            <Icon class="mr-5px" icon="ep:search" />
                            查询
                        </el-button>
                        <el-button @click="resetQuery">
                            <Icon class="mr-5px" icon="ep:refresh" />
                            重置
                        </el-button>
                    </el-form-item>
                </el-form>

                    <!-- <el-input v-model="queryParams.nickname" @input="handleQuery" @clear="queryParams.nickname = ''"
                        class="!w-240px" placeholder="请输入名称" /> -->
                </div>
                <el-table v-loading="loading" border :data="list" row-key="id">
                    <el-table-column label="推送人姓名" prop="nickname" />
                    <el-table-column label="手机号码" prop="mobile" />
                    <el-table-column label="邮箱地址" prop="email" />
                    <el-table-column label="上线时间" prop="createTime">
                        <template #default="scope">
                            {{ formatTime(scope.row.createTime, 'yyyy-MM-dd HH:mm:ss') }}
                        </template>
                    </el-table-column>
                    <el-table-column label="操作">
                        <template #default="scope">
                            <el-button size="small" type="primary" link
                                @click="openForm('修改', scope.row)">编辑</el-button>
                            <el-button size="small" link type="danger" disabled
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


    <DrawerForm ref="formRef" @success="getList" />

</template>

<script setup lang="ts">
import * as equipmentApi from '@/api/equipment/equipmentx/index';

import { deleteRuleConfig, getRuleConfigPage } from '@/api/alarm/rule';
import DrawerForm from './drawerForm.vue';
import * as UserApi from '@/api/system/user';
import { formatTime } from '@/utils';
import { DICT_TYPE, getDictOptions } from '@/utils/dict';
import download from '@/utils/download'
import * as TenantApi from '@/api/system/tenant'
import { getVisitTenantId, setVisitTenantId } from '@/utils/auth'
import { useFixedDeviceCategory } from '@/hooks/iot/useFixedDeviceCategory'





const message = useMessage() // 消息弹窗
const { applyCategoryFilter } = useFixedDeviceCategory('combustible', '可燃气体探测器')

const tenantAct: any = ref(0)
const tenants: any = ref([])

const handleChange = (id: any) => {
    tenantAct.value = id
    getList()
    // 设置访问租户 ID
    setVisitTenantId(id)
    // 提示切换成功
    const tenant = tenants.value.find((item) => item.id === id)
    if (tenant) {
        message.success(`切换当前租户为: ${tenant.name}`)
    }
}


const badgeLiist = reactive([
    { name: "在线", value: 1 },
    { name: "离线", value: 2 },
    { name: "故障", value: 3 },
    { name: "未激活", value: 3 },
])
const getStatusCount = async () => {
    const res = await equipmentApi.getStatusCount(await applyCategoryFilter({}))

    badgeLiist[0].value = res.state1
    badgeLiist[1].value = res.state2
    badgeLiist[2].value = res.state3
    badgeLiist[3].value = res.state0
};


const loading = ref(true) // 列表的加载中
const total = ref(0) // 列表的总页数
const list: any = ref([]) // 列表的数据

const queryFormRef = ref()
const queryParams = reactive({
    pageNo: 1,
    pageSize: 10,
    nickname: '',
    email:'',
    mobile:'',
    createTime:'',
})
/** 搜索按钮操作 */
const handleQuery = () => {
    console.log(queryParams);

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
        const res = await UserApi.getUserPage(queryParams)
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
        await deleteRuleConfig(id)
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
        await equipmentApi.deleteEquipmentList(checkedIds.value)
        // 刷新列表
        await getList()
    } catch { }
}

/** 导入操作 */
const importRef = ref()
const openImport = () => {
    importRef.value.open()
}

/** 导出按钮操作 */
const exportLoading = ref(false)
const handleExport = async () => {
    try {
        // 导出的二次确认

        // 发起导出
        exportLoading.value = true
        const data = await equipmentApi.exportEquipment(queryParams)
        download.excel(data, '设备数据.xls')
    } catch {
    } finally {
        exportLoading.value = false
    }
}

/** 初始化 */
onMounted(async() => {
    getList()

    getStatusCount()
    tenants.value = await TenantApi.getTenantList()

})

</script>


<style scoped>
.tenant-item {
  cursor: pointer;
}

.tenantAct {
  width: 100%;
  color: #fff;
  background-color: #3472FA;
}
</style>

<style lang="scss" scoped>
/* 用户列表 */
.user-main {
    padding: 10px 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    box-sizing: border-box;
}

.user-main div {
    padding-bottom: 5px;
}

.user-footer {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    box-sizing: border-box;
}

.badge-item {
    width: 50%;
    text-align: center;
    padding: 10px;
    display: flex;
    /* justify-content: center; */
    align-items: center;
    font-size: 14px;
}

.badge-item:nth-child(1) .circle {
    background: #00d1ff;
}

.badge-item:nth-child(2) .circle {
    background: #9d9d9d;
}

.badge-item:nth-child(3) .circle {
    background: #dfb111;
}

.badge-item:nth-child(4) .circle {
    background: #e83333;
}

.circle {
    width: 10px;
    height: 10px;
    border-radius: 50%;
}

.text {
    margin-left: 10px;
}


.box-card {
    flex: 3;
    box-sizing: border-box;
}


.card-header {
    height: 10px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    box-sizing: border-box;
}


::v-deep(.el-card__body) {
    padding: 10px;
}

.card-main {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: space-between;
    box-sizing: border-box;
}
</style>
