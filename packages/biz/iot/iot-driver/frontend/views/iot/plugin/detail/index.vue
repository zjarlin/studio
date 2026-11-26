<template>
    <div v-meta="{ parentName: '物联网', name: '插件详情', path: '/iot/plugin/detail/:id', hidden: true }">
        <div class="flex items-start justify-between">
            <div>
                <el-col>
                    <el-row>
                        <span class="text-xl font-bold">驱动包配置</span>
                    </el-row>
                </el-col>
            </div>
        </div>
        <ContentWrap class="mt-10px">
            <el-descriptions :column="2" direction="horizontal">
                <el-descriptions-item label="驱动名称">
                    {{ pluginConfig.name || '-' }}
                </el-descriptions-item>
                <el-descriptions-item label="驱动编码">
                    {{ pluginConfig.pluginKey || '-' }}
                </el-descriptions-item>
                <el-descriptions-item label="版本号">
                    {{ pluginConfig.version || '-' }}
                </el-descriptions-item>
                <el-descriptions-item label="协议">
                    {{ pluginConfig.protocol || '-' }}
                </el-descriptions-item>
                <el-descriptions-item label="jar 包">
                    {{ pluginConfig.fileName || '-' }}
                </el-descriptions-item>
                <el-descriptions-item label="文件服务路径">
                    <el-link v-if="pluginConfig.fileUrl" :href="pluginConfig.fileUrl" target="_blank" type="primary">
                        {{ formatStorageObjectPath(pluginConfig.fileUrl) }}
                    </el-link>
                    <span v-else>-</span>
                </el-descriptions-item>
                <el-descriptions-item label="SHA-256">
                    <span class="font-mono text-xs">{{ pluginConfig.sha256 || '-' }}</span>
                </el-descriptions-item>
                <el-descriptions-item label="状态">
                    <el-tag :type="pluginConfig.status === 1 ? 'success' : 'info'" effect="plain">
                        {{ pluginConfig.status === 1 ? '启用' : '禁用' }}
                    </el-tag>
                </el-descriptions-item>
                <el-descriptions-item label="注册">
                    <el-tag :type="driverRegisteredTagType(pluginConfig.registered)" effect="plain">
                        {{ driverRegisteredLabel(pluginConfig.registered) }}
                    </el-tag>
                </el-descriptions-item>
                <el-descriptions-item label="生命周期">
                    {{ pluginConfig.lifecycleState || '-' }}
                </el-descriptions-item>
                <el-descriptions-item label="自检">
                    <el-tooltip :content="pluginConfig.health?.message || '尚未执行驱动自检'" placement="top">
                        <el-tag :type="driverHealthTagType(pluginConfig.health)" effect="plain">
                            {{ driverHealthStatusLabel(pluginConfig.health) }}
                        </el-tag>
                    </el-tooltip>
                </el-descriptions-item>
                <el-descriptions-item label="自检时间">
                    {{ formatDateTime(pluginConfig.health?.checkTime) }}
                </el-descriptions-item>
                <el-descriptions-item label="自检耗时">
                    {{ formatDuration(pluginConfig.health?.durationMillis) }}
                </el-descriptions-item>
                <el-descriptions-item label="自检说明">
                    {{ pluginConfig.health?.message || '-' }}
                </el-descriptions-item>
                <el-descriptions-item label="驱动描述">
                    {{ pluginConfig.description || '-' }}
                </el-descriptions-item>
            </el-descriptions>
        </ContentWrap>
        <ContentWrap class="mt-10px">
            <el-button type="warning" plain @click="handleImport" v-if="$hasPermi(['iot:plugin-config:update'])">
                <Icon icon="ep:upload" /> 上传驱动 jar
            </el-button>
            <el-button :type="pluginConfig.status === 1 ? 'warning' : 'success'" plain :disabled="pluginConfig.id <= 0"
                @click="handleStatusChange(pluginConfig.status === 1 ? 0 : 1)"
                v-if="$hasPermi(['iot:plugin-config:update'])">
                <Icon :icon="pluginConfig.status === 1 ? 'ep:remove' : 'ep:circle-check'" />
                {{ pluginConfig.status === 1 ? '禁用驱动' : '启用驱动' }}
            </el-button>
            <el-button type="success" plain :disabled="!pluginConfig.pluginKey" :loading="testingDriver"
                @click="handleDriverTest" v-if="$hasPermi(['iot:plugin-config:query'])">
                <Icon icon="ep:connection" /> 测试驱动
            </el-button>
            <el-button type="primary" plain :disabled="!pluginConfig.pluginKey" @click="handleOpenTestCurl"
                v-if="$hasPermi(['iot:plugin-config:query'])">
                <Icon icon="ep:document-copy" /> 测试 curl
            </el-button>
        </ContentWrap>
    </div>

    <!-- 驱动 jar 上传对话框 -->
    <PluginImportForm ref="importFormRef" :id="pluginConfig.id" @success="getPluginConfig(pluginConfig.id)" />
    <DriverTestCurlDialog ref="testCurlDialogRef" />
