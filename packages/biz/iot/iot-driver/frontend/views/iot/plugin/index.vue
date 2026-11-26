<!-- TODO @haohao：搞到 config 目录，会不会更好哈 -->
<template>
    <ContentWrap v-meta="{ parentName: '物联网', name: '驱动插件' }">
        <!-- 搜索工作栏 -->
        <el-form class="-mb-15px" :model="queryParams" ref="queryFormRef" :inline="true" label-width="68px">
            <el-form-item label="驱动名称" prop="name">
                <el-input v-model="queryParams.name" placeholder="请输入驱动名称" clearable @keyup.enter="handleQuery"
                    class="!w-240px" />
            </el-form-item>
            <el-form-item label="状态" prop="status">
                <el-select v-model="queryParams.status" placeholder="请选择状态" clearable @change="handleQuery"
                    class="!w-240px">
                    <el-option v-for="dict in getIntDictOptions(DICT_TYPE.IOT_PLUGIN_STATUS)" :key="dict.value"
                        :label="dict.label" :value="dict.value" />
                </el-select>
            </el-form-item>
            <el-form-item class="float-right !mr-0 !mb-0">
                <el-button-group>
                    <el-button :type="viewMode === 'card' ? 'primary' : 'default'" @click="viewMode = 'card'">
                        <Icon icon="ep:grid" />
                    </el-button>
                    <el-button :type="viewMode === 'list' ? 'primary' : 'default'" @click="viewMode = 'list'">
                        <Icon icon="ep:list" />
                    </el-button>
                </el-button-group>
            </el-form-item>
            <el-form-item>
                <el-button @click="handleQuery">
                    <Icon icon="ep:search" class="mr-5px" /> 搜索
                </el-button>
                <el-button @click="resetQuery">
                    <Icon icon="ep:refresh" class="mr-5px" /> 重置
                </el-button>
                <el-button plain @click="handleReload" v-if="$hasPermi(['iot:plugin-config:update'])">
                    <Icon icon="ep:refresh-right" class="mr-5px" /> 重新加载
                </el-button>
                <el-button plain @click="openBatchImport" v-if="$hasPermi(['iot:plugin-config:update'])">
                    <Icon icon="ep:upload" class="mr-5px" /> 批量上传
                </el-button>
                <el-button type="primary" plain @click="openForm('create')"
                    v-if="$hasPermi(['iot:plugin-config:create'])">
                    <Icon icon="ep:plus" class="mr-5px" /> 新增
                </el-button>
            </el-form-item>
        </el-form>
    </ContentWrap>

    <!-- 列表 -->
    <ContentWrap>
        <template v-if="viewMode === 'list'">
            <el-table v-loading="loading" :data="list" :stripe="true" :show-overflow-tooltip="true">
                <el-table-column label="驱动名称" align="center" prop="name" />
                <el-table-column label="驱动编码" align="center" prop="pluginKey" />
                <el-table-column label="协议" align="center" prop="protocol" />
                <el-table-column label="jar 包" align="center" prop="fileName" />
                <el-table-column label="文件服务 URL" align="center" prop="fileUrl" min-width="180">
                    <template #default="scope">
                        <el-tag :type="scope.row.fileUrl ? 'success' : 'info'" effect="plain">
                            {{ scope.row.fileUrl ? '已上传' : '未上传' }}
                        </el-tag>
                    </template>
                </el-table-column>
                <el-table-column label="SHA-256" align="center" prop="sha256" min-width="140">
                    <template #default="scope">
                        <span class="font-mono text-xs">{{ shortSha256(scope.row.sha256) }}</span>
                    </template>
                </el-table-column>
                <el-table-column label="版本号" align="center" prop="version" />
                <el-table-column label="部署方式" align="center" prop="deployType">
                    <template #default="scope">
                        <dict-tag :type="DICT_TYPE.IOT_PLUGIN_DEPLOY_TYPE" :value="scope.row.deployType" />
                    </template>
                </el-table-column>
                <el-table-column label="状态" align="center" prop="status">
                    <template #default="scope">
                        <el-tag :type="scope.row.status === 1 ? 'success' : 'info'" effect="plain">
                            {{ scope.row.status === 1 ? '启用' : '禁用' }}
                        </el-tag>
                    </template>
                </el-table-column>
                <el-table-column label="注册" align="center" width="92">
                    <template #default="scope">
                        <el-tag :type="driverRegisteredTagType(scope.row.registered)" effect="plain">
                            {{ driverRegisteredLabel(scope.row.registered) }}
                        </el-tag>
                    </template>
                </el-table-column>
                <el-table-column label="自检" align="center" min-width="120">
                    <template #default="scope">
                        <el-tooltip :content="scope.row.health?.message || '尚未执行驱动自检'" placement="top">
                            <el-tag :type="driverHealthTagType(scope.row.health)" effect="plain">
                                {{ driverHealthStatusLabel(scope.row.health) }}
                            </el-tag>
                        </el-tooltip>
                    </template>
                </el-table-column>
                <el-table-column label="创建时间" align="center" prop="createTime" :formatter="dateFormatter"
                    width="180px" />
                <el-table-column label="操作" align="center" min-width="120px">
                    <template #default="scope">
                        <el-button link type="primary" @click="openDetail(scope.row.id)"
                            v-if="$hasPermi(['iot:plugin-config:query'])">
                            查看
                        </el-button>
                        <el-button link type="success" :loading="isTestingDriver(scope.row.pluginKey)"
                            @click="handleDriverTest(scope.row)" v-if="$hasPermi(['iot:plugin-config:query'])">
                            测试
                        </el-button>
                        <el-button link type="primary" @click="openForm('update', scope.row.id)"
                            v-if="$hasPermi(['iot:plugin-config:update'])">
                            编辑
                        </el-button>
                        <el-button v-if="(scope.row.status !== 1) && ($hasPermi(['iot:plugin-config:update']))" link
                            type="success" @click="handleStatusChange(scope.row, 1)">
                            启用
                        </el-button>
                        <el-button v-else-if="$hasPermi(['iot:plugin-config:update'])" link type="warning"
                            @click="handleStatusChange(scope.row, 0)">
                            禁用
                        </el-button>
                        <el-button link type="danger" @click="handleDelete(scope.row.id)"
                            v-if="$hasPermi(['iot:plugin-config:delete'])">
                            删除
                        </el-button>
                    </template>
                </el-table-column>
            </el-table>
        </template>
        <template v-if="viewMode === 'card'">
            <el-row :gutter="16">
                <el-col v-for="item in list" :key="item.id" :xs="24" :sm="12" :md="12" :lg="6" class="mb-4">
                    <el-card class="h-full transition-colors relative overflow-hidden" :body-style="{ padding: '0' }">
                        <div class="p-4 relative">
                            <!-- 标题区域 -->
                            <div class="flex items-center mb-3">
                                <div class="mr-2.5 flex items-center">
                                    <el-image :src="defaultIconUrl" class="w-[18px] h-[18px]" />
                                </div>
                                <div class="text-[16px] font-600 flex-1">{{ item.name }}</div>
                                <div class="inline-flex items-center">
                                    <div class="w-1 h-1 rounded-full mr-1.5" :class="item.status === 1
                                            ? 'bg-[var(--el-color-success)]'
                                            : 'bg-[var(--el-color-danger)]'
                                        ">
                                    </div>
                                    <el-text class="!text-xs font-bold"
                                        :type="item.status === 1 ? 'success' : 'danger'">
                                        {{ item.status === 1 ? '启用' : '禁用' }}
                                    </el-text>
                                </div>
                            </div>

                            <!-- 信息区域 -->
                            <div class="flex items-center text-[14px]">
                                <div class="flex-1">
                                    <div class="mb-2.5 last:mb-0">
                                        <span class="text-[#717c8e] mr-2.5">驱动编码</span>
                                        <span class="text-[#0b1d30] whitespace-normal break-all">
                                            {{ item.pluginKey }}
                                        </span>
                                    </div>
                                    <div class="mb-2.5 last:mb-0">
                                        <span class="text-[#717c8e] mr-2.5">jar 包</span>
                                        <span class="text-[#0b1d30]">{{ item.fileName || '-' }}</span>
                                    </div>
                                    <div class="mb-2.5 last:mb-0">
                                        <span class="text-[#717c8e] mr-2.5">文件服务</span>
                                        <el-tag :type="item.fileUrl ? 'success' : 'info'" effect="plain" size="small">
                                            {{ item.fileUrl ? '已上传' : '未上传' }}
                                        </el-tag>
                                    </div>
                                    <div class="mb-2.5 last:mb-0">
                                        <span class="text-[#717c8e] mr-2.5">注册</span>
                                        <el-tag :type="driverRegisteredTagType(item.registered)" effect="plain"
                                            size="small">
                                            {{ driverRegisteredLabel(item.registered) }}
                                        </el-tag>
                                    </div>
                                    <div class="mb-2.5 last:mb-0">
                                        <span class="text-[#717c8e] mr-2.5">自检</span>
                                        <el-tooltip :content="item.health?.message || '尚未执行驱动自检'" placement="top">
                                            <el-tag :type="driverHealthTagType(item.health)" effect="plain"
                                                size="small">
                                                {{ driverHealthStatusLabel(item.health) }}
                                            </el-tag>
                                        </el-tooltip>
                                    </div>
                                    <div class="mb-2.5 last:mb-0">
                                        <span class="text-[#717c8e] mr-2.5">协议</span>
                                        <span class="text-[#0b1d30]">{{ item.protocol || '-' }}</span>
                                    </div>
                                    <div class="mb-2.5 last:mb-0">
                                        <span class="text-[#717c8e] mr-2.5">版本号</span>
                                        <span class="text-[#0b1d30]">{{ item.version || '-' }}</span>
                                    </div>
                                    <div class="mb-2.5 last:mb-0">
                                        <span class="text-[#717c8e] mr-2.5">SHA-256</span>
                                        <span class="text-[#0b1d30] font-mono text-xs">{{ shortSha256(item.sha256)
                                            }}</span>
                                    </div>
                                    <div class="mb-2.5 last:mb-0">
                                        <span class="text-[#717c8e] mr-2.5">部署方式</span>
                                        <dict-tag :type="DICT_TYPE.IOT_PLUGIN_DEPLOY_TYPE" :value="item.deployType" />
                                    </div>
                                </div>
                            </div>

                            <!-- 分隔线 -->
                            <el-divider class="!my-3" />

                            <!-- 按钮 -->
                            <div class="grid grid-cols-5 gap-2 px-0">
                                <el-button class="!ml-0 !px-2 !h-[32px] text-[13px]" type="primary" plain
                                    @click="openForm('update', item.id)" v-if="$hasPermi(['iot:plugin-config:update'])">
                                    <Icon icon="ep:edit-pen" class="mr-1" />
                                    编辑
                                </el-button>
                                <el-button class="!ml-0 !px-2 !h-[32px] text-[13px]" type="warning" plain
                                    @click="openDetail(item.id)">
                                    <Icon icon="ep:view" class="mr-1" />
                                    详情
                                </el-button>
                                <el-button class="!ml-0 !px-2 !h-[32px] text-[13px]" type="success" plain
                                    :loading="isTestingDriver(item.pluginKey)" @click="handleDriverTest(item)"
                                    v-if="$hasPermi(['iot:plugin-config:query'])">
                                    <Icon icon="ep:connection" class="mr-1" />
                                    测试
                                </el-button>
                                <el-button class="!ml-0 !px-2 !h-[32px] text-[13px]"
                                    :type="item.status === 1 ? 'warning' : 'success'" plain
                                    @click="handleStatusChange(item, item.status === 1 ? 0 : 1)"
                                    v-if="$hasPermi(['iot:plugin-config:update'])">
                                    <Icon :icon="item.status === 1 ? 'ep:remove' : 'ep:circle-check'" class="mr-1" />
                                    {{ item.status === 1 ? '禁用' : '启用' }}
                                </el-button>
                                <el-button class="!ml-0 !px-2 !h-[32px] text-[13px]" type="danger" plain
                                    @click="handleDelete(item.id)" v-if="$hasPermi(['iot:plugin-config:delete'])">
                                    <Icon icon="ep:delete" />
                                </el-button>
                            </div>
                        </div>
                    </el-card>
                </el-col>
            </el-row>
        </template>

        <!-- 分页 -->
        <Pagination :total="total" v-model:page="queryParams.pageNo" v-model:limit="queryParams.pageSize"
            @pagination="getList" />
    </ContentWrap>

    <!-- 表单弹窗：添加/修改 -->
    <PluginConfigForm ref="formRef" @success="getList" />
    <PluginBatchImportForm ref="batchImportRef" @success="getList" />
    <DriverTestCurlDialog ref="testCurlDialogRef" />
