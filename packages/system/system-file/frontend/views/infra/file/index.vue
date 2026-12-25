<template>
    <!-- 搜索 -->
    <!--
    只写两项：URL 由文件位置决定 —— 本文件在 `frontend/views/infra/file/` 下，所以页面是 `/infra/file`、
    目录是 `/infra`。同目录页面都在 `infra/` 里，文件夹名就是答案：拆包 / 缺包 / 改中文名都不会换 URL，
    system_menu 的旧目录行与目录授权因此不会失效。
    本页在菜单树里的字段（path / hidden / permission 等）加在下面这个 v-meta 里；
    「这页长什么样、会不会被缓存」（layout / keepAlive）属于组件选项，
    写在 defineOptions 里 —— v-meta 只是兼容别名，门禁会报。
  -->
    <ContentWrap v-meta="{ parentName: '基础设施', name: '文件管理' }">
        <UiForm class="-mb-15px" :model="queryParams" ref="queryFormRef" :inline="true" label-width="68px">
            <UiFormItem label="文件路径" prop="path">
                <UiInput v-model="queryParams.path" placeholder="请输入文件路径" clearable @keyup.enter="handleQuery"
                    class="!w-240px" />
            </UiFormItem>
            <UiFormItem label="文件类型" prop="type" width="80">
                <UiInput v-model="queryParams.type" placeholder="请输入文件类型" clearable @keyup.enter="handleQuery"
                    class="!w-240px" />
            </UiFormItem>
            <UiFormItem label="创建时间" prop="createTime">
                <UiDatePicker v-model="queryParams.createTime" value-format="YYYY-MM-DD HH:mm:ss" type="daterange"
                    start-placeholder="开始日期" end-placeholder="结束日期"
                    :default-time="[new Date('1 00:00:00'), new Date('1 23:59:59')]" class="!w-240px" />
            </UiFormItem>
            <UiFormItem>
                <UiButton @click="handleQuery">
                    <Icon icon="ep:search" class="mr-5px" /> 搜索
                </UiButton>
                <UiButton @click="resetQuery">
                    <Icon icon="ep:refresh" class="mr-5px" /> 重置
                </UiButton>
                <UiButton type="primary" plain @click="openForm">
                    <Icon icon="ep:upload" class="mr-5px" /> 上传文件
                </UiButton>
                <UiButton type="danger" plain :disabled="checkedIds.length === 0" @click="handleDeleteBatch"
                    v-if="$hasPermi(['infra:file:delete'])">
                    <Icon icon="ep:delete" class="mr-5px" /> 批量删除
                </UiButton>
            </UiFormItem>
        </UiForm>
    </ContentWrap>
    <!-- 列表 -->
    <ContentWrap>
        <UiTable v-loading="loading" :data="list" @selection-change="handleRowCheckboxChange">
            <UiTableColumn type="selection" width="55" />
            <UiTableColumn label="文件名" align="center" prop="name" :show-overflow-tooltip="true" />
            <UiTableColumn label="文件路径" align="center" prop="path" :show-overflow-tooltip="true" />
            <UiTableColumn label="URL" align="center" prop="url" :show-overflow-tooltip="true" />
            <UiTableColumn label="文件大小" align="center" prop="size" width="120" :formatter="fileSizeFormatter" />
            <UiTableColumn label="文件类型" align="center" prop="type" width="180px" />
            <UiTableColumn label="文件内容" align="center" prop="url" width="110px">
                <template #default="{ row }">
                    <UiImage v-if="row.type?.includes('image')" class="h-80px w-80px" lazy :src="contentUrl(row.url)"
                        :preview-src-list="[contentUrl(row.url)]" preview-teleported fit="cover" />
                    <UiLink v-else-if="row.type?.includes('pdf')" type="primary" :href="contentUrl(row.url)"
                        :underline="false" target="_blank">预览</UiLink>
                    <UiLink v-else type="primary" download :href="contentUrl(row.url)" :underline="false"
                        target="_blank">下载</UiLink>
                </template>
            </UiTableColumn>
            <UiTableColumn label="上传时间" align="center" prop="createTime" width="180" :formatter="dateFormatter" />
            <UiTableColumn label="操作" align="center">
                <template #default="scope">
                    <UiButton link type="primary" @click="copyFileLink(scope.row.url)">
                        复制链接
                    </UiButton>
                    <UiButton link type="danger" @click="handleDelete(scope.row.id)"
                        v-if="$hasPermi(['infra:file:delete'])">
                        删除
                    </UiButton>
                </template>
            </UiTableColumn>
        </UiTable>
        <!-- 分页 -->
        <Pagination :total="total" v-model:page="queryParams.pageNo" v-model:limit="queryParams.pageSize"
            @pagination="getList" />
    </ContentWrap>
    <!-- 表单弹窗：添加/修改 -->
    <FileForm ref="formRef" @success="getList" />
</template>
<script lang="ts" setup>
import { UiForm, UiFormItem, UiInput, UiDatePicker, UiButton, UiTable, UiTableColumn, UiImage, UiLink } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import type { EntityId } from '@zjarlin/grm-db-core'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { FileLibraryService, type FileRecord } from '@zjarlin/system-file-ui/shared'
import { absoluteApiFileUrl, copyTextToClipboard, resolveApiFileUrl } from '@zjarlin/system-file-ui/shared'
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
/**
 * 复制文件内容地址。
 *
 * 两个都是真实故障点，不是顺手加固：
 *
 * 1. **必须复制绝对地址**。`contentUrl()` 给 `<img>` / `<a>` 用的是相对路径
 *    （`/admin-api/infra/file/content/{id}`），页内加载靠浏览器按当前 origin 解析没问题；
 *    但复制出去的地址要被粘到新标签页、企业微信或工单里 —— 那里没有「当前文档」，
 *    相对路径会变成 `water-treatment.lyokm.cn/admin-api/...` 之外的另一个站点路径，
 *    症状正是「复制了但打不开」。
 * 2. **失败必须说出口**。`navigator.clipboard` 在非安全上下文（内网 http、IP 直连）
 *    直接是 undefined，旧写法 `.then(...)` 连 `catch` 都没有，于是「什么都没复制
 *    却弹复制成功」。`copyTextToClipboard` 内部兜到 `execCommand`，两条都失败才抛。
 */
const copyFileLink = async (url?: string | null) => {
    const link = absoluteApiFileUrl(url)
    if (link === '') {
        message.error('这条文件没有可复制的内容地址')
        return
    }
    try {
        await copyTextToClipboard(link)
        message.success('复制成功')
    } catch {
        message.error('复制失败：请手动选中链接复制')
    }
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