</template>

<script lang="ts" setup>
import { formatStorageObjectPath } from '@zjarlin/system-file-ui/shared'
import { formatDate } from '@zjarlin/ui-foundation/time/format-time'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import {
    IotDriverService,
    PluginConfigService,
    type IotDriverTestCurlVO,
    type PluginConfigVO
} from '../../../../../shared/index.ts'
import DriverTestCurlDialog from '../DriverTestCurlDialog.vue'
import {
    driverHealthStatusLabel,
    driverHealthTagType,
    driverRegisteredLabel,
    driverRegisteredTagType
} from '../driver-health.ts'
import { getLoadedDriverTestCurls } from '../driverTestCurl.ts'
import PluginImportForm from './PluginImportForm.vue'

defineOptions({ name: 'IoTPluginDetail' })

const pluginService = useService(PluginConfigService)
const driverService = useService(IotDriverService)
const message = useMessage()
const route = useRoute()
const testCurlDialogRef = ref()
const testingDriver = ref(false)
const pluginConfig = ref<PluginConfigVO>({
    id: 0,
    pluginKey: '',
    name: '',
    description: '',
    version: '',
    status: 0,
    deployType: 0,
    fileName: '',
    type: 0,
    protocol: '',
    configSchema: '',
    config: '',
    script: ''
})

/** 获取驱动包配置 */
const getPluginConfig = async (id: number) => {
    pluginConfig.value = await pluginService.getPluginConfig(id)
}

/** 测试驱动运行状态 */
const handleDriverTest = async () => {
    if (!pluginConfig.value.pluginKey) {
        message.warning('驱动编码为空，无法测试')
        return
    }
    testingDriver.value = true
    try {
        const health = await driverService.testDriver(pluginConfig.value.pluginKey)
        pluginConfig.value.health = health
        if (health.status === 'DOWN' && health.message?.includes('未注册')) {
            pluginConfig.value.registered = false
        }
        if (health.status === 'UP') {
            message.success(health.message || '驱动自检通过')
        } else {
            message.warning(health.message || '驱动自检未通过')
        }
    } catch (error) {
        message.error('驱动自检失败')
    } finally {
        testingDriver.value = false
    }
}

/** 处理状态变更 */
const handleStatusChange = async (status: number) => {
    if (pluginConfig.value.id <= 0) {
        return
    }
    try {
        // 修改状态的二次确认
        const text = status === 1 ? '启用' : '禁用'
        await message.confirm('确认要"' + text + '"驱动包吗?')
        const testCurls = status === 1 ? [] : await getLoadedDriverTestCurls(pluginConfig.value.pluginKey)
        await pluginService.updatePluginStatus({
            id: pluginConfig.value.id,
            status
        })
        message.success('更新状态成功')
        // 获取配置
        await getPluginConfig(pluginConfig.value.id)
        if (status !== 1) {
            testCurlDialogRef.value?.open(pluginConfig.value.name, testCurls)
        }
    } catch (error) {
        if (error !== 'cancel' && error !== 'close') {
            message.error('更新状态失败')
        }
    }
}

/** 上传驱动 jar */
const importFormRef = ref()
const handleImport = () => {
    importFormRef.value.open()
}

/** 打开测试 curl */
const handleOpenTestCurl = async () => {
    const testCurls = await getLoadedDriverTestCurls(pluginConfig.value.pluginKey)
    if (testCurls.length === 0 && pluginConfig.value.healthTestCurl) {
        testCurls.push(createHealthTestCurl())
    }
    testCurlDialogRef.value?.open(pluginConfig.value.name, testCurls)
}

const createHealthTestCurl = (): IotDriverTestCurlVO => {
    return {
        driverKey: pluginConfig.value.pluginKey,
        driverName: pluginConfig.value.name,
        driverVersion: pluginConfig.value.version,
        key: 'driver-health-test',
        name: '驱动健康自检',
        description: '验证驱动是否已注册并可正常工作。',
        curl: pluginConfig.value.healthTestCurl
    }
}

const formatDateTime = (value?: Date | string) => {
    return value ? formatDate(value as Date) : '-'
}

const formatDuration = (value?: number) => {
    return typeof value === 'number' ? `${value} ms` : '-'
}

/** 初始化驱动包配置 */
onMounted(() => {
    const id = Number(route.params.id)
    if (id) {
        getPluginConfig(id)
    }
})
</script>
