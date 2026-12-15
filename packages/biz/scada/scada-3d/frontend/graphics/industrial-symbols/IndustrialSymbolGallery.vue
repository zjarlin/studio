<script setup lang="ts">
import { CopyDocument, Delete, Edit } from '@element-plus/icons-vue'
import type { EquipmentType } from '@scada-kernel/protocol/industrial-scene-dsl.mjs'
import { WebGLRenderer } from 'three'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { EQUIPMENT_PALETTE } from '../../views/scada/text-to-3d/industrial/authoring.mjs'
import { palettePreview, previewTile } from '../../views/scada/text-to-3d/industrial/palette-preview'
import { text3dMessages } from '../../views/scada/text-to-3d/messages.ts'
import { industrialCatalog, type WorkshopAsset } from './catalog'

const props = defineProps<{ assets: WorkshopAsset[]; keyword: string; disabled?: boolean; selectedCode?: string }>()
const emit = defineEmits<{ create: [type: EquipmentType]; edit: [code: string]; archive: [code: string] }>()
const { t } = useI18n({ useScope: 'local', messages: text3dMessages })
const atlas = ref('')
const error = ref('')
const gallery = ref<HTMLElement>()
const catalog = computed(() => industrialCatalog(props.assets))
const matches = (...parts: string[]) => parts.join(' ').toLowerCase().includes(props.keyword.trim().toLowerCase())
const custom = computed(() => catalog.value.entries.filter(item => matches(item.name, item.code, item.definition.type, t(item.definition.visual.kind))))
const presets = computed(() => EQUIPMENT_PALETTE.map((item, index) => ({ ...item, index, name: t(item.labelKey) }))
    .filter(item => matches(item.name, item.type, t('preset'))))

watch(() => catalog.value.entries.length, (count, previous) => {
    if (count > previous) gallery.value?.scrollTo({ top: 0 })
}, { flush: 'post' })
watch(() => props.selectedCode, code => {
    const cards = gallery.value?.querySelectorAll<HTMLElement>('[data-asset-code]')
    Array.from(cards ?? []).find(card => card.dataset.assetCode === code)?.scrollIntoView({ block: 'nearest' })
}, { flush: 'post' })

onMounted(() => {
    let renderer: WebGLRenderer | undefined
    try {
        renderer = new WebGLRenderer({ alpha: true, antialias: true })
        atlas.value = palettePreview(renderer)
    } catch (cause) {
        error.value = String(cause)
    } finally {
        renderer?.dispose()
        renderer?.forceContextLoss()
    }
})
</script>

<template>
    <div ref="gallery" class="industrial-symbol-gallery min-h-0 overflow-y-auto pr-[4px] text-body [overflow-anchor:none]">
        <el-alert v-if="error" :title="error" type="error" :closable="false" />
        <el-alert v-if="catalog.errors.length" :title="t('invalidSymbols', { names: catalog.errors.join(', ') })" type="error" :closable="false" />
        <h3 v-if="custom.length" class="mt-[6px] mb-[10px] text-[13px]">{{ t('published') }} · {{ custom.length }}</h3>
        <div class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,175px),1fr))] gap-[10px]">
            <article v-for="item in custom" :key="item.code" :data-asset-code="item.code"
                class="rounded-[6px] border border-solid p-[10px] min-w-0" :class="item.code === selectedCode ? 'border-primary' : 'border-line'">
                <img :src="item.thumbnail" alt="" class="block w-full h-[108px] object-contain bg-fill rounded-[4px]" />
                <strong class="block text-[13px] truncate mt-[8px]" :title="item.name">{{ item.name }}</strong>
                <div class="text-muted text-[12px] my-[5px]">{{ t(item.definition.visual.kind) }} · v{{ item.revision }}</div>
                <div class="flex justify-between gap-[6px]">
                    <el-button size="small" link type="primary" :icon="Edit" :disabled="disabled" @click="emit('edit', item.code)">{{ t('editSymbolAction') }}</el-button>
                    <el-button size="small" link type="danger" :icon="Delete" :disabled="disabled" @click="emit('archive', item.code)">{{ t('archive') }}</el-button>
                </div>
            </article>
        </div>
        <h3 v-if="presets.length" class="my-[12px] text-[13px]">{{ t('builtins') }} · {{ presets.length }}</h3>
        <div class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,175px),1fr))] gap-[10px]">
            <article v-for="item in presets" :key="item.type" :data-preset="item.type"
                class="flex flex-col rounded-[6px] border border-solid border-line p-[10px] hover:border-primary-light-5">
                <div class="grid place-items-center bg-fill rounded-[4px]">
                    <span class="w-[108px] h-[108px]" :style="{ backgroundImage: `url(${atlas})`, ...previewTile(item.index) }" />
                </div>
                <strong class="text-[13px] mt-[8px]">{{ item.name }}</strong>
                <span class="text-muted text-[12px] my-[5px] font-code">{{ item.size.join(' × ') }} m</span>
                <el-button class="self-start" size="small" link type="primary" :icon="CopyDocument" :disabled="disabled"
                    @click="emit('create', item.type)">{{ t('customize') }}</el-button>
            </article>
        </div>
        <el-empty v-if="!custom.length && !presets.length" :description="t('noMatches')" />
    </div>
</template>
