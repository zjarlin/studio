<template>
    <!-- 搜索工作栏 -->
    <ContentWrap v-meta="{ parentName: '系统管理', name: '字典管理' }">
        <el-form ref="queryFormRef" :inline="true" :model="queryParams" class="-mb-15px" label-width="68px">
            <el-form-item label="字典名称" prop="name">
                <el-input v-model="queryParams.name" class="!w-240px" clearable placeholder="请输入字典名称"
                    @keyup.enter="handleQuery" />
            </el-form-item>
            <el-form-item label="字典类型" prop="type">
                <el-input v-model="queryParams.type" class="!w-240px" clearable placeholder="请输入字典类型"
                    @keyup.enter="handleQuery" />
            </el-form-item>
            <el-form-item label="业务包" prop="ownerPackage">
                <el-input v-model="queryParams.ownerPackage" class="!w-240px" clearable placeholder="请输入所属业务包"
                    @keyup.enter="handleQuery" />
            </el-form-item>
            <el-form-item label="状态" prop="status">
                <el-select v-model="queryParams.status" class="!w-240px" clearable placeholder="请选择字典状态">
                    <el-option v-for="dict in getIntDictOptions(DICT_TYPE.COMMON_STATUS)" :key="dict.value"
                        :label="dict.label" :value="dict.value" />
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
                <el-button v-if="$hasPermi(['system:dict:create'])" plain type="primary" @click="openForm('create')">
                    <Icon class="mr-5px" icon="ep:plus" />
                    新增
                </el-button>
                <el-button v-if="$hasPermi(['system:dict:export'])" :loading="exportLoading" plain type="success"
                    @click="handleExport">
                    <Icon class="mr-5px" icon="ep:download" />
                    导出
                </el-button>
                <el-button v-if="$hasPermi(['system:dict:delete'])" :disabled="checkedIds.length === 0" plain
                    type="danger" @click="handleDeleteBatch">
                    <Icon class="mr-5px" icon="ep:delete" />
                    批量删除
                </el-button>
            </el-form-item>
        </el-form>
    </ContentWrap>

    <!-- 列表 -->
    <ContentWrap>
        <el-table v-loading="loading" :data="list" @selection-change="handleRowCheckboxChange">
            <el-table-column type="selection" width="55" />
            <el-table-column align="center" label="字典名称" prop="name" show-overflow-tooltip />
            <el-table-column align="center" label="字典类型" prop="type" width="300" />
            <el-table-column align="center" label="所属业务包" prop="ownerPackage" show-overflow-tooltip width="180" />
            <el-table-column align="center" label="状态" prop="status">
                <template #default="scope">
                    <dict-tag :type="DICT_TYPE.COMMON_STATUS" :value="scope.row.status" />
                </template>
            </el-table-column>
            <el-table-column align="center" label="备注" prop="remark" />
            <el-table-column :formatter="dateFormatter" align="center" label="创建时间" prop="createTime" width="180" />
            <el-table-column align="center" label="操作">
                <template #default="scope">
                    <el-button v-if="$hasPermi(['system:dict:update'])" link type="primary"
                        @click="openForm('update', scope.row.id)">
                        修改
                    </el-button>
                    <router-link :to="{ name: 'SystemDictData', params: { dictType: scope.row.type } }">
                        <el-button link type="primary">数据</el-button>
                    </router-link>
                    <el-button v-if="$hasPermi(['system:dict:delete'])" link type="danger"
                        @click="handleDelete(scope.row.id)">
                        删除
                    </el-button>
                </template>
            </el-table-column>
        </el-table>
        <!-- 分页 -->
        <Pagination v-model:limit="queryParams.pageSize" v-model:page="queryParams.pageNo" :total="total"
            @pagination="getList" />
    </ContentWrap>

    <!-- 表单弹窗：添加/修改 -->
    <DictTypeForm ref="formRef" @success="getList" />
</template>

<script lang="ts" setup>
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { DictTypeService } from '@zjarlin/system-dict-ui/shared'

import { DICT_TYPE, getIntDictOptions } from '@zjarlin/system-dict-ui/dict'
import download from '@zjarlin/ui-foundation/file/download'
import { dateFormatter } from '@zjarlin/ui-foundation/time/format-time'
import type { DictTypeVO } from '@zjarlin/system-dict-ui/shared'
import DictTypeForm from './DictTypeForm.vue'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const dictType = useService(DictTypeService)

defineOptions({ name: 'SystemDictType' })

const message = useMessage() // 消息弹窗
const { t } = useI18n() // 国际化

const loading = ref(true) // 列表的加载中
const total = ref(0) // 列表的总页数
const list = ref<DictTypeVO[]>([]) // 字典表格数据
const queryParams = reactive({
    pageNo: 1,
    pageSize: 10,
    name: '',
    type: '',
    ownerPackage: '',
    status: undefined,
    createTime: []
})
const queryFormRef = ref() // 搜索的表单
const exportLoading = ref(false) // 导出的加载中

/** 查询字典类型列表 */
const getList = async () => {
    loading.value = true
    try {
        const data = await dictType.getDictTypePage(queryParams)
        list.value = data.list
        total.value = data.total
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
const openForm = (type: string, id?: number) => {
    formRef.value.open(type, id)
}

/** 删除按钮操作 */
const handleDelete = async (id: number) => {
    try {
        // 删除的二次确认
        await message.delConfirm()
        // 发起删除
        await dictType.deleteDictType(id)
        message.success(t('common.delSuccess'))
        // 刷新列表
        await getList()
    } catch { }
}

/** 批量删除按钮操作 */
const checkedIds = ref<number[]>([])
const handleRowCheckboxChange = (rows: DictTypeVO[]) => {
    checkedIds.value = rows.map((row) => row.id)
}

const handleDeleteBatch = async () => {
    try {
        // 删除的二次确认
        await message.delConfirm()
        // 发起批量删除
        await dictType.deleteDictTypeList(checkedIds.value)
        message.success(t('common.delSuccess'))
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
        const data = await dictType.exportDictType(queryParams)
        download.excel(data, '字典类型.xls')
    } catch {
    } finally {
        exportLoading.value = false
    }
}

/** 初始化 **/
onMounted(() => {
    getList()
})
</script>
