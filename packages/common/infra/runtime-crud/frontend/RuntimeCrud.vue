<template>
    <section v-loading="state.loading" class="runtime-crud">
        <UiAlert v-if="state.error" :title="state.error" type="error" :closable="false" show-icon>
            <UiButton link @click="controller.select(resource)">{{ t('retry') }}</UiButton>
        </UiAlert>
        <div v-if="state.metadata?.permissions.read && (state.metadata.option?.title || metadataEditable)" class="flex items-center gap-12px mb-8px [&>.el-button]:[margin-inline-start:auto]">
            <h2 v-if="state.metadata.option?.title" class="m-0 text-lg font-semibold">{{ state.metadata.option.title }}</h2>
            <UiButton v-if="metadataEditable" :icon="'ep:setting'" :loading="metadataLoading" @click="openMetadataEditor()">
                {{ t('metadata') }}
            </UiButton>
        </div>

        <!-- 左树右表：布局本身也是元数据（`option.split`），页面不为任何一张表写死 -->
        <div v-if="state.metadata?.permissions.read && split" class="grid grid-cols-[260px_minmax(0,1fr)] gap-12px items-start max-[900px]:grid-cols-[minmax(0,1fr)]">
            <aside class="border-1px border-solid border-[var(--el-border-color-lighter)] rounded-4px p-8px max-h-70vh overflow-auto">
                <div class="flex items-center justify-between mb-8px">
                    <span class="font-semibold">{{ split.title || t('splitTitle') }}</span>
                    <UiButton link :icon="'ep:refresh'" :loading="treeLoading" @click="reloadTree" />
                </div>
                <UiInput v-if="treeSearch" v-model="keyword" class="mb-8px" size="small"
                    clearable :prefix-icon="'ep:search'" :placeholder="treeSearchPlaceholder" />
                <UiTree ref="treeRef" :data="treeRows" :props="treeProps" node-key="value"
                    :default-expanded-keys="expandedKeys" :expand-on-click-node="false"
                    :empty-text="keyword.trim() ? t('splitSearchEmpty') : t('splitEmpty')"
                    highlight-current @current-change="selectTreeNode">
                    <template #default="{ data }">
                        <span :class="data.item ? 'text-[var(--el-text-color-secondary)] text-13px' : ''">
                            {{ treeNodeLabel(data) }}
                            <span v-if="data.orphan" class="ml-4px text-12px text-[var(--el-text-color-placeholder)]">{{ t('splitOrphan') }}</span>
                        </span>
                    </template>
                </UiTree>
            </aside>
            <div class="min-w-0">
                <CrudPanel v-if="state.metadata?.permissions.read" v-bind="panelProps"
                    @save="saveRow" @update="updateRow" @remove="removeRow">
                    <slot name="toolbar" :search="state.search" :rawSearch="state.rawSearch" :reload="controller.load" />
                    <template #menu-before="scope">
                        <slot name="menu-before" v-bind="scope" />
                        <UiButton v-if="testSend" link type="primary" @click="openTestSend(scope.row)">{{ t('testSend') }}</UiButton>
                    </template>
                    <template v-if="definitionFormSlot" #definition-form="{ value, row, mode, readonly }">
                        <MetadataEditor v-if="mode === 'create' || (mode === 'update' && !readonly)" :model-value="asDefinitionText(value)"
                            ref="rowEditor" :creating="mode === 'create'" :open-assistant="openAssistant"
                            :code="String(row?.code ?? '')" code-locked @update:code="writeDefinitionCode(row, $event)"
                            @update:model-value="writeDefinitionDraft(row, $event)" @invalid="definitionInvalid = $event" />
                        <MetadataEditor v-else-if="definitionReadable(value)" :model-value="asDefinitionText(value)"
                            :code="String(row?.code ?? '')" code-locked readonly />
                        <pre v-else class="m-0 max-h-52vh overflow-auto px-10px py-8px rounded-4px text-12px leading-[1.6] whitespace-pre-wrap break-all bg-[var(--el-fill-color-light)]">{{ asDefinitionText(value) }}</pre>
                    </template>
                    <template v-for="(_, name) in columnSlots" :key="name" #[name]="scope">
                        <slot :name="name" v-bind="scope ?? {}" />
                    </template>
                    <template v-if="$slots.definition" #definition="{ row }">
                        <span :class="{ 'runtime-crud__definition-invalid': !summaryOf(row as Row).valid }">
                            {{ summaryTextOf(row as Row) }}
                        </span>
                    </template>
                </CrudPanel>
            </div>
        </div>
        <CrudPanel v-else-if="state.metadata?.permissions.read" v-bind="panelProps"
            @save="saveRow" @update="updateRow" @remove="removeRow">
            <slot name="toolbar" :search="state.search" :rawSearch="state.rawSearch" :reload="controller.load" />
            <template #menu-before="scope">
                <slot name="menu-before" v-bind="scope" />
                <UiButton v-if="testSend" link type="primary" @click="openTestSend(scope.row)">{{ t('testSend') }}</UiButton>
            </template>
            <template v-if="definitionFormSlot" #definition-form="{ value, row, mode, readonly }">
                <MetadataEditor v-if="mode === 'create' || (mode === 'update' && !readonly)" :model-value="asDefinitionText(value)"
                    ref="rowEditor" :creating="mode === 'create'" :open-assistant="openAssistant"
                    :code="String(row?.code ?? '')" code-locked @update:code="writeDefinitionCode(row, $event)"
                    @update:model-value="writeDefinitionDraft(row, $event)" @invalid="definitionInvalid = $event" />
                <MetadataEditor v-else-if="definitionReadable(value)" :model-value="asDefinitionText(value)"
                    :code="String(row?.code ?? '')" code-locked readonly />
                <pre v-else class="m-0 max-h-52vh overflow-auto px-10px py-8px rounded-4px text-12px leading-[1.6] whitespace-pre-wrap break-all bg-[var(--el-fill-color-light)]">{{ asDefinitionText(value) }}</pre>
            </template>
            <template v-for="(_, name) in columnSlots" :key="name" #[name]="scope">
                <slot :name="name" v-bind="scope ?? {}" />
            </template>
            <template v-if="$slots.definition" #definition="{ row }">
                <span :class="{ 'runtime-crud__definition-invalid': !summaryOf(row as Row).valid }">
                    {{ summaryTextOf(row as Row) }}
                </span>
            </template>
        </CrudPanel>
        <UiEmpty v-else-if="state.metadata" :description="t('denied')" />

        <UiDialog v-model="metadataDialogVisible" :title="t('metadataTitle')" width="min(1100px, 94vw)"
            destroy-on-close top="5vh" :close-on-click-modal="false">
            <UiAlert v-if="metadataError" :title="metadataError" type="error" :closable="false" show-icon />
            <MetadataEditor v-if="metadataDialogVisible" v-model="metadataText" :code="resource" code-locked
                ref="pageEditor" :open-assistant="openAssistant" @invalid="metadataInvalid = $event" />
            <template #footer>
                <UiButton @click="metadataDialogVisible = false">{{ t('cancel') }}</UiButton>
                <UiButton type="primary" :loading="metadataSaving" @click="saveMetadata">{{ t('save') }}</UiButton>
            </template>
        </UiDialog>

        <!-- 测试发送：字段由 option.testSend 声明，参数名从该行模板提取；端点走真投递链路。 -->
        <UiDialog v-model="testDialogVisible" :title="t('testSend')" width="min(560px, 92vw)"
            destroy-on-close>
            <UiAlert v-if="testError" :title="testError" type="error" :closable="false" show-icon />
            <UiForm v-if="testRow" label-position="top" class="runtime-crud__test-form">
                <UiAlert v-if="alarmTemplate" :title="t('authoritativeContentHint')" type="info" :closable="false" show-icon />
                <UiFormItem :label="testSend?.recipientLabel ?? t('recipient')">
                    <UiInput v-model="testRecipient" :placeholder="testSend?.recipientPlaceholder" clearable />
                </UiFormItem>
                <UiFormItem :label="t('templateContent')">
                    <UiInput :model-value="String(testRow.content ?? '')" type="textarea" :rows="4" readonly />
                    <UiButton v-if="alarmTemplate" link type="primary" class="mt-4px" @click="fillExampleAlarm">
                        {{ t('fillExampleAlarm') }}
                    </UiButton>
                </UiFormItem>
                <UiFormItem v-for="param in testParams" :key="param" :label="`${t('param')} {${param}}`">
                    <UiInput v-model="testValues[param]" :placeholder="`${t('param')} ${param}`" />
                </UiFormItem>
                <UiAlert v-if="testResult && testResult.unresolvedKeys?.length"
                    :title="t('unresolvedParamsHint') + testResult.unresolvedKeys.join('、')"
                    type="warning" :closable="false" show-icon />
                <UiAlert v-if="testResult"
                    :title="testResult.ok ? t('testSent') : t('testFailed')"
                    :type="testResult.ok ? 'success' : 'error'" :closable="false" show-icon>
                    <template #default>
                        <div>{{ testResult.rendered }}</div>
                        <div v-if="testResult.error">{{ testResult.error }}</div>
                        <div v-if="testResult.externalId">ID: {{ testResult.externalId }}</div>
                    </template>
                </UiAlert>
            </UiForm>
            <template #footer>
                <UiButton @click="testDialogVisible = false">{{ t('cancel') }}</UiButton>
                <UiButton type="primary" :loading="testLoading" @click="submitTestSend">
                    {{ t('confirm') }}
                </UiButton>
            </template>
        </UiDialog>
    </section>
