<script setup lang="ts">
import { ScadaHostApiService } from '@scada-host/api/scadaApi.ts'
import { canvasIdentityRevision } from '@scada-host/host/identity.ts'
import { usePermission } from '@zjarlin/ui-ports/host'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ProjectSymbolLibrary from './ProjectSymbolLibrary.vue'
import { mergeGlobalSymbols } from './global-symbols.ts'
import type { SymbolCategoryDisplayName } from './symbol-library-types.ts'

const api = useService(ScadaHostApiService)

const props = withDefaults(
    defineProps<{
        assets?: ScadaResource[]
        disabled?: boolean
        selectedCode?: string
        /** 「打开这条图元」的请求（分栏点图元即编辑），带自增序号见 `ProjectSymbolLibrary`。 */
        openSymbol?: { code: string; seq: number }
        categoryDisplayName?: SymbolCategoryDisplayName
    }>(),
    { assets: () => [], selectedCode: '' }
)
const emit = defineEmits<{
    assets: [assets: ScadaResource[]]
    dirty: [value: boolean]
    saving: [value: boolean]
    /** 打开图元的请求已处理：宿主清空它，避免组件重挂载时再弹一次。 */
    opened: [seq: number]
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
        const result = await api.getGlobalSymbols()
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
    <section class="global-symbol-library flex h-full min-h-0 flex-col" :aria-busy="loading">
        <ElAlert v-if="!allowed" :title="t('scada.globalSymbolsDenied')" type="warning" :closable="false" />
        <template v-else>
            <ElAlert v-if="error" :title="error" type="error" :closable="false">
                <ElButton :disabled="loading" @click="load">{{ t('scada.globalSymbolsRetry') }}</ElButton>
            </ElAlert>
            <!--
                打开请求原样透传，**不**在 `key` 里带它：`epoch` 是「换了身份 / 权限就整块重建」，
                把一次性请求混进去会让每次点击都重建整个工坊（丢搜索词、重排分页）。
                `ProjectSymbolLibrary` 自己按序号去重，只有它知道清单到没到。
            -->
            <div v-if="loaded" class="min-h-0 flex-1">
                <ProjectSymbolLibrary :key="epoch" :assets="assets"
                    :disabled="disabled || loading" :selected-code="selectedCode" :open-symbol="openSymbol"
                    :category-display-name="categoryDisplayName" @assets="update"
                    @dirty="emit('dirty', $event)" @saving="emit('saving', $event)"
                    @opened="emit('opened', $event)" />
            </div>
            <p v-else-if="loading">{{ t('scada.globalSymbolsLoading') }}</p>
        </template>
    </section>
</template>
