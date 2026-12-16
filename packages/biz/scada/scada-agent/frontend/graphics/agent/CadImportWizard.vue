<script setup lang="ts">
import type { CadGraphicsResult, CadRecognitionCandidate } from '@scada-cad/graphics/cad-import/blocks.mjs'
import { EQUIPMENT_CODES } from '@scada-cad/graphics/cad-import/equipment-codes.mjs'
import type { CadInspection, CadSheet } from '@scada-cad/graphics/cad-import/index.mjs'
import { exportSceneSvg, type DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import { detectCanvasTheme } from '@zjarlin/canvas-kernel/theme/canvas-theme'
import type { SymbolDefinition } from '@zjarlin/canvas-kernel/catalog/catalog'
import {
    ElAlert,
    ElButton,
    ElCheckbox,
    ElCheckboxGroup,
    ElDialog,
    ElOption,
    ElRadio,
    ElRadioGroup,
    ElSelect,
    ElStep,
    ElSteps
} from 'element-plus'
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { cadWizardWords } from './cad-wizard-messages'

const props = defineProps<{
    scene: DrawingScene
    catalog: SymbolDefinition[]
    applyDocument: (document: unknown) => boolean
    /** 写入全局图库；宿主不提供时，新图元只能导入已有图元定义的图纸。 */
    saveSymbols?: (definitions: SymbolDefinition[]) => Promise<SymbolDefinition[]>
    /** 调用 system-agent 的结构化输出；宿主不提供时 AI 复核自动隐藏。 */
    recognize?: (input: Record<string, unknown>) => Promise<Record<string, unknown>>
}>()
const emit = defineEmits<{
    applied: [payload: {
        file: File
        source: string
        filename: string
        inspection: CadInspection
        sheet: CadSheet
        scene: DrawingScene
    }]
}>()
const { locale } = useI18n()
const t = computed(() => (locale.value.startsWith('en') ? cadWizardWords.en : cadWizardWords.zh))

const visible = ref(false)
const step = ref(0)
const fileInput = ref<HTMLInputElement>()
const file = shallowRef<File>()
const source = ref('')
const filename = ref('')
const inspection = shallowRef<CadInspection>()
const busy = ref<'read' | 'build' | 'apply' | ''>('')
const error = ref('')
const warnings = ref<string[]>([])
const sheetId = ref('')
const layers = ref<string[]>([])
const graphics = shallowRef<CadGraphicsResult>()
const mode = ref<'editable' | 'backdrop'>('editable')
const saveToLibrary = ref(true)
const aiBusy = ref(false)
const aiNote = ref('')
const aiError = ref('')
const tagOverrides = ref<Record<string, string>>({})
let request: AbortController | undefined
let epoch = 0
const initialScene = shallowRef<DrawingScene>()

const sheets = computed(() => inspection.value?.sheets ?? [])
const selectedSheet = computed<CadSheet | undefined>(() =>
    sheets.value.find((sheet) => sheet.id === sheetId.value)
)
const selectedEntry = computed(() => graphics.value?.sheets[0])
const proposal = computed<DrawingScene | undefined>(() => selectedEntry.value?.scene)
const candidates = computed<CadRecognitionCandidate[]>(() => selectedEntry.value?.candidates ?? [])
const objectCount = computed(() => (proposal.value?.nodes.length ?? 0) + (proposal.value?.shapes?.length ?? 0))
const tooMany = computed(() => objectCount.value > 500)
const equipmentOptions = computed(() => {
    const allowed = new Set(EQUIPMENT_CODES)
    const fromCatalog = props.catalog
        .filter((definition) => allowed.has(definition.code))
        .map((definition) => ({ value: definition.code, label: `${definition.name ?? definition.code} (${definition.code})` }))
    const known = new Set(fromCatalog.map((option) => option.value))
    for (const code of EQUIPMENT_CODES) {
        if (!known.has(code)) fromCatalog.push({ value: code, label: code })
    }
    return fromCatalog.sort((left, right) => left.label.localeCompare(right.label))
})
const previewCatalog = computed<SymbolDefinition[]>(() => [
    ...props.catalog,
    ...((graphics.value?.symbols ?? []) as unknown as SymbolDefinition[])
])
const previewUrl = computed(() => {
    if (mode.value === 'editable') {
        if (!proposal.value) return ''
        try {
            // 预览固定用深色底：exportSceneSvg 的标签色是浅色，白底上会看不见；
            // 真正写入画面时仍保留场景自己的背景。
            const preview = { ...proposal.value, background: '#0f1b28' }
            return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(exportSceneSvg(preview, previewCatalog.value))}`
        } catch {
            return ''
        }
    }
    return backdropUrl.value
})
const backdropUrl = shallowRef('')
const missingDefinitions = computed(() => {
    const known = new Set(props.catalog.map((definition) => definition.code))
    return (graphics.value?.symbols ?? []).filter((definition) => !known.has(definition.code))
})
const missingSymbols = computed(() => missingDefinitions.value.filter((definition) => definition.code.startsWith('custom_')))
const missingBuiltIns = computed(() => missingDefinitions.value.filter((definition) => !definition.code.startsWith('custom_')))

watch(visible, (open) => {
    if (!open) {
        request?.abort()
        request = undefined
        aiNote.value = ''
        aiError.value = ''
    }
})
watch([sheetId, layers], () => {
    if (step.value < 2) return
    graphics.value = undefined
    backdropUrl.value = ''
    aiNote.value = ''
    aiError.value = ''
})
onBeforeUnmount(() => {
    epoch++
    request?.abort()
})

function open() {
    epoch++
    initialScene.value = props.scene
    visible.value = true
    step.value = 0
    file.value = undefined
    source.value = ''
    filename.value = ''
    inspection.value = undefined
    busy.value = ''
    error.value = ''
    warnings.value = []
    sheetId.value = ''
    layers.value = []
    graphics.value = undefined
    backdropUrl.value = ''
    mode.value = 'editable'
    saveToLibrary.value = true
    aiBusy.value = false
    aiNote.value = ''
    aiError.value = ''
    tagOverrides.value = {}
}
defineExpose({ open })

function beginTask() {
    request?.abort()
    const controller = new AbortController()
    request = controller
    return controller
}

async function selectFile(next: File | undefined) {
    if (!next) return
    // 新文件代次：让仍在飞行的 AI 复核 / 底图渲染结果失效，避免写进新图纸。
    epoch++
    error.value = ''
    graphics.value = undefined
    backdropUrl.value = ''
    aiBusy.value = false
    aiNote.value = ''
    aiError.value = ''
    tagOverrides.value = {}
    file.value = next
    busy.value = 'read'
    const controller = beginTask()
    const current = epoch
    try {
        const { readCadFile } = await import('@scada-cad/graphics/cad-import/browser.mjs')
        const read = await readCadFile(next, controller.signal)
        if (current !== epoch || controller.signal.aborted) return
        source.value = read.source
        filename.value = read.filename
        inspection.value = read.inspection
        warnings.value = [...read.inspection.warnings]
        layers.value = read.inspection.layers.map((layer) => layer.name)
        const allSheets = read.inspection.sheets ?? []
        sheetId.value = allSheets.length
            ? allSheets.reduce((best, sheet) => (sheet.entityCount > best.entityCount ? sheet : best)).id
            : ''
        step.value = 1
    } catch (reason) {
        if (controller.signal.aborted) return
        error.value = reason instanceof Error ? reason.message : String(reason)
    } finally {
        if (current === epoch) busy.value = ''
    }
}

function onFileChange(event: Event) {
    const input = event.target as HTMLInputElement
    void selectFile(input.files?.[0])
    input.value = ''
}

function onDrop(event: DragEvent) {
    void selectFile(event.dataTransfer?.files?.[0])
}

function setLayers(value: (string | number)[] | string | number | boolean | undefined) {
    layers.value = Array.isArray(value) ? [...new Set(value.map(String))] : []
}

function compactCatalog() {
    return props.catalog.map((definition) => ({
        code: definition.code,
        width: definition.width,
        height: definition.height,
        ports: definition.ports
    }))
}

async function build() {
    if (!source.value) return
    if (!layers.value.length) {
        error.value = t.value.emptyLayers
        return
    }
    error.value = ''
    graphics.value = undefined
    backdropUrl.value = ''
    aiNote.value = ''
    aiError.value = ''
    busy.value = 'build'
    const controller = beginTask()
    const current = epoch
    try {
        const { cadGraphicsOf } = await import('@scada-cad/graphics/cad-import/browser.mjs')
        const result = await cadGraphicsOf(source.value, {
            catalog: compactCatalog(),
            sheetIds: sheetId.value ? [sheetId.value] : undefined,
            layers: [...layers.value],
            tagOverrides: { ...tagOverrides.value },
            width: Math.max(320, props.scene.width || 1440),
            height: Math.max(320, props.scene.height || 1017)
        }, controller.signal)
        if (current !== epoch || controller.signal.aborted) return
        graphics.value = result
        warnings.value = [...new Set([...(inspection.value?.warnings ?? []), ...result.warnings])]
        if (result.sheets[0]?.scene.nodes.length === 0) {
            error.value = t.value.noObjects
        }
        step.value = 2
    } catch (reason) {
        if (!controller.signal.aborted) error.value = reason instanceof Error ? reason.message : String(reason)
    } finally {
        if (current === epoch) busy.value = ''
    }
}

async function recomputeMapping() {
    const currentStep = step.value
    await build()
    step.value = currentStep
}

function setTagOverride(tag: string, value: string | number | boolean | undefined) {
    if (typeof value !== 'string') return
    const next = { ...tagOverrides.value }
    const candidate = candidates.value.find((item) => item.tag === tag)
    if (!value || value === candidate?.fallbackCode) delete next[tag]
    else next[tag] = value
    tagOverrides.value = next
}

async function runAi() {
    if (!props.recognize || !candidates.value.length) return
    const current = epoch
    aiBusy.value = true
    aiNote.value = ''
    aiError.value = ''
    try {
        const allowed = equipmentOptions.value.map((option) => option.value)
        const result = await props.recognize({
            task: 'Map P&ID equipment tags to SCADA symbol codes. Return only items you are confident about.',
            objects: candidates.value.map((candidate) => ({
                tag: candidate.tag,
                name: candidate.name,
                code: candidate.code
            })),
            allowedCodes: allowed
        })
        // free 模型可能跑 90s 以上；期间换文件/关窗后丢弃迟到结果。
        if (current !== epoch || !visible.value) return
        const items = Array.isArray((result as { items?: unknown }).items) ? (result as { items: unknown[] }).items : []
        const allowedSet = new Set(allowed)
        const next = { ...tagOverrides.value }
        let used = 0
        for (const raw of items) {
            if (raw === null || typeof raw !== 'object') continue
            const item = raw as { tag?: unknown; code?: unknown }
            if (typeof item.tag !== 'string' || typeof item.code !== 'string') continue
            if (!allowedSet.has(item.code)) continue
            if (!candidates.value.some((candidate) => candidate.tag === item.tag)) continue
            next[item.tag] = item.code
            used++
        }
        if (used > 0) {
            tagOverrides.value = next
            await recomputeMapping()
            aiNote.value = t.value.aiApplied.replace('{n}', String(used))
        } else {
            aiNote.value = t.value.aiEmpty
        }
    } catch (reason) {
        if (current === epoch) aiError.value = reason instanceof Error ? reason.message : String(reason)
    } finally {
        if (current === epoch) aiBusy.value = false
    }
}

async function renderBackdrop() {
    if (!source.value || !layers.value.length) return
    const current = epoch
    const dark = detectCanvasTheme() === 'dark'
    const { renderCadSvg } = await import('@scada-cad/graphics/cad-import/svg.mjs')
    const rendered = renderCadSvg(source.value, {
        layers: [...layers.value],
        width: props.scene.width,
        height: props.scene.height,
        viewport: selectedSheet.value,
        stroke: dark ? '#94a3b8' : '#334155',
        textFill: dark ? '#e2e8f0' : '#0f172a'
    })
    if (current !== epoch) return
    const bytes = new TextEncoder().encode(rendered.svg)
    let binary = ''
    for (let index = 0; index < bytes.length; index += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
    }
    backdropUrl.value = 'data:image/svg+xml;base64,' + btoa(binary)
    warnings.value = [...new Set([...warnings.value, ...rendered.warnings])]
}

async function chooseMode(value: string | number | boolean | undefined) {
    if (value === 'editable' && tooMany.value) return
    mode.value = value === 'backdrop' ? 'backdrop' : 'editable'
    if (mode.value === 'backdrop' && !backdropUrl.value) {
        try {
            await renderBackdrop()
        } catch (reason) {
            error.value = reason instanceof Error ? reason.message : String(reason)
        }
    }
}

async function apply() {
    if (!proposal.value && mode.value === 'editable') return
    if (props.scene !== initialScene.value) {
        error.value = t.value.stale
        return
    }
    error.value = ''
    busy.value = 'apply'
    try {
        if (mode.value === 'backdrop') {
            if (!backdropUrl.value) await renderBackdrop()
            if (!backdropUrl.value) throw new Error(t.value.failed)
            if (backdropUrl.value.length > 3.6 * 1024 * 1024) {
                throw new Error(t.value.backdropTooLarge)
            }
            if (!props.applyDocument({ ...props.scene, backgroundImage: backdropUrl.value })) {
                throw new Error(t.value.applyFailed)
            }
        } else {
            if (tooMany.value) throw new Error(t.value.objectLimit)
            if (missingBuiltIns.value.length) {
                throw new Error(t.value.missingBuiltIns.replace('{codes}', missingBuiltIns.value.map((definition) => definition.code).join('、')))
            }
            if (missingSymbols.value.length) {
                if (!props.saveSymbols) throw new Error(t.value.applyFailed)
                if (!saveToLibrary.value) throw new Error(t.value.applyFailed)
                await props.saveSymbols(missingSymbols.value as unknown as SymbolDefinition[])
                await nextTick()
            }
            if (!props.applyDocument(proposal.value)) throw new Error(t.value.applyFailed)
        }
        emit('applied', {
            file: file.value as File,
            source: source.value,
            filename: filename.value,
            inspection: inspection.value as CadInspection,
            sheet: selectedSheet.value as CadSheet,
            scene: proposal.value as DrawingScene
        })
        visible.value = false
    } catch (reason) {
        error.value = reason instanceof Error ? reason.message : String(reason)
    } finally {
        busy.value = ''
    }
}

const stepItems = computed(() => [
    t.value.stepFile,
    t.value.stepScope,
    t.value.stepRecognition,
    t.value.stepConfirm
])
</script>

<template>
    <ElDialog v-model="visible" :title="t.title" width="min(1080px, 96vw)" modal-class="cad-wizard-modal"
        :close-on-click-modal="false" destroy-on-close append-to-body>
        <ElSteps :active="step" finish-status="success" align-center class="cad-wizard-steps">
            <ElStep v-for="(item, index) in stepItems" :key="index" :title="item" />
        </ElSteps>

        <p v-if="error" class="cad-wizard-error" role="alert">{{ error }}</p>
        <p v-if="busy === 'read'" class="cad-wizard-status" role="status">{{ t.reading }}</p>
        <p v-if="busy === 'build'" class="cad-wizard-status" role="status">{{ t.building }}</p>

        <!-- 1. 选择文件 -->
        <section v-if="step === 0" class="cad-wizard-body">
            <input ref="fileInput" hidden type="file" accept=".dxf,.dwg" @change="onFileChange" />
            <div class="cad-wizard-drop" role="button" tabindex="0" @click="fileInput?.click()"
                @keydown.enter.prevent="fileInput?.click()" @keydown.space.prevent="fileInput?.click()"
                @dragover.prevent @drop.prevent="onDrop">
                <strong>{{ t.drop }}</strong>
                <span>{{ t.dropHint }}</span>
            </div>
            <div v-if="filename" class="cad-wizard-file">
                <div>
                    <strong>{{ t.fileReady }}</strong>
                    <span>{{ filename }}</span>
                </div>
                <span>{{ t.units }}：{{ inspection?.units.name }}</span>
                <span>{{ t.sheets }}：{{ sheets.length }}</span>
                <span>{{ t.layers }}：{{ inspection?.layers.length ?? 0 }}</span>
                <ElButton size="small" @click="fileInput?.click()">{{ t.chooseAnother }}</ElButton>
            </div>
        </section>

        <!-- 2. 图幅与图层 -->
        <section v-else-if="step === 1" class="cad-wizard-body">
            <h3>{{ t.sheetTitle }}</h3>
            <p class="cad-wizard-hint">{{ t.sheetHint }}</p>
            <ElRadioGroup v-if="sheets.length" v-model="sheetId" class="cad-wizard-sheets">
                <ElRadio v-for="sheet in sheets" :key="sheet.id" :value="sheet.id" border>
                    {{ sheet.name }}
                    <small>{{ sheet.entityCount }}</small>
                </ElRadio>
            </ElRadioGroup>
            <p v-else class="cad-wizard-hint">{{ t.sheetWhole }}</p>

            <h3>{{ t.layersTitle }}</h3>
            <p class="cad-wizard-hint">{{ t.layersHint }}</p>
            <div class="cad-wizard-layer-actions">
                <ElButton size="small" @click="layers = (inspection?.layers ?? []).map((layer) => layer.name)">
                    {{ t.selectAll }}
                </ElButton>
                <ElButton size="small" @click="layers = []">{{ t.clear }}</ElButton>
            </div>
            <div class="cad-wizard-layers">
                <ElCheckboxGroup :model-value="layers" @update:model-value="setLayers">
                    <ElCheckbox v-for="layer in inspection?.layers ?? []" :key="layer.name" :value="layer.name">
                        {{ layer.name }} ({{ layer.entityCount }})
                    </ElCheckbox>
                </ElCheckboxGroup>
            </div>
        </section>

        <!-- 3. 识别与预览 -->
        <section v-else-if="step === 2" class="cad-wizard-body">
            <template v-if="graphics">
                <div class="cad-wizard-stats">
                    <div><strong>{{ objectCount }}</strong><span>{{ t.objects }}</span></div>
                    <div><strong>{{ proposal?.connections.length ?? 0 }}</strong><span>{{ t.connections }}</span></div>
                    <div><strong>{{ selectedSheet?.name ?? filename }}</strong><span>{{ t.summarySheet }}</span></div>
                </div>

                <div class="cad-wizard-mode">
                    <span>{{ t.mode }}</span>
                    <ElRadioGroup :model-value="mode" @update:model-value="chooseMode">
                        <ElRadio value="editable" :disabled="tooMany">{{ t.modeEditable }}</ElRadio>
                        <ElRadio value="backdrop" :disabled="!source">{{ t.modeBackdrop }}</ElRadio>
                    </ElRadioGroup>
                </div>
                <p v-if="mode === 'backdrop'" class="cad-wizard-hint">{{ t.modeBackdropHint }}</p>
                <p v-if="tooMany" class="cad-wizard-error" role="status">{{ t.objectLimit }}</p>

                <div v-if="mode === 'editable' && candidates.length" class="cad-wizard-candidates">
                    <div class="cad-wizard-candidates-head">
                        <div>
                            <h3>{{ t.candidates }}</h3>
                            <p class="cad-wizard-hint">{{ t.candidatesHint }}</p>
                        </div>
                        <ElButton size="small" :loading="busy === 'build'" @click="recomputeMapping">
                            {{ t.applyMapping }}
                        </ElButton>
                    </div>
                    <div class="cad-wizard-table">
                        <div class="cad-wizard-row cad-wizard-row-head">
                            <span>{{ t.tag }}</span><span>{{ t.name }}</span><span>{{ t.code }}</span>
                        </div>
                        <div v-for="candidate in candidates" :key="candidate.tag" class="cad-wizard-row">
                            <span>{{ candidate.tag }}</span>
                            <span :title="candidate.name">{{ candidate.name }}</span>
                            <ElSelect :model-value="tagOverrides[candidate.tag] ?? candidate.code" size="small"
                                popper-class="scada-select-popper"
                                @change="(value) => setTagOverride(candidate.tag, value)">
                                <ElOption v-for="option in equipmentOptions" :key="option.value" :value="option.value"
                                    :label="option.label" />
                            </ElSelect>
                        </div>
                    </div>
                </div>

                <div v-if="mode === 'editable' && recognize" class="cad-wizard-ai">
                    <div>
                        <strong>{{ t.ai }}</strong>
                        <p class="cad-wizard-hint">{{ t.aiHint }}</p>
                    </div>
                    <ElButton size="small" :loading="aiBusy" :disabled="!candidates.length" @click="runAi">
                        {{ aiBusy ? t.aiRunning : t.aiRun }}
                    </ElButton>
                </div>
                <p v-if="aiNote" class="cad-wizard-hint" role="status">{{ aiNote }}</p>
                <p v-if="aiError" class="cad-wizard-error" role="alert">{{ aiError }}</p>

                <ElAlert v-if="missingSymbols.length" :title="t.newSymbols.replace('{n}', String(missingSymbols.length))"
                    type="info" show-icon :closable="false" />

                <details v-if="warnings.length" class="cad-wizard-warnings">
                    <summary>{{ t.warnings }} ({{ warnings.length }})</summary>
                    <ul>
                        <li v-for="(warning, index) in warnings" :key="index">{{ warning }}</li>
                    </ul>
                </details>

                <div class="cad-wizard-preview">
                    <img v-if="previewUrl" :src="previewUrl" :alt="t.preview" />
                    <div v-else class="cad-wizard-preview-empty">{{ t.preview }}</div>
                </div>
            </template>
            <p v-else class="cad-wizard-status">{{ t.building }}</p>
        </section>

        <!-- 4. 确认导入 -->
        <section v-else class="cad-wizard-body">
            <h3>{{ t.summary }}</h3>
            <dl class="cad-wizard-summary">
                <dt>{{ t.summarySheet }}</dt>
                <dd>{{ selectedSheet?.name ?? filename }}</dd>
                <dt>{{ t.mode }}</dt>
                <dd>{{ mode === 'backdrop' ? t.modeBackdrop : t.modeEditable }}</dd>
                <dt>{{ t.summaryObjects }}</dt>
                <dd>{{ mode === 'backdrop' ? '1' : objectCount }}</dd>
                <dt>{{ t.summaryConnections }}</dt>
                <dd>{{ mode === 'backdrop' ? 0 : (proposal?.connections.length ?? 0) }}</dd>
            </dl>
            <ElAlert v-if="mode === 'backdrop'" :title="t.backdropAlert" type="warning" show-icon :closable="false" />
            <div v-if="mode === 'editable' && missingSymbols.length" class="cad-wizard-save">
                <ElCheckbox v-model="saveToLibrary">{{ t.saveSymbols }}</ElCheckbox>
                <p class="cad-wizard-hint">{{ t.newSymbols.replace('{n}', String(missingSymbols.length)) }}</p>
            </div>
            <p v-if="busy === 'apply'" class="cad-wizard-status" role="status">{{ t.applying }}</p>
        </section>

        <template #footer>
            <div class="cad-wizard-footer">
                <ElButton @click="visible = false">{{ t.cancel }}</ElButton>
                <div>
                    <ElButton v-if="step > 0" :disabled="busy === 'apply'" @click="step--">{{ t.back }}</ElButton>
                    <ElButton v-if="step === 0" type="primary" :disabled="!source || busy === 'read'"
                        @click="step = 1">{{ t.next }}</ElButton>
                    <ElButton v-if="step === 1" type="primary" :disabled="!layers.length || busy === 'build'"
                        @click="build">{{ t.build }}</ElButton>
                    <ElButton v-if="step === 2" type="primary" :disabled="!proposal || tooMany"
                        @click="step = 3">{{ t.next }}</ElButton>
                    <ElButton v-if="step === 3" type="primary" :loading="busy === 'apply'" @click="apply">
                        {{ t.apply }}
                    </ElButton>
                </div>
            </div>
        </template>
    </ElDialog>
</template>

<style scoped>
.cad-wizard-steps {
    margin-bottom: 18px;
}

.cad-wizard-body {
    min-height: 360px;
    max-height: 62vh;
    overflow: auto;
    padding: 2px 4px 10px;
}

.cad-wizard-body h3 {
    margin: 16px 0 6px;
    font-size: 14px;
}

.cad-wizard-hint {
    margin: 4px 0 8px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--el-text-color-secondary);
}

.cad-wizard-error {
    margin: 8px 0;
    padding: 8px 10px;
    border-radius: 6px;
    font-size: 13px;
    color: var(--el-color-danger);
    background: var(--el-color-danger-light-9);
}

.cad-wizard-status {
    margin: 10px 0;
    font-size: 13px;
    color: var(--el-text-color-secondary);
}

.cad-wizard-drop {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    box-sizing: border-box;
    min-height: 220px;
    padding: 24px;
    border: 2px dashed var(--el-border-color);
    border-radius: 12px;
    cursor: pointer;
    text-align: center;
    background: var(--el-fill-color-lighter);
}

.cad-wizard-drop:hover,
.cad-wizard-drop:focus-visible {
    border-color: var(--el-color-primary);
    outline: none;
}

.cad-wizard-drop span {
    font-size: 12px;
    color: var(--el-text-color-secondary);
}

.cad-wizard-file {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 16px;
    margin-top: 14px;
    padding: 10px 12px;
    border: 1px solid var(--el-border-color);
    border-radius: 8px;
    font-size: 13px;
}

.cad-wizard-file div {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.cad-wizard-sheets {
    display: grid;
    gap: 6px;
    max-height: 210px;
    overflow: auto;
}

.cad-wizard-sheets .el-radio {
    margin-right: 0;
}

.cad-wizard-sheets small {
    margin-left: 6px;
    color: var(--el-text-color-secondary);
}

.cad-wizard-layers {
    max-height: 190px;
    overflow: auto;
    padding: 4px 8px;
    border: 1px solid var(--el-border-color);
    border-radius: 8px;
}

.cad-wizard-layers .el-checkbox {
    display: flex;
    margin: 4px 0;
}

.cad-wizard-layer-actions {
    display: flex;
    gap: 6px;
    margin-bottom: 6px;
}

.cad-wizard-stats {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    margin-bottom: 12px;
}

.cad-wizard-stats div {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 10px 12px;
    border: 1px solid var(--el-border-color);
    border-radius: 8px;
    background: var(--el-fill-color-lighter);
}

.cad-wizard-stats strong {
    font-size: 20px;
    line-height: 1.2;
}

.cad-wizard-stats span {
    font-size: 12px;
    color: var(--el-text-color-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cad-wizard-mode {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 13px;
}

.cad-wizard-candidates {
    margin-top: 10px;
    padding: 10px;
    border: 1px solid var(--el-border-color);
    border-radius: 8px;
}

.cad-wizard-candidates-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
}

.cad-wizard-candidates-head h3 {
    margin: 0 0 4px;
}

.cad-wizard-table {
    display: grid;
    gap: 4px;
    max-height: 210px;
    overflow: auto;
}

.cad-wizard-row {
    display: grid;
    grid-template-columns: 100px minmax(0, 1fr) 220px;
    align-items: center;
    gap: 8px;
    font-size: 13px;
}

.cad-wizard-row > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.cad-wizard-row-head {
    font-size: 12px;
    color: var(--el-text-color-secondary);
}

.cad-wizard-ai {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-top: 10px;
    padding: 10px 12px;
    border: 1px solid var(--el-border-color);
    border-radius: 8px;
    background: var(--el-fill-color-lighter);
}

.cad-wizard-preview {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 240px;
    margin-top: 10px;
    border: 1px solid var(--el-border-color);
    border-radius: 8px;
    background: #0f1b28;
    overflow: hidden;
}

.cad-wizard-preview img {
    display: block;
    width: 100%;
    max-height: 360px;
    object-fit: contain;
}

.cad-wizard-preview-empty {
    font-size: 13px;
    color: #94a3b8;
}

.cad-wizard-warnings {
    margin-top: 10px;
    font-size: 12px;
}

.cad-wizard-warnings ul {
    margin: 4px 0 0;
    padding-left: 18px;
    max-height: 120px;
    overflow: auto;
}

.cad-wizard-summary {
    display: grid;
    grid-template-columns: 120px minmax(0, 1fr);
    gap: 8px 12px;
    margin: 0 0 16px;
    font-size: 13px;
}

.cad-wizard-summary dt {
    color: var(--el-text-color-secondary);
}

.cad-wizard-summary dd {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}

.cad-wizard-save {
    margin-top: 12px;
}

.cad-wizard-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.cad-wizard-footer > div {
    display: flex;
    gap: 8px;
}

@media (max-width: 767.9px) {
    .cad-wizard-row {
        grid-template-columns: 80px minmax(0, 1fr) 150px;
    }

    .cad-wizard-stats {
        grid-template-columns: 1fr;
    }
}
</style>