</template>

<script setup lang="ts">
import { MENUS_CHANGED_EVENT } from '@zjarlin/navigation/events'
import { UiMessage, UiMessageBox, UiAlert, UiButton, UiInput, UiTree, UiEmpty, UiDialog, UiForm, UiFormItem } from '@zjarlin/ui-overlay'
import { computed, nextTick, onBeforeUnmount, reactive, ref, shallowRef, useSlots, watch } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { HOST_PAGE_AGENT } from '@zjarlin/ui-ports/shared/page-agent.ts'
import { metadataContext, metadataParameters, metadataPrompt } from './metadata-assistant.mjs'
import { useI18n } from 'vue-i18n'
import type { RuntimeSplitOption } from '../shared/index.ts'
import type { Metadata } from './types.ts'
import MetadataEditor from './MetadataEditor.vue'
import CrudPanel from './CrudPanel.vue'
import { definitionProblems, definitionSummaryOf, normalizeDefinition, parseDefinition } from './metadata-editor.mjs'
import { createController, initialState, type Row } from './controller.mjs'
import { messages } from './messages.ts'
import { exampleValuesOf, isAlarmTemplateParams, templateParamsOf, testSendOf } from './template-test.mjs'
import { requireRequestClient } from './transport.ts'
import { childLabelOf, expandedKeysOf, isSearchKeyword, searchTree, splitSearchOf, type TreeNode } from './split-search.mjs'
import { useRuntimeCrudService } from './service.ts'

