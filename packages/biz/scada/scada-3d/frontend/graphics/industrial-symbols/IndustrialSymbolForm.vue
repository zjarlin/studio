<script setup lang="ts">
import { FullScreen, QuestionFilled } from '@element-plus/icons-vue'
import { emptyIndustrialScene, validateIndustrialSymbol, type EquipmentType, type IndustrialScene, type IndustrialVisual, type Vector } from '@scada-kernel/protocol/industrial-scene-dsl.mjs'
import { computed, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { addEquipment, equipmentPreset, EQUIPMENT_PALETTE } from '../../views/scada/text-to-3d/industrial/authoring.mjs'
import IndustrialViewport from '../../views/scada/text-to-3d/industrial/IndustrialViewport.vue'
import type { ModelInfo } from '../../views/scada/text-to-3d/industrial/scene-models'
import { text3dMessages } from '../../views/scada/text-to-3d/messages.ts'
import { modelCatalog } from '../model-library/models.catalog.mjs'
import { filterModels, groupModels } from '../model-library/models.core.mjs'
import { compileIndustrialSource, STARTER_SOURCE } from './source.mjs'

const props = defineProps<{ initial?: unknown; preset?: EquipmentType; disabled?: boolean }>()
const { t } = useI18n({ useScope: 'local', messages: text3dMessages })
const initial = props.initial ? validateIndustrialSymbol(props.initial) : undefined
const family = ref(initial?.type ?? props.preset ?? 'tank')
const kind = ref<IndustrialVisual['kind']>(initial?.visual.kind ?? (props.preset ? 'preset' : 'sfc'))
const size = ref<Vector>([...(initial?.size ?? equipmentPreset(family.value).size)])
const color = ref(initial?.color ?? (props.preset ? equipmentPreset(family.value).color : '#178994'))
const source = ref(initial?.source ?? STARTER_SOURCE)
const modelId = ref(initial?.visual.kind === 'glb' ? initial.visual.modelId : modelCatalog.find(model => model.cat === family.value)?.id ?? modelCatalog[0]?.id)
const modelKeyword = ref('')
const modelGroups = computed(() => groupModels(filterModels(modelCatalog, { keyword: modelKeyword.value })))
const modelInfo = shallowRef<ModelInfo>()
const running = ref(initial?.visual.kind === 'sfc' ? initial.visual.running : true)
const viewport = ref<InstanceType<typeof IndustrialViewport>>()
const built = shallowRef<IndustrialScene>()
const displayed = shallowRef<IndustrialScene>()
const renderError = ref('')

function filterModel(keyword: string) {
    modelKeyword.value = keyword
}

function onBuilt(scene: IndustrialScene, info?: ModelInfo) {
    built.value = scene
    modelInfo.value = info
}

function changeFamily(type: EquipmentType) {
    const preset = equipmentPreset(type)
    family.value = type
    size.value = [...preset.size]
    color.value = preset.color
    const model = modelCatalog.find(item => item.cat === type)
    if (model) modelId.value = model.id
}

function updateSource(value: string) {
    source.value = value
}

const preview = computed(() => {
    try {
        const recipe = kind.value === 'sfc' ? compileIndustrialSource(source.value, size.value, running.value)
            : { visual: kind.value === 'glb' ? { kind: 'glb', modelId: modelId.value } : { kind: 'preset' } }
        const definition = validateIndustrialSymbol({ type: family.value, size: size.value, color: color.value, ...recipe })
        const stage = emptyIndustrialScene()
        const extent = Math.max(...size.value) * 2
        stage.site = { width: Math.max(1, extent), depth: Math.max(1, extent), grid: false }
        const symbol = { code: 'custom_preview', revision: '0', definition }
        const { scene } = addEquipment(stage, family.value, { symbol })
        return { definition, scene, error: '' }
    } catch (cause) {
        return { error: cause instanceof Error ? cause.message : String(cause) }
    }
})
watch(preview, ({ scene }) => {
    renderError.value = ''
    if (scene) displayed.value = scene
}, { immediate: true, flush: 'sync' })
const failure = computed(() => preview.value.error || renderError.value)
const ready = computed(() => !failure.value && !!built.value && built.value === preview.value.scene)

function collect() {
    if (!ready.value || !viewport.value) { throw new Error(failure.value || t('loadingPreview')) }
    const image = viewport.value.thumbnail()
    return {
        industrialSymbol: preview.value.definition, width: 160, height: 160, signals: [], ports: [],
        parts: [{ id: 'preview', image, x: 0, y: 0, width: 160, height: 160 }]
    }
}

defineExpose({ collect, ready })
</script>

<template>
    <div class="industrial-symbol-form flex flex-col gap-[12px] min-w-0" :data-ready="ready">
        <div class="flex items-center gap-[10px] flex-wrap">
            <el-radio-group v-model="kind" :disabled="disabled" :aria-label="t('sourceKind')" size="small">
                <el-radio-button v-for="option in (['sfc', 'glb', 'preset'] as const)" :key="option" :value="option">{{ t(option) }}</el-radio-button>
            </el-radio-group>
            <el-tooltip v-if="kind === 'sfc'" :content="t('sfcHint')" placement="bottom">
                <el-button text circle :icon="QuestionFilled" :aria-label="t('sfcHint')" />
            </el-tooltip>
        </div>
        <div class="flex gap-[14px] lt-md:flex-col min-w-0">
            <div class="flex flex-col gap-[12px] flex-1 min-w-0">
                <label class="flex gap-[10px] items-center">{{ t('family') }}
                    <el-select :model-value="family" class="flex-1 min-w-0" :aria-label="t('family')" :disabled="disabled" @change="changeFamily">
                        <el-option v-for="item in EQUIPMENT_PALETTE" :key="item.type" :value="item.type" :label="t(item.labelKey)" />
                    </el-select>
                </label>
                <div class="flex flex-wrap items-center gap-[8px]">
                    <span>{{ t('size') }}</span>
                    <el-input-number v-for="(axis, index) in ['industrialWidth', 'industrialHeight', 'industrialDepth']" :key="axis"
                        v-model="size[index]" :aria-label="t(axis)" :min="0.05" :max="200" :step="0.1" :disabled="disabled" class="w-[96px]!" size="small" controls-position="right" />
                </div>
                <template v-if="kind === 'glb'">
                    <label class="flex gap-[10px] items-center">{{ t('chooseModel') }}
                        <el-select v-model="modelId" filterable :filter-method="filterModel" :disabled="disabled"
                            class="flex-1 min-w-0" :aria-label="t('chooseModel')" :placeholder="t('chooseModel')" @visible-change="filterModel('')">
                            <el-option-group v-for="group in modelGroups" :key="group.cat" :label="`${group.label} · ${group.models.length}`">
                                <el-option v-for="item in group.models" :key="item.id" :value="item.id" :label="item.name">
                                    <span class="flex items-center gap-[8px]">
                                        <span class="truncate">{{ item.name }}</span>
                                        <span v-if="!item.listed" class="text-warning">{{ t('unlisted') }}</span>
                                        <small class="ml-auto text-muted truncate lt-md:hidden">{{ item.slug }}</small>
                                    </span>
                                </el-option>
                            </el-option-group>
                        </el-select>
                    </label>
                    <div v-if="ready && modelInfo" class="model-info min-w-0 text-[12px]">
                        <div class="font-code text-muted break-all mb-[8px]">{{ modelId }}</div>
                        <el-descriptions :column="2" border size="small">
                            <el-descriptions-item v-for="key in (['meshes', 'geometries', 'triangles', 'vertices', 'materials', 'textures'] as const)"
                                :key="key" :label="t(key)">{{ modelInfo[key] }}</el-descriptions-item>
                            <el-descriptions-item :label="t('bounds')" :span="2">{{ modelInfo.bounds }}</el-descriptions-item>
                            <el-descriptions-item v-if="modelInfo.animations" :label="t('animations')" :span="2">{{ modelInfo.animations }}</el-descriptions-item>
                        </el-descriptions>
                    </div>
                </template>
                <div v-else class="flex items-center flex-wrap gap-[10px]">
                    <label class="inline-flex items-center gap-[8px]">{{ t('color') }}
                        <input v-model="color" type="color" class="border-0 cursor-pointer bg-transparent" :disabled="disabled" />
                        <span class="font-code text-[12px]">{{ color }}</span>
                    </label>
                    <el-switch v-if="kind === 'sfc'" v-model="running" :disabled="disabled" :active-text="t('running')" />
                </div>
                <slot v-if="kind === 'sfc'" :source="source" :update="updateSource" />
            </div>
            <div class="flex flex-col gap-[8px] md:w-[43%] min-w-0">
                <div class="flex items-center justify-between text-[13px]">
                    <strong>{{ t('preview') }}</strong>
                    <el-button text :icon="FullScreen" :aria-label="t('fit')" :title="t('fit')" @click="viewport?.fit()" />
                </div>
                <div class="flex-1 min-h-[265px] relative overflow-hidden rounded-[4px] bg-fill">
                    <IndustrialViewport v-if="displayed" ref="viewport" class="absolute! inset-0" :document="displayed" isolated
                        selected-id="" :label="t('preview')" :labels="false" @built="onBuilt" @error="renderError = $event" />
                    <el-alert v-if="failure" type="error" :closable="false" :title="failure" class="break-all" />
                    <div v-else-if="!ready" class="absolute inset-0 grid place-items-center bg-surface">{{ t('loadingPreview') }}</div>
                </div>
                <div v-if="preview.scene" class="flex flex-wrap gap-[6px] text-[12px] text-muted items-center">
                    {{ t('industrialPorts') }} · {{ preview.scene.equipment[0].ports.length }}
                    <el-tag v-for="port in preview.scene.equipment[0].ports" :key="port.id" size="small">{{ port.id }} · {{ port.direction }}</el-tag>
                </div>
            </div>
        </div>
    </div>
</template>