</template>

<script setup lang="ts">
import { DICT_TYPE, getIntDictOptions } from '@zjarlin/system-dict-ui/dict'
import { dateFormatter } from '@zjarlin/ui-foundation/time/format-time'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { IotDriverService, PluginConfigService, type PluginConfigVO } from '../../../../shared/index.ts'
import DriverTestCurlDialog from './DriverTestCurlDialog.vue'
import PluginBatchImportForm from './PluginBatchImportForm.vue'
import PluginConfigForm from './PluginConfigForm.vue'
import {
    driverHealthStatusLabel,
    driverHealthTagType,
    driverRegisteredLabel,
    driverRegisteredTagType
} from './driver-health.ts'
import { getLoadedDriverTestCurls } from './driverTestCurl.ts'

/** IoT 驱动包配置 列表 */
defineOptions({ name: 'IoTPlugin' })

const pluginService = useService(PluginConfigService)
const driverService = useService(IotDriverService)
const message = useMessage() // 消息弹窗
const { t } = useI18n() // 国际化

const loading = ref(true) // 列表的加载中
const list = ref<PluginConfigVO[]>([]) // 列表的数据
const total = ref(0) // 列表的总页数
const queryParams = reactive({
    pageNo: 1,
    pageSize: 10,
    name: undefined,
    status: undefined
})
const queryFormRef = ref() // 搜索的表单
const defaultIconUrl = ref('/src/assets/svgs/iot/card-fill.svg') // 默认驱动图标
const viewMode = ref<'card' | 'list'>('card') // 视图模式状态
const testCurlDialogRef = ref()
const batchImportRef = ref()
const testingDriverKeys = ref<string[]>([])