const props = withDefaults(defineProps<{
    resource: string
    metadataEditable?: boolean
    /** 整列摘掉（表格 / 表单 / 查询都不渲染）。用于页面明确不要的列。 */
    hiddenColumns?: readonly string[]
    /** 按列 `prop` 叠加列配置（`tag` / `hide` / `tag.typeMap` …）。 */
    columnPatch?: Record<string, Record<string, unknown>>
    /** 显示勾选列；配合 `#toolbar` 的 `selected` 做批量操作。 */
    selection?: boolean
    /** 树表：按 `treeParentKey` 把一页扁平行折成 `children`。 */
    tree?: boolean
    treeParentKey?: string
    defaultExpandAll?: boolean
    /** 树表一次取多少行（默认仍是 10；树形页通常传 1000）。 */
    pageSize?: number
    /**
     * 页面级动态条件（例如用户页左树选中的 `{ deptId }`）。
     *
     * 只进 `page` 查询，不进新增体：它是「现在看哪些行」，不是「新行属于谁」。
     * 与元数据里的 `option.split` 分工相同：split 管归属，这一位管临时筛选。
     */
    filter?: Record<string, unknown>
    /**
     * 覆盖元数据里的 `option.actions`：哪些内建动作要关掉。
     * 页面自带新增/修改表单时用（例如租户页），不必为了这一位再写一条迁移。
     */
    actions?: Record<string, boolean>
}>(), { metadataEditable: true })
const { t } = useI18n({ useScope: 'local', messages })
const state = reactive(initialState())
/**
 * `definition` 自定义字段插槽的草稿：`null` = 本次弹窗没有用结构化编辑器改过定义。
 * 每次弹窗打开/关闭都清空，避免上一行的草稿串到下一行。
 */
const definitionDraft = ref<string | null>(null)
/** 编辑器里有没写回表单的 JSON（语法错 / 列 JSON 未应用）：保存前要拦住。 */
const definitionInvalid = ref(false)

