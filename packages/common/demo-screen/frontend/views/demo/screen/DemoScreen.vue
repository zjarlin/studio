<template>
    <div class="demo-screen">
        <el-card shadow="never">
            <template #header>
                <div class="demo-screen__header">
                    <span class="demo-screen__title">示例屏幕</span>
                    <el-button :loading="loading" @click="load">
                        <Icon class="mr-5px" icon="ep:refresh" />重新请求
                    </el-button>
                </div>
            </template>

            <el-alert v-if="error" :closable="false" :title="error" class="mb-10px" show-icon type="error" />

            <el-descriptions v-loading="loading" :column="1" border>
                <el-descriptions-item label="请求地址">GET /system/captcha/config</el-descriptions-item>
                <el-descriptions-item label="请求时间">{{ requestedAt || '—' }}</el-descriptions-item>
                <el-descriptions-item label="返回开关">{{ data?.enabled ?? '—' }}</el-descriptions-item>
                <el-descriptions-item label="返回类型">{{ data?.type || '—' }}</el-descriptions-item>
            </el-descriptions>
        </el-card>
    </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { getDemoConfig, type DemoConfigVO } from './api/demoScreen'

defineOptions({ name: 'DemoScreen' })

const loading = ref(false)
const error = ref('')
const data = ref<DemoConfigVO>()
const requestedAt = ref('')

/** 加载示例数据：唯一一次后台调用，失败只提示不抛出。 */
const load = async () => {
    loading.value = true
    error.value = ''
    try {
        data.value = await getDemoConfig()
        requestedAt.value = new Date().toLocaleString()
    } catch (e) {
        data.value = undefined
        error.value = e instanceof Error ? e.message : '请求失败'
    } finally {
        loading.value = false
    }
}

onMounted(load)
</script>

<style lang="scss" scoped>
.demo-screen {
    &__header {
        display: flex;
        align-items: center;
        justify-content: space-between;
    }

    &__title {
        font-size: 16px;
        font-weight: 600;
    }
}
</style>
