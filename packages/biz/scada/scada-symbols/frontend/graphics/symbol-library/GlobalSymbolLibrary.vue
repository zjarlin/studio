<script setup lang="ts">
import { getGlobalSymbols } from '@scada-host/api/scadaApi.ts'
import { canvasIdentityRevision } from '@scada-host/host/identity.ts'
import { usePermission } from '@ui-kit/host'
import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ProjectSymbolLibrary from './ProjectSymbolLibrary.vue'
import { mergeGlobalSymbols } from './global-symbols.ts'

const props = withDefaults(
    defineProps<{ assets?: ScadaResource[]; disabled?: boolean; selectedCode?: string }>(),
    { assets: () => [], selectedCode: '' }
)
const emit = defineEmits<{
    assets: [assets: ScadaResource[]]
    dirty: [value: boolean]
    saving: [value: boolean]
}>()
const { t } = useI18n({ useScope: 'global' })
const { hasPermi } = usePermission()
const allowed = hasPermi(['scada:symbol:access', 'scada:engineering:access', '*:*'])
const symbols = ref<ScadaResource[]>([])
const loading = ref(false)
const loaded = ref(false)
const error = ref('')
const assets = computed(() => mergeGlobalSymbols(props.assets, symbols.value))
let request = 0
const epoch = ref(0)

async function load() {
    const current = ++request
    if (!allowed.value) return
    loading.value = true
    error.value = ''
    try {
        const result = await getGlobalSymbols()
        if (current !== request) return
        symbols.value = mergeGlobalSymbols([], result)
        loaded.value = true
        emit('assets', assets.value)
    } catch (cause) {
        if (current === request) error.value = cause instanceof Error ? cause.message : String(cause)
    } finally {
        if (current === request) loading.value = false
    }
}

function update(next: ScadaResource[]) {
    symbols.value = next.filter((asset) => asset.kind === 'SYMBOL')
    emit('assets', assets.value)
}

// 身份或权限变化先卸载旧编辑器，再读取新会话；晚到的结果不能重新打开旧草稿。
watch([canvasIdentityRevision(), allowed], () => {
    request++
    epoch.value++
    symbols.value = []
    loaded.value = false
    loading.value = false
    error.value = ''
    emit('dirty', false)
    emit('saving', false)
    void load()
}, { immediate: true, flush: 'sync' })
onBeforeUnmount(() => { request++ })
</script>

<template>
    <section class="global-symbol-library" :aria-busy="loading">
        <ElAlert v-if="!allowed" :title="t('scada.globalSymbolsDenied')" type="warning" :closable="false" />
        <template v-else>
            <ElAlert v-if="error" :title="error" type="error" :closable="false">
                <ElButton :disabled="loading" @click="load">{{ t('scada.globalSymbolsRetry') }}</ElButton>
            </ElAlert>
            <ProjectSymbolLibrary v-if="loaded" :key="epoch" variant="page" :assets="assets"
                :disabled="disabled || loading" :selected-code="selectedCode" @assets="update"
                @dirty="emit('dirty', $event)" @saving="emit('saving', $event)" />
            <p v-else-if="loading">{{ t('scada.globalSymbolsLoading') }}</p>
        </template>
    </section>
</template>

<style scoped>
.global-symbol-library {
    height: 100%;
    min-height: 0;
    display: flex;
    flex-direction: column;
}

.global-symbol-library>.symbol-workshop {
    flex: 1;
}
</style>