// 页面只拿 token：资源端点与传输形态都由 backend 实现决定。
const service = useRuntimeCrudService()
const controller = createController(service, state, {
    failed: t('failed'), invalid: t('invalid'), denied: t('denied'), missingId: t('missingId')
}, { pageSize: props.pageSize, initialExtra: () => props.filter ?? {} })
// 服务端 `metadata` 已经把「元数据资源存在且当前用户可读可改」算成一位；
// 页面显式传 `false` 仍能整体关掉（`MetaTable` 就是这么做的）。
const metadataEditable = computed(() => props.metadataEditable !== false && state.metadata?.metadataEditable === true)

/**
 * 测试发送：只有元数据声明了 `option.testSend` 的资源才追加按钮。
 * 配置与参数名都在纯函数里解析，这里只留弹窗状态与请求。
 */
const testSend = computed(() => testSendOf(state.metadata ?? undefined))
const testDialogVisible = ref(false)
const testRow = ref<Row | null>(null)
const testRecipient = ref('')
const testParams = ref<string[]>([])
const testValues = reactive<Record<string, string>>({})
const testLoading = ref(false)
const testError = ref('')
const testResult = ref<{
    ok: boolean
    externalId: string | null
    error: string | null
    rendered: string
    unresolvedKeys?: readonly string[]
} | null>(null)
/**
 * 告警模板：正文里出现告警变量才显示「填入示例」与两层权威源提示。
 * 判断放在纯函数里，通用组件不写死某个业务表名（短信/邮件/站内信模板都复用本页）。
 */
const alarmTemplate = computed(() => isAlarmTemplateParams(testParams.value))

function fillExampleAlarm() {
    const examples = exampleValuesOf(testParams.value)
    for (const key of Object.keys(examples)) testValues[key] = examples[key]
}

const metadataDialogVisible = ref(false)
const metadataLoading = ref(false)
const metadataSaving = ref(false)
const metadataError = ref('')
const metadataText = ref('')
/** 编辑器里有一段没写回的 JSON：保存前拦住，避免把上一份合法文本静默存回去。 */
const metadataInvalid = ref(false)
/** 当前页是不是「元数据管理」自己（`runtime_resource` 的登记表）。 */
const isRuntimeRegistry = computed(() => props.resource === 'runtime_resource')
/**
 * 页面自定义字段插槽：`#<prop>`（列表整格）与 `#<prop>-form`（表单字段），
 * 排除 `toolbar` / `menu-before` 这两个框架插槽。
 */
const slots = useSlots()
const columnSlots = computed(() => {
    const names = Object.keys(slots)
    return Object.fromEntries(names
        .filter((name) => name !== 'toolbar' && name !== 'menu-before')
        .map((name) => [name, true]))
})
/**
 * 元数据管理自身：`definition` 的表单字段换成结构化编辑器（列表单元格走 `#definition` 摘要）。
 */
const definitionFormSlot = slots['definition-form'] !== undefined
/** 元数据编辑器当前这一行的资源编码（编辑器里可改 `@update:code`）。 */
const rowCodeOf = ref('')
const pageEditor = shallowRef<InstanceType<typeof MetadataEditor>>()
const rowEditor = shallowRef<InstanceType<typeof MetadataEditor>>()
const editor = computed(() => rowEditor.value ?? pageEditor.value)
const canFill = computed(() => {
    const permissions = state.metadata?.permissions
    if (!permissions?.read || state.metadata?.code !== props.resource) return false
    if (!rowEditor.value) return metadataEditable.value
    return isRuntimeRegistry.value && (rowEditor.value.creating ? permissions.create : permissions.update)
})
// 由顶栏发起的请求会打开编辑器，打开时不切换会话。关闭后旧请求、历史与草稿一起失效。
const session = ref(0)
watch(metadataDialogVisible, visible => { if (!visible) session.value++ }, { flush: 'sync' })
let requestedSnapshot: string | undefined
const openAssistant = useService(HOST_PAGE_AGENT, { optional: true })?.usePageAgent({
    id: () => rowEditor.value
        ? `registry:${rowEditor.value.creating ? 'new' : rowCodeOf.value}`
        : `metadata:${props.resource}:${session.value}`,
    enabled: () => canFill.value,
    panelTarget: () => editor.value?.panelTarget ?? null,
    prompt: () => metadataPrompt,
    getContext() {
        requestedSnapshot = editor.value?.snapshot()
        return editor.value?.context() ?? (state.metadata && metadataContext(state.metadata))
    },
    tools: [{
        name: 'fill_metadata', description: '按资源编码和字段标识填写当前元数据草稿，不保存。',
        parameters: metadataParameters,
        async execute(args, signal) {
            signal.throwIfAborted()
            if (!canFill.value || metadataLoading.value || metadataSaving.value) throw new Error(t('denied'))
            if (requestedSnapshot !== editor.value?.snapshot()) throw new Error(t('aiStale'))
            if (!editor.value) await openMetadataEditor(signal)
            signal.throwIfAborted()
            const target = editor.value
            if (!target || !canFill.value || metadataSaving.value) throw new Error(t('aiStale'))
            return target.fillDraft(args)
        }
    }]
})

