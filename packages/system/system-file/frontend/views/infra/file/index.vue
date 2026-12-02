<template>
    <!-- 搜索 -->
    <!--
    「基础设施」目录的 URL 写在别的页面（`parent: '/infra'`），本页只写 parentName + name。
    一个目录里只要有一个页面钉了 URL，整组页面都跟着走；目录的 URL 属于应用的路由命名空间，
    拆包 / 缺包都不会让它换 URL，system_menu 的旧目录行与目录上的角色授权因此不会失效。
    本页在菜单树里的字段（path / hidden / permission 等）也写在下面这个 v-meta 里，
    改本页不会动目录，也不会动别的页面；「这页长什么样、会不会被缓存」（layout / mobileFooter / keepAlive）
    属于组件选项，写在 defineOptions 里 —— v-meta 只是兼容别名，门禁会报。
  -->
    <ContentWrap v-meta="{ parentName: '基础设施', name: '文件管理' }">
        <el-form class="-mb-15px" :model="queryParams" ref="queryFormRef" :inline="true" label-width="68px">
            <el-form-item label="文件路径" prop="path">
                <el-input v-model="queryParams.path" placeholder="请输入文件路径" clearable @keyup.enter="handleQuery"
                    class="!w-240px" />
            </el-form-item>
            <el-form-item label="文件类型" prop="type" width="80">
                <el-input v-model="queryParams.type" placeholder="请输入文件类型" clearable @keyup.enter="handleQuery"
                    class="!w-240px" />
            </el-form-item>
            <el-form-item label="创建时间" prop="createTime">
                <el-date-picker v-model="queryParams.createTime" value-format="YYYY-MM-DD HH:mm:ss" type="daterange"
                    start-placeholder="开始日期" end-placeholder="结束日期"
                    :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]" class="!w-240px" />
            </el-form-item>
            <el-form-item>
                <el-button @click="handleQuery">
                    <Icon icon="ep:search" class="mr-5px" /> 搜索
                </el-button>
                <el-button @click="resetQuery">
                    <Icon icon="ep:refresh" class="mr-5px" /> 重置
                </el-button>
                <el-button type="primary" plain @click="openForm">
                    <Icon icon="ep:upload" class="mr-5px" /> 上传文件
                </el-button>
                <el-button type="danger" plain :disabled="checkedIds.length === 0" @click="handleDeleteBatch"
                    v-if="$hasPermi(['infra:file:delete'])">
                    <Icon icon="ep:delete" class="mr-5px" /> 批量删除
                </el-button>
            </el-form-item>
        </el-form>
    </ContentWrap>

    <!-- 列表 -->
    <ContentWrap>
        <el-table v-loading="loading" :data="list" @selection-change="handleRowCheckboxChange">
            <el-table-column type="selection" width="55" />
            <el-table-column label="文件名" align="center" prop="name" :show-overflow-tooltip="true" />
            <el-table-column label="文件路径" align="center" prop="path" :show-overflow-tooltip="true" />
            <el-table-column label="URL" align="center" prop="url" :show-overflow-tooltip="true" />
            <el-table-column label="文件大小" align="center" prop="size" width="120" :formatter="fileSizeFormatter" />
            <el-table-column label="文件类型" align="center" prop="type" width="180px" />
            <el-table-column label="文件内容" align="center" prop="url" width="110px">
                <template #default="{ row }">
                    <el-image v-if="row.type?.includes('image')" class="h-80px w-80px" lazy :src="contentUrl(row.url)"
                        :preview-src-list="[contentUrl(row.url)]" preview-teleported fit="cover" />
                    <el-link v-else-if="row.type?.includes('pdf')" type="primary" :href="contentUrl(row.url)"
                        :underline="false" target="_blank">预览</el-link>
                    <el-link v-else type="primary" download :href="contentUrl(row.url)" :underline="false"
                        target="_blank">下载</el-link>
                </template>
            </el-table-column>
            <el-table-column label="上传时间" align="center" prop="createTime" width="180" :formatter="dateFormatter" />
            <el-table-column label="操作" align="center">
                <template #default="scope">
                    <el-button link type="primary" @click="copyToClipboard(contentUrl(scope.row.url))">
                        复制链接
                    </el-button>
                    <el-button link type="danger" @click="handleDelete(scope.row.id)"
                        v-if="$hasPermi(['infra:file:delete'])">
                        删除
                    </el-button>
                </template>
            </el-table-column>
        </el-table>
        <!-- 分页 -->
        <Pagination :total="total" v-model:page="queryParams.pageNo" v-model:limit="queryParams.pageSize"
            @pagination="getList" />
    </ContentWrap>

    <!-- 表单弹窗：添加/修改 -->
    <FileForm ref="formRef" @success="getList" />
</template>
<script lang="ts" setup>
import type { EntityId } from '@zjarlin/ui-foundation/types/api'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { FileLibraryService, type FileRecord } from '@zjarlin/system-file-ui/shared'

import { resolveApiFileUrl } from '@zjarlin/system-file-ui/shared'
import { dateFormatter, fileSizeFormatter } from '@zjarlin/ui-foundation/time/format-time'
import FileForm from './FileForm.vue'
// 接口经注入的 service 取实现：页面不认 URL，也不认传输。
const file = useService(FileLibraryService)

defineOptions({ name: 'InfraFile' })

/** 后端返回的是 /infra/file/content/{id} 相对路径，需补 apiBase 前缀才能经代理访问后端。 */
const contentUrl = (url?: string | null): string => resolveApiFileUrl(url)

const message = useMessage() // 消息弹窗
const { t } = useI18n() // 国际化

const loading = ref(true) // 列表的加载中
const total = ref(0) // 列表的总页数
const list = ref<FileRecord[]>([])
const queryParams = reactive({
    pageNo: 1,
    pageSize: 10,
    name: undefined,
    type: undefined,
    path: undefined,
    createTime: []
})
const queryFormRef = ref() // 搜索的表单

/** 查询列表 */
const getList = async () => {
    loading.value = true
    try {
        const data = await file.getFilePage(queryParams)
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
const openForm = () => {
    formRef.value.open()
}

/** 复制到剪贴板方法 */
const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text).then(() => {
        message.success('复制成功')
    })
}

/** 删除按钮操作 */
const handleDelete = async (id: EntityId) => {
    try {
        // 删除的二次确认
        await message.delConfirm()
        // 发起删除
        await file.deleteFile(id)
        message.success(t('common.delSuccess'))
        // 刷新列表
        await getList()
    } catch { }
}

/** 批量删除按钮操作 */
const checkedIds = ref<EntityId[]>([])
const handleRowCheckboxChange = (rows: FileRecord[]) => {
    checkedIds.value = rows.map((row) => row.id)
}

const handleDeleteBatch = async () => {
    try {
        // 删除的二次确认
        await message.delConfirm()
        // 发起批量删除
        await file.deleteFileList(checkedIds.value)
        message.success(t('common.delSuccess'))
        // 刷新列表
        await getList()
    } catch { }
}

/** 初始化 **/
onMounted(() => {
    getList()
})
</script>