/** 查询列表 */
const getList = async () => {
    loading.value = true
    try {
        const data = await pluginService.getPluginConfigPage(queryParams)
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

/** 批量上传驱动包 */
const openBatchImport = () => {
    batchImportRef.value.open()
}

/** 打开详情 */
const { push } = useRouter()
const openDetail = (id: number) => {
    push({ name: 'IoTPluginDetail', params: { id } })
}

/** 删除按钮操作 */
const handleDelete = async (id: number) => {
    try {
        // 删除的二次确认
        await message.delConfirm()
        // 发起删除
        await pluginService.deletePluginConfig(id)
        message.success(t('common.delSuccess'))
        // 刷新列表
        await getList()
    } catch { }
}

/** 重新加载已启用驱动包 */
const handleReload = async () => {
    try {
        await message.confirm('确认要重新加载已启用驱动包吗?')
        await pluginService.reloadPluginConfig()
        message.success('重新加载成功')
        await getList()
    } catch { }
}

/** 测试驱动运行状态 */
const handleDriverTest = async (row: PluginConfigVO) => {
    if (!row.pluginKey) {
        message.warning('驱动编码为空，无法测试')
        return
    }
    setDriverTesting(row.pluginKey, true)
    try {
        const health = await driverService.testDriver(row.pluginKey)
        row.health = health
        if (health.status === 'UP') {
            message.success(health.message || '驱动自检通过')
        } else {
            message.warning(health.message || '驱动自检未通过')
        }
    } catch (error) {
        message.error('驱动自检失败')
    } finally {
        setDriverTesting(row.pluginKey, false)
    }
}

/** 处理状态变更 */
const handleStatusChange = async (row: PluginConfigVO, status: number) => {
    try {
        // 修改状态的二次确认
        const text = status === 1 ? '启用' : '禁用'
        await message.confirm('确认要"' + text + '"驱动包吗?')
        const testCurls = status === 1 ? [] : await getLoadedDriverTestCurls(row.pluginKey)
        await pluginService.updatePluginStatus({
            id: row.id,
            status
        })
        message.success('更新状态成功')
        await getList()
        if (status !== 1) {
            testCurlDialogRef.value?.open(row.name, testCurls)
        }
    } catch (error) {
        if (error !== 'cancel' && error !== 'close') {
            message.error('更新状态失败')
        }
    }
}

const shortSha256 = (sha256?: string) => {
    if (!sha256) {
        return '-'
    }
    return sha256.length > 16 ? `${sha256.slice(0, 8)}...${sha256.slice(-8)}` : sha256
}

const isTestingDriver = (pluginKey?: string) => {
    return !!pluginKey && testingDriverKeys.value.includes(pluginKey)
}

const setDriverTesting = (pluginKey: string, testing: boolean) => {
    if (testing) {
        testingDriverKeys.value = Array.from(new Set([...testingDriverKeys.value, pluginKey]))
        return
    }
    testingDriverKeys.value = testingDriverKeys.value.filter((item) => item !== pluginKey)
}

/** 初始化 **/
onMounted(() => {
    getList()
})
</script>