/**
 * 左树右表的布局声明：`option.split`。
 *
 * | 键 | 含义 |
 * | --- | --- |
 * | `resource` | 左树的资源编码（一般就是父表） |
 * | `labelProp` | 树节点显示哪个字段（默认 `name`） |
 * | `valueProp` | 树节点取值用哪个字段（默认 `id`） |
 * | `filterProp` | 右表按哪个字段过滤 |
 * | `query` | 左树自己的静态过滤 |
 * | `title` | 左树标题 |
 * | `search` | 左树搜索（见 `split-search.mjs`） |
 */
const split = computed<RuntimeSplitOption | null>(() => {
    const value = state.metadata?.option?.split
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    const option = value as Record<string, unknown>
    if (typeof option.resource !== 'string' || option.resource.length === 0) return null
    return {
        resource: option.resource,
        labelProp: typeof option.labelProp === 'string' ? option.labelProp : 'name',
        valueProp: typeof option.valueProp === 'string' ? option.valueProp : 'id',
        filterProp: typeof option.filterProp === 'string' ? option.filterProp : '',
        query: option.query && typeof option.query === 'object' && !Array.isArray(option.query)
            ? option.query as Row : {},
        title: typeof option.title === 'string' ? option.title : '',
        search: option.search
    }
})
const treeRows = ref<TreeNode[]>([])
const treeLoading = ref(false)
const treeRef = ref<{ setCurrentKey?: (key: unknown) => void } | null>(null)
/**
 * 程序化设置高亮时抑制 `current-change`。
 *
 * `el-tree` 的 `setCurrentKey()` **会**发 `current-change`（内部走同一个
 * `handleCurrentChange`），于是「恢复高亮」会被当成「用户点了节点」再发一次列表
 * 请求，首屏还会发两遍。这里用一个同步开关把「我设的」和「用户点的」分开。
 */
let settingCurrent = false
const treeProps = computed(() => ({ label: split.value?.labelProp ?? 'name', children: 'children' }))
/** 左树搜索声明（`option.split.search`）；为空 = 组件不画搜索框。 */
const treeSearch = computed(() => splitSearchOf(split.value ?? undefined))
const treeSearchPlaceholder = computed(() => treeSearch.value?.placeholder || t('splitSearchPlaceholder'))
const keyword = ref('')
const expandedKeys = ref<string[]>([])
// 搜索要防抖：每敲一个字就发 2 个请求（父表 like + 子表 like）在真库上肉眼可见卡顿。
const SEARCH_DEBOUNCE = 300
let searchTimer: ReturnType<typeof setTimeout> | null = null

/**
 * 传给 `CrudPanel` 的 prop 包：隐藏列、列级 patch、勾选/树表与动作开关。
 * 列表区在 `CrudPanel.vue`，这里只做转手。
 */
const panelProps = computed(() => ({
    resource: props.resource,
    state,
    controller,
    metadata: state.metadata as Metadata,
    split: split.value,
    selection: props.selection,
    tree: props.tree,
    treeParentKey: props.treeParentKey,
    defaultExpandAll: props.defaultExpandAll,
    hiddenColumns: props.hiddenColumns,
    columnPatch: props.columnPatch,
    actions: props.actions,
}))


/**
 * `definition` 表单槽的读写桥。
 *
 * 文本先存 `definitionDraft`，提交前由 `submitRow` 替换 `row.definition`。
 */
