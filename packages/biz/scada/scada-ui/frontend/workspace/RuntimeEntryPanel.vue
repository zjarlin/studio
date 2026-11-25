<script setup lang="ts">
import { useI18n } from '@scada-host/host/i18n';
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { runtimeLinkQuery } from './runtime-presentation.mjs';

const props = defineProps<{
    viewId: string
    viewName: string
}>()
const emit = defineEmits<{ open: [] }>()
const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const copied = ref(false)
const error = ref('')
// 运行链接统一带独立运行标记：打开后全屏展示运行画面，而不是落回工作台。
const url = computed(
    () =>
        new URL(
            router.resolve({
                path: route.path,
                query: runtimeLinkQuery(route.query, {
                    view: props.viewId,
                    tool: 'drawing'
                })
            }).href,
            location.href
        ).href
)
async function copy() {
    error.value = ''
    try {
        await navigator.clipboard.writeText(url.value)
        copied.value = true
    } catch {
        error.value = t('scada.copyManually')
    }
}
</script>

<template>
    <div class="runtime-entry">
        <h2>{{ t('scada.toolRunLink') }}</h2>
        <p>{{ viewName || t('scada.noViews') }}</p>
        <p>{{ t('scada.runLinkScope') }}</p>
        <template v-if="viewId">
            <ElInput :model-value="url" readonly :aria-label="t('scada.runLink')" />
            <div class="actions">
                <ElButton type="primary" @click="emit('open')">{{ t('scada.openRuntime') }}</ElButton>
                <ElButton @click="copy">{{
                    t(copied ? 'scada.linkCopied' : 'scada.copyRunLink')
                    }}</ElButton>
            </div>
            <ElAlert v-if="error" :title="error" type="warning" :closable="false" />
        </template>
        <ElEmpty v-else :description="t('scada.noViews')" />
    </div>
</template>

<style scoped>
.runtime-entry {
    max-width: 880px;
    padding: 32px;
}

h2 {
    font-size: 20px;
}

p {
    color: var(--el-text-color-secondary);
    margin: 16px 0;
    line-height: 1.6;
}

.actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 16px 0;
}
</style>
