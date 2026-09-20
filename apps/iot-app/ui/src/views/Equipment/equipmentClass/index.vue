<template>
    <div class='alarmLog'>
        <ContentWrap>
            <!-- 搜索工作栏 -->
            <el-form ref="queryFormRef" :inline="true" :model="queryParams" class="-mb-15px" label-width="68px">
                <el-form-item label="设备名称" prop="name">
                    <el-input v-model="queryParams.name" placeholder="请输入名称" />
                </el-form-item>
                <el-form-item label="状态" prop="status">
                    <el-select v-model="queryParams.status" class="!w-240px" clearable placeholder="请选择状态">
                        <el-option v-for="dict in getIntDictOptions(DICT_TYPE.COMMON_STATUS)" :key="dict.value"
                            :label="dict.label" :value="dict.value" />
                    </el-select>
                </el-form-item>
                <el-form-item label="类型" prop="type">
                    <el-select v-model="queryParams.type" class="!w-240px" clearable placeholder="请选择类型">
                        <el-option v-for="item in categoryApi.DEVICE_CATEGORY_TYPE_OPTIONS" :key="item.value"
                            :label="item.label" :value="item.value" />
                    </el-select>
                </el-form-item>
                <el-form-item label="创建时间" prop="createTime">
                    <el-date-picker v-model="queryParams.createTime"
                        :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]" class="!w-240px"
                        end-placeholder="结束日期" start-placeholder="开始日期" type="daterange"
                        value-format="YYYY-MM-DD HH:mm:ss" />
                </el-form-item>
                <el-form-item>
                    <el-button @click="handleQuery">
                        <Icon class="mr-5px" icon="ep:search" />
                        搜索
                    </el-button>
                    <el-button @click="resetQuery">
                        <Icon class="mr-5px" icon="ep:refresh" />
                        重置
                    </el-button>
                    <el-button plain type="primary" @click="openForm('新增')">
                        <Icon class="mr-5px" icon="ep:plus" />
                        新增
                    </el-button>
                    <el-button :loading="exportLoading" plain type="success" @click="handleExport">
                        <Icon class="mr-5px" icon="ep:download" />
                        导出
                    </el-button>
                    <el-button :disabled="checkedIds.length === 0" plain type="danger" @click="handleDeleteBatch">
                        <Icon class="mr-5px" icon="ep:delete" />
                        批量删除
                    </el-button>
                </el-form-item>
            </el-form>
        </ContentWrap>
        <!-- 列表 -->
        <ContentWrap>
            <el-table v-loading="loading" :data="list" @selection-change="handleRowCheckboxChange">
                <el-table-column align="center" label="设备名称" prop="name" />
                <el-table-column align="center" label="类型" prop="type">
                    <template #default="scope">
                        <el-tag :type="categoryApi.normalizeDeviceCategoryType(scope.row.type) === 'BRAND' ? 'success' : 'info'">
                            {{ categoryApi.getDeviceCategoryTypeLabel(scope.row.type) }}
                        </el-tag>
                    </template>
                </el-table-column>
                <el-table-column align="center" label="显示顺序" prop="sort" />
                <el-table-column align="center" label="状态" prop="status">
                    <template #default="scope">
                        <el-tag v-if="scope.row.status === 1" type="danger">停用</el-tag>
                        <el-tag v-else type="success">正常</el-tag>
                    </template>
                </el-table-column>
                <el-table-column :formatter="dateFormatter" align="center" label="创建时间" prop="createTime" width="180" />

                <el-table-column :width="300" align="center" label="操作">
                    <template #default="scope">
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

    </div>
</template>

<script setup lang='ts'>
import DialogForm from './dialogForm.vue'
import DrawerForm from './drawerForm.vue'
import { dateFormatter } from '@/utils/formatTime'
import { DICT_TYPE, getIntDictOptions } from '@/utils/dict'
import download from '@/utils/download'
import * as categoryApi from '@/api/equipment/equipmentClass/index'


defineOptions({ name: 'EquipmentClass' })

const message = useMessage() // 消息弹窗

const loading = ref(true) // 列表的加载中
const total = ref(0) // 列表的总页数
const list = ref([]) // 列表的数据
const queryParams = reactive({
    pageNo: 1,
    pageSize: 10,
    name: '',
    type: '',
    status: '',
    createTime: ''
})
const queryFormRef = ref() // 搜索的表单
const exportLoading = ref(false) // 导出的加载中

/** 查询设备分类列表 */
const getList = async () => {
    loading.value = true
    try {
        const data = await categoryApi.getDeviceCategoryPage(queryParams)
        console.log(data);

        list.value = data
        total.value = data.length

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
        await categoryApi.deleteDeviceCategory(id)
        message.success('删除成功')
        // 刷新列表
        await getList()
    } catch { }
}

/** 批量删除按钮操作 */
const checkedIds = ref<number[]>([])
const handleRowCheckboxChange = (rows: any[]) => {
    checkedIds.value = rows.map((row) => row.id)
}

const handleDeleteBatch = async () => {
    try {
        // 删除的二次确认
        await message.delConfirm()
        // 发起批量删除
        await categoryApi.deleteDeviceCategoryList(checkedIds.value)
        message.success('批量删除成功')
        // 刷新列表
        await getList()
    } catch { }
}

/** 导出按钮操作 */
const handleExport = async () => {
    try {
        // 导出的二次确认
        await message.exportConfirm()
        // 发起导出
        exportLoading.value = true
        const data = await categoryApi.exportDeviceCategory(queryParams)
        download.excel(data, '设备分类数据.xls')
    } catch {
    } finally {
        exportLoading.value = false
    }
}

/** 初始化 */
onMounted(() => {
    getList()
})

</script>

<style scoped></style>