function asDefinitionText(value: unknown): string {
    return typeof value === 'string' ? value : ''
}
function definitionReadable(value: unknown): boolean {
    const parsed = parseDefinition(asDefinitionText(value))
    return parsed.error === '' && parsed.doc !== null
}
function writeDefinitionDraft(row: Row | undefined, value: string) {
    definitionDraft.value = value
    if (row && typeof row === 'object') row.definition = value
}
/** 编辑器里改资源编码时同步给草稿里的 `code`（`definition-form` 的 `@update:code`）。 */
function writeDefinitionCode(row: Row | undefined, code: string) {
    rowCodeOf.value = code
    if (row && typeof row === 'object') row.code = code
}
/** 列表单元格摘要：表名 + 字段数；定义坏了就显示「定义无效」而不是整格空白。 */
function summaryOf(row: Row) {
    return definitionSummaryOf(row?.definition)
}
function summaryTextOf(row: Row): string {
    const summary = summaryOf(row)
    if (!summary.valid) return t('summaryInvalid')
    return `${summary.table || '—'} · ${t('definitionSummary', { count: summary.fields })}`
}

function saveRow(row: Row, done: () => void, stop?: () => void) {
    return submitRow('save', row, done, stop)
}
function updateRow(row: Row, index: number, done: () => void, stop?: () => void) {
    return submitRow('update', row, done, stop, index)
}

/**
 * 提交前把编辑器草稿写回 `row.definition`。
 *
 * 草稿的清理靠弹窗关闭：取消后再保存另一行时，上一行没提交的草稿已经作废。
 */
function submitRow(
    action: 'save' | 'update',
    row: Row,
    done: () => void,
    stop?: () => void,
    index = -1
) {
    let next = row
    if (definitionDraft.value !== null) {
        const draft = definitionDraft.value
        // 编辑器里有未写回的 JSON：不提交，但保留草稿，让用户回编辑器修完再存。
        if (definitionInvalid.value) {
            UiMessage.error(t('definitionProblems'))
            stop?.()
            return
        }
        const parsed = parseDefinition(draft)
        if (parsed.error !== '' || parsed.doc === null) {
            UiMessage.error(t('metadataInvalid'))
            stop?.()
            return
        }
        const code = String(row.code ?? '')
        const blockers = definitionProblems(normalizeDefinition(parsed.doc, code), code)
            .filter((problem) => problem.severity === 'error')
        if (blockers.length > 0) {
            UiMessage.error(`${t('definitionProblems')}（${blockers.length}）`)
            stop?.()
            return
        }
        next = { ...next, definition: draft }
        const close = () => {
            clearDefinitionDraft()
            done()
        }
        return action === 'save'
            ? controller.save(next, close, stop)
            : controller.update(next, index, close, stop)
    }
    return action === 'save' ? controller.save(next, done, stop) : controller.update(next, index, done, stop)
}

/** 弹窗关闭（无论保存还是取消）都要丢掉草稿：它是「当前这一行」的临时值。 */
function clearDefinitionDraft() {
    definitionDraft.value = null
    definitionInvalid.value = false
}

watch(metadataDialogVisible, () => { clearDefinitionDraft() })
watch(() => props.resource, (code) => {
    metadataDialogVisible.value = false
    clearDefinitionDraft()
    treeRows.value = []
    cancelSearch()
    keyword.value = ''
    expandedKeys.value = []
    void controller.select(code)
}, { immediate: true })
// 元数据到手后才知道有没有左树：有就去取父表那一页。
watch(() => split.value?.resource, (code) => { if (code) void loadTree() })
// 页面级条件（用户页部门树）：变化时回到第一页并按新条件取数。
watch(() => props.filter, (filter) => { void controller.setExtra(filter ?? {}) }, { deep: true })
// 关键词变化 → 防抖后重取左树（空关键词 = 回整表）。
watch(keyword, () => {
    if (!split.value) return
    cancelSearch()
    searchTimer = setTimeout(() => { searchTimer = null; void loadTree() }, SEARCH_DEBOUNCE)
})
onBeforeUnmount(() => { cancelSearch(); controller.dispose() })

function openTestSend(row: Row) {
    testRow.value = row
    testRecipient.value = ''
    testParams.value = templateParamsOf(row)
    for (const key of Object.keys(testValues)) delete testValues[key]
    for (const param of testParams.value) testValues[param] = ''
    testError.value = ''
    testResult.value = null
    testDialogVisible.value = true
}

