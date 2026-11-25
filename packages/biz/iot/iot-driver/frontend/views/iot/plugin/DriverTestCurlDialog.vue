<template>
    <el-dialog v-model="visible" :title="title" width="760px" destroy-on-close>
        <el-empty v-if="testCurls.length === 0" description="该驱动未暴露测试 curl" />
        <div v-else class="space-y-3">
            <div v-for="(item, index) in testCurls" :key="item.key || `${item.name}-${index}`"
                class="rounded border border-solid border-[var(--el-border-color)] p-3">
                <div class="mb-2 flex items-start justify-between gap-3">
                    <div class="min-w-0">
                        <div class="font-600">{{ item.name || item.key }}</div>
                        <el-text v-if="item.description" size="small" type="info">
                            {{ item.description }}
                        </el-text>
                    </div>
                    <el-button link type="primary" @click="copyCurl(item)">
                        <Icon icon="ep:copy-document" class="mr-1" />复制
                    </el-button>
                </div>
                <pre
                    class="m-0 overflow-x-auto whitespace-pre-wrap break-words rounded bg-[var(--el-fill-color-light)] p-3 text-xs leading-5">{{ renderDriverTestCurl(item) }}</pre>
            </div>
        </div>
    </el-dialog>
</template>

<script setup lang="ts">
import type { IotDriverTestCurlVO } from '../../../../shared/index.ts';
import { renderDriverTestCurl } from './driverTestCurl.ts';

const message = useMessage()
const visible = ref(false)
const title = ref('驱动测试 curl')
const testCurls = ref<IotDriverTestCurlVO[]>([])

const open = (driverName: string, items: IotDriverTestCurlVO[]) => {
    title.value = `${driverName || '驱动'}测试 curl`
    testCurls.value = items || []
    visible.value = true
}

const copyCurl = async (item: IotDriverTestCurlVO) => {
    const curl = renderDriverTestCurl(item)
    if (!curl) {
        message.warning('测试 curl 为空')
        return
    }
    try {
        await navigator.clipboard.writeText(curl)
        message.success('复制成功')
    } catch {
        message.error('复制失败')
    }
}

defineExpose({ open })
</script>
