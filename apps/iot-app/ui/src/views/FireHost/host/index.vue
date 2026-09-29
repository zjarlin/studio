<template>
    <ContentWrap>
        <el-form ref="queryFormRef" :inline="true" :model="queryParams" class="-mb-15px" label-width="auto">
            <el-form-item label="设备名称" prop="deviceName">
                <el-input v-model="queryParams.deviceName" clearable class="!w-240px" placeholder="请输入设备名称" />
            </el-form-item>
            <el-form-item label="设备编码" prop="deviceKey">
                <el-input v-model="queryParams.deviceKey" clearable class="!w-240px" placeholder="请输入设备编码" />
            </el-form-item>
            <el-form-item label="激活时间" prop="activeTime">
                <el-date-picker v-model="queryParams.activeTime" clearable
                    :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]" class="!w-240px"
                    end-placeholder="结束日期" start-placeholder="开始日期" type="daterange"
                    value-format="YYYY-MM-DD HH:mm:ss" />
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
                <el-button plain type="primary" @click="openForm('新增')">
                    <Icon class="mr-5px" icon="ep:plus" />
                    新增
                </el-button>
            </el-form-item>
        </el-form>
    </ContentWrap>

    <ContentWrap>
        <el-table v-loading="loading" :data="list">
            <el-table-column type="selection" width="55" align="center" />
            <el-table-column align="center" label="所属产品" prop="productName" />
            <el-table-column align="center" label="设备名称" prop="deviceName" />
            <el-table-column align="center" label="设备编码" prop="deviceKey" />
            <el-table-column align="center" label="设备状态" prop="state">
                <template #default="scope">
                    <dict-tag :type="DICT_TYPE.IOT_DEVICE_STATE" :value="scope.row.state" />
                </template>
            </el-table-column>
            <el-table-column align="center" label="启用状态" prop="enableStatus">
                <template #default="scope">
                    <dict-tag :type="DICT_TYPE.IOT_DEVICE_ENABLE_STATUS" :value="scope.row.enableStatus" />
                </template>
            </el-table-column>
            <el-table-column align="center" label="激活时间" prop="activeTime">
                <template #default="scope">
                    {{ formatTime(scope.row.activeTime, 'yyyy-MM-dd HH:mm:ss') }}
                </template>
            </el-table-column>
            <el-table-column align="center" label="上线时间" prop="createTime">
                <template #default="scope">
                    {{ formatTime(scope.row.createTime, 'yyyy-MM-dd HH:mm:ss') }}
                </template>
            </el-table-column>
            <el-table-column :width="200" align="center" label="操作">
                <template #default="scope">
                    <el-button link type="primary"
                        @click="$router.push({ path: '/FireHost/host/details', query: { id: scope.row.id } })">
                        查看
                    </el-button>
                    <el-button link type="primary" @click="openForm('修改', scope.row)">
                        编辑
                    </el-button>
                    <el-button link type="danger" @click="handleDelete(scope.row.id)">
                        删除
                    </el-button>
                </template>
            </el-table-column>
        </el-table>
        <!-- 分页 -->
        <Pagination v-model:limit="queryParams.pageSize" v-model:page="queryParams.pageNo" :total="total"
            @pagination="getList" />
    </ContentWrap>

    <DrawerForm ref="formRef" @success="getList" />
    <!-- 表单弹窗：添加/修改 -->
    <!-- <DialogForm ref="formRef" @success="getList" /> -->
</template>

<script setup lang='ts'>
import { formatTime } from '@/utils';
import { DICT_TYPE } from '@/utils/dict';
// import DialogForm from './dialogForm.vue';
import DrawerForm from './drawerForm.vue';
import * as equipmentApi from '@/api/equipment/equipmentx/index';
import { useFixedDeviceCategory } from '@/hooks/iot/useFixedDeviceCategory'


const message = useMessage() // 消息弹窗

const loading = ref(true) // 列表的加载中
const total = ref(0) // 列表的总页数
const list = ref([]) // 列表的数据
const { applyCategoryFilter } = useFixedDeviceCategory('fireHost', '消防主机')
const queryParams = reactive({
    pageNo: 1,
    pageSize: 10,
    deviceName: '',
    deviceKey: '',
    categoryId: '',
    activeTime: '',
})
const queryFormRef = ref() // 搜索的表单

/** 查询列表 */
const getList = async () => {
    loading.value = true;
    try {
        // const res = await getHostPageApi(queryParams)
        await applyCategoryFilter(queryParams)
        const res = await equipmentApi.getEquipmentPage(queryParams) || []
        list.value = res.list
        total.value = res.total

    } finally {
        loading.value = false
    }
}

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

/** 添加/修改操作 */
const formRef = ref()
const openForm = (type: string, row?: any) => {
    formRef.value.open(type, row)
}


/** 删除按钮操作 */
const handleDelete = async (id: number) => {
    try {
        // 删除的二次确认
        await message.delConfirm()
        // 发起删除
        await equipmentApi.deleteEquipment(id)

        message.success('删除成功')
        // 刷新列表
        await getList()
    } catch { }
}


/** 初始化 */
onMounted(async () => {
    getList()
})

</script>

<style scoped></style>