async function submitTestSend() {
    const config = testSend.value
    const row = testRow.value
    if (config === null || row === null) return
    if (testRecipient.value.trim() === '') {
        testError.value = t('recipientRequired')
        return
    }
    testLoading.value = true
    testError.value = ''
    testResult.value = null
    try {
        // 请求客户端的 baseURL 已含管理端前缀，与其它页面包一样只写相对路径。
        testResult.value = await requireRequestClient().post<{
            ok: boolean
            externalId: string | null
            error: string | null
            rendered: string
            unresolvedKeys?: readonly string[]
        }>({
            url: '/iot/notify-template/test-send',
            data: {
                channel: config.channel,
                code: row.code,
                recipient: testRecipient.value,
                params: { ...testValues },
            },
        })
    } catch (error) {
        testError.value = error instanceof Error ? error.message : String(error)
    } finally {
        testLoading.value = false
    }
}

function cancelSearch() {
    if (searchTimer !== null) { clearTimeout(searchTimer); searchTimer = null }
}

/** 刷新按钮：有关键词就按关键词重搜，没有就回整树。 */
function reloadTree() {
    cancelSearch()
    return loadTree()
}

/**
 * 当前范围在树上对应的节点 key（`node-key` 是 `value`）。
 *
 * 整树视图里父节点 `value` 就是父值；搜索视图里是 `p:<父值>`（命中的子项是
 * `c:<父值>:<主键>`）。两个视图的 key 各有一套形状，所以「按范围找节点」必须
 * 知道自己站在哪个视图里。
 */
function scopeKeyOf(rows: TreeNode[], option: RuntimeSplitOption, scope: Row, searching: boolean): string | null {
    if (option.filterProp === '') return null
    const wanted = scope[option.filterProp]
    if (wanted === undefined || wanted === null || wanted === '') return null
    const key = `${searching ? 'p:' : ''}${String(wanted)}`
    return rows.some((row) => row.value === key) ? key : null
}

/** 节点文本：父节点用 `labelProp`，子节点显示被搜中的那个字段。 */
function treeNodeLabel(node: TreeNode): string {
    if (node.item === true) return childLabelOf(node) || String(node[split.value?.labelProp ?? 'name'] ?? '')
    return String(node[split.value?.labelProp ?? 'name'] ?? '')
}

/**
 * 取左树：有关键词就搜（父表 + 子表），没有就取父表的一页。
 *
 * 两条路径的区别只在**取数**：结果都渲染成同一棵树、点节点都走同一套
 * `setBase` / `pick`。所以搜索不是「第二个模式」，只是同一棵树换了数据源。
 */
async function loadTree() {
    const current = split.value
    if (!current) return
    const searching = isSearchKeyword(treeSearch.value, keyword.value)
    treeLoading.value = true
    try {
        // 退出搜索（关键词清空 / 已到 minLength 以下）时松开「只看这一行」。
        if (!searching && Object.keys(state.pick).length > 0) await controller.pick({})
        if (searching) {
            const nodes = await searchTree(service, {
                resource: props.resource,
                split: current as unknown as Record<string, unknown>,
                base: state.base,
                keyword: keyword.value,
                rowKey: String(state.metadata?.option?.rowKey ?? 'id')
            })
            treeRows.value = nodes
            expandedKeys.value = expandedKeysOf(nodes)
            // 搜索结果是「临时视图」：不默认选中第一项（右表保持当前范围），
            // 高亮只跟随「当前范围在搜索结果里露面的那一项」。
            setTreeCurrent(scopeKeyOf(nodes, current, state.scope, true))
            return
        }
        const result = await service.page(current.resource, {
            ...current.query, pageNo: 1, pageSize: 200, orderBy: current.labelProp
        })
        treeRows.value = (result.list ?? []).map((row) => ({
            ...row,
            value: String(row[current.valueProp] ?? '')
        })).filter((row) => row.value !== '')
        expandedKeys.value = []
        // 回到整树：先把高亮放回当前范围那一项（不是第一项）。
        const key = scopeKeyOf(treeRows.value, current, state.scope, false)
        if (key !== null) {
            setTreeCurrent(key)
            return
        }
        // 没有范围（首屏，或用户刚松开）：默认选中第一项。
        if (treeRows.value.length > 0) {
            const first = treeRows.value[0] as TreeNode
            setTreeCurrent(first.value)
            selectTreeNode(first)
        }
    } catch (error) {
        // 左树取不到不该把右表一起打成错误态：右表是整表视图，仍然可用。
        UiMessage.error(error instanceof Error ? error.message : t('failed'))
    } finally {
        treeLoading.value = false
    }
}

