<!--
  物模型草稿编辑器：模型键 + 表格/JSON + 导入/导出。
  组件向导与模型库共用这一份，避免“新建组件”和“新建模型”各自维护一套导入导出。
-->
<template>
    <section class="thing-model-draft">
        <div class="draft-toolbar">
            <label class="key-field">
                <span>{{ t('iotModels.modelKey') }}</span>
                <!--
                  标识由模型标题自动派生（中文转拼音），**不可手工编辑**：
                  它是模型在库里的稳定主键，点位/告警/组态全按它对齐，写进库后再改会让引用全部失联。
                  已有模型（正在编辑旧版本）连标题都不再影响这个值 —— 新标题只会发布成新版本，键不变。
                -->
                <el-input :model-value="key" :aria-label="t('iotModels.modelKey')"
                    :placeholder="t('iotModels.modelKeyHint')" readonly />
                <!-- 说明必须常显，不能只押在 placeholder 上：标识一旦派生出来（默认标题就有值），
                     placeholder 永远不显示，用户看到的是一个填了值、只读、却没人解释为什么不能改的输入框。 -->
                <span class="key-hint">{{ t('iotModels.modelKeyHint') }}</span>
            </label>
            <div class="draft-actions">
                <el-segmented v-model="mode" :options="modes" />
                <el-button :icon="Upload" @click="fileInput?.click()">{{ t('iotModels.import') }}</el-button>
                <el-button :icon="Download" @click="exportDocument">{{ t('iotModels.exportDraft') }}</el-button>
            </div>
        </div>
        <!-- `key-locked` 必须透传：新建草稿里导入的行还没进过库，标识要跟着名称走；
             编辑已有模型时一个字符都不许动。 -->
        <ThingModelEditor v-if="mode === 'grid'" ref="editorRef" v-model="document" :key-locked="keyLocked" class="body" />
        <el-input v-else v-model="document" :aria-label="t('iotModels.json')" class="body source" type="textarea"
            :rows="20" />
        <input ref="fileInput" type="file" accept="application/json,.json,.tm.json" hidden @change="importDocument" />
    </section>
</template>
<script setup lang="ts">
import { Download, Upload } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ThingModelEditor from './ThingModelEditor.vue'
import { downloadJsonFile, isValidModelKey, modelFileName } from './modelTransfer.mjs'
import { modelKeyOfDocument, parseThingModelRows } from './thingModelDocument.ts'

const props = defineProps<{
    /** 已有模型：标识固定为库里那一条，标题改动只发布新版本。 */
    keyLocked?: boolean
    beforeImport?: () => Promise<boolean>
}>()
// 不能用 `key` 作 model 名：Vue 会把组件标签上的 key 当 vnode 特殊属性消费掉，
// 父级传值到不了 props，且值变化会让本组件被重新挂载（输入丢失）。
const key = defineModel<string>('modelKey', { required: true })
const document = defineModel<string>('document', { required: true })
const { t } = useI18n()
const mode = ref<'grid' | 'json'>('grid')
const modes = computed(() => [
    { label: t('iotModels.grid'), value: 'grid' },
    { label: t('iotModels.json'), value: 'json' }
])
const fileInput = ref<HTMLInputElement>()
/** `flushEdits()` 返回「提交后的文档字符串」：校验/发布要立刻用它派生标识，不能等 prop 回灌。 */
const editorRef = ref<{ validate: () => string[]; flushEdits: () => string }>()

/**
 * 模型标题 → 模型标识。**这是模型标识唯一的写入点**。
 *
 * 文档里没有标题（刚打开空白草稿）时保持空串，由校验提示「请填写模型标题」；
 * 已有模型的键来自库里（`keyLocked`），这里一个字符都不动。
 */
function deriveKey(source?: string) {
    if (props.keyLocked) return
    const derived = modelKeyOfDocument(source ?? document.value)
    if (derived !== key.value) key.value = derived
}

// 用 `() => deriveKey()` 而不是直接传函数：`watch` 会把新值当第一个实参传进来，
// 而 `deriveKey` 的第一个参数是「文档字符串」—— 直接传函数等于把 `keyLocked` 的
// `true`/`false` 当成文档去解析，解锁那一刻会派生出空键把已有标识抹掉。
watch(() => document.value, () => deriveKey(), { immediate: true })
watch(() => props.keyLocked, () => deriveKey())

/** 返回第一条校验错误；表格编辑先提交 pending 单元格，JSON 模式至少校验可解析。 */
function validate(): string[] {
    // 网格模式下 `flushEdits()` 会顺手把 pending 的标题写回文档并返回新文本，
    // 标识必须按**这一份**派生（读 `document.value` 在 emit 之后虽然通常也已更新，
    // 但那是父级 ref 的时序，不该成为正确性的前提）。
    const submitted = mode.value === 'grid' ? editorRef.value?.flushEdits() : undefined
    deriveKey(submitted)
    if (submitted !== undefined && submitted !== document.value) document.value = submitted
    const errors = mode.value === 'grid' ? editorRef.value?.validate() || [] : []
    const modelKey = key.value?.trim() ?? ''
    // 「标识为空」在新建草稿里 99% 是标题没填：文案要指向标题，否则用户会去搜一个只读输入框。
    if (!modelKey) errors.unshift(t('iotModels.titleRequired'))
    else if (!isValidModelKey(modelKey)) errors.unshift(t('iotModels.keyInvalid'))
    if (mode.value === 'json') {
        try {
            // 只验能否解析；`lockKeys` 与网格模式一致，避免同一份文档两种理解。
            parseThingModelRows(document.value, { lockKeys: props.keyLocked === true })
        } catch {
            errors.push(t('iotModels.invalidImport'))
        }
    }
    return errors
}

async function importDocument(event: Event) {
    const file = (event.target as HTMLInputElement).files?.[0]
    if (!file) return
    try {
        const text = await file.text()
        if (props.beforeImport && !(await props.beforeImport())) return
        document.value = text
        // 键由导入文档的标题派生：文件名里的键只是上一个宿主的叫法，不作为本平台标识。
        deriveKey()
        try {
            // 导入到新草稿：文件里的键不算「已落库」，表格里改名时随名称重算；
            // 导入到已有模型：键来自库里，原样保留（`props.keyLocked` 为真）。
            parseThingModelRows(text, { lockKeys: props.keyLocked === true })
            mode.value = 'grid'
            ElMessage.success(t('iotModels.imported'))
        } catch {
            mode.value = 'json'
            ElMessage.warning(t('iotModels.invalidImport'))
        }
    } catch (cause) {
        ElMessage.error(cause instanceof Error ? cause.message : String(cause))
    } finally {
        if (fileInput.value) fileInput.value.value = ''
    }
}

function flushEdits() {
    const submitted = mode.value === 'grid' ? editorRef.value?.flushEdits() : undefined
    deriveKey(submitted)
}
function exportDocument() {
    flushEdits()
    downloadJsonFile(modelFileName(key.value), document.value)
}

defineExpose({ validate, flushEdits })
</script>
<style scoped>
.thing-model-draft {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-height: 0;
}

.draft-toolbar {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
}

.key-field {
    display: flex;
    align-items: center;
    gap: 8px;
    flex: 1 1 320px;
}

.key-field .el-input {
    flex: 1;
}

.key-hint {
    flex: 0 0 auto;
    font-size: 12px;
    color: var(--el-text-color-secondary);
}

.draft-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
}

.body {
    min-height: 360px;
}

.source :deep(textarea) {
    font-family: monospace;
}
</style>