/** 程序化设置高亮（不发 `current-change`，见 `settingCurrent`）。 */
function setTreeCurrent(key: string | null) {
    settingCurrent = true
    try {
        treeRef.value?.setCurrentKey?.(key)
    } finally {
        settingCurrent = false
    }
}

/**
 * 点左树：父节点 = 换范围（右表整页），子节点 = 选它的父 + 只留那一行。
 */
function selectTreeNode(row: TreeNode | null) {
    if (settingCurrent) return
    const current = split.value
    if (!current || current.filterProp === '') return
    if (row?.item === true && row.parentValue !== undefined) {
        // 一次请求同时给范围与主键：分两次会有「整页 → 一行」的闪烁。
        void controller.focus(
            { [current.filterProp]: row.parentValue },
            { [String(state.metadata?.option?.rowKey ?? 'id')]: row.itemKey }
        )
        return
    }
    void controller.setBase(row === null ? {} : { [current.filterProp]: row[current.valueProp] })
}

async function openMetadataEditor(signal?: AbortSignal) {
    if (!metadataEditable.value || metadataLoading.value || metadataDialogVisible.value) return
    const resource = props.resource
    metadataLoading.value = true
    metadataError.value = ''
    try {
        const row = await service.definition(resource)
        if (resource !== props.resource || signal?.aborted || !metadataEditable.value || rowEditor.value) return
        if (row?.code !== resource || typeof row.definition !== 'string') {
            throw new Error(t('metadataMissing'))
        }
        const parsed = parseDefinition(row.definition)
        if (parsed.error !== '' || parsed.doc === null) {
            throw new Error(t('metadataInvalid'))
        }
        metadataText.value = row.definition
        metadataInvalid.value = false
        metadataDialogVisible.value = true
        await nextTick()
    } catch (error) {
        if (signal) throw error
        UiMessage.error(error instanceof Error ? error.message : t('failed'))
    } finally {
        metadataLoading.value = false
    }
}

/**
 * 「元数据」弹窗保存。
 *
 * 编辑器写回的是原文；这里再解析一次是保存链路的最后一道闸：
 * 语法坏 → 不进 JSON.parse 的异常分支；结构坏（不是对象）→ 明确报错；
 * 与后端同一套 `definitionProblems` 提前把「一保存就 400」的形状说出来。
 */
async function saveMetadata() {
    metadataSaving.value = true
    metadataError.value = ''
    try {
        if (metadataInvalid.value) {
            throw new Error(t('definitionProblems'))
        }
        const parsed = parseDefinition(metadataText.value)
        if (parsed.error === 'syntax' || parsed.error === 'shape') {
            throw new Error(t('metadataInvalid'))
        }
        const definition = normalizeDefinition(parsed.doc ?? {}, props.resource)
        const blockers = definitionProblems(definition, props.resource).filter((problem) => problem.severity === 'error')
        if (blockers.length > 0) {
            throw new Error(`${t('definitionProblems')}（${blockers.length}）`)
        }
        await service.saveDefinition(props.resource, definition)
        metadataDialogVisible.value = false
        UiMessage.success(t('saved'))
        await controller.select(props.resource)
        window.dispatchEvent(new Event(MENUS_CHANGED_EVENT))
    } catch (error) {
        metadataError.value = error instanceof Error ? error.message : t('failed')
    } finally {
        metadataSaving.value = false
    }
}

/** 行内删除由 CrudPanel 发起：确认 → 删除 → 登记表资源要重建宿主菜单。 */
function removeRow(row: Row, index: number) {
    void (async () => {
        await controller.remove(row, index, () => {})
        window.dispatchEvent(new Event(MENUS_CHANGED_EVENT))
    })()
}

defineExpose({ reload: () => controller.load() })
</script>

<script lang="ts">
/**
 * 元数据里 `option.actions` 的开关：`false` 表示这一页不用内建的增/改/删/查看按钮。
 * 页面显式传 `actions` 时优先用页面的那一份。
 */
function builtinActionOf(action: 'create' | 'update' | 'delete' | 'view', actions: unknown): boolean {
    if (!actions || typeof actions !== 'object' || Array.isArray(actions)) return true
    return (actions as Record<string, unknown>)[action] !== false
}
</script>
