<template>
    <section v-loading="state.loading" class="runtime-crud">
        <el-alert v-if="state.error" :title="state.error" type="error" :closable="false" show-icon>
            <el-button link @click="controller.select(resource)">{{ t('retry') }}</el-button>
        </el-alert>
        <div v-if="state.metadata?.permissions.read && (state.metadata.option?.title || metadataEditable)" class="runtime-crud__toolbar">
            <h2 v-if="state.metadata.option?.title" class="m-0 text-lg font-semibold">{{ state.metadata.option.title }}</h2>
            <el-button v-if="metadataEditable" :icon="Setting" :loading="metadataLoading" @click="openMetadataEditor()">
                {{ t('metadata') }}
            </el-button>
        </div>
        <!-- 左树右表：布局本身也是元数据（`option.split`），页面不为任何一张表写死 -->
        <div v-if="state.metadata?.permissions.read && split" class="runtime-crud__split">
            <aside class="runtime-crud__aside">
                <div class="runtime-crud__aside-header">
                    <span class="runtime-crud__aside-title">{{ split.title || t('splitTitle') }}</span>
                    <el-button link :icon="Refresh" :loading="treeLoading" @click="reloadTree" />
                </div>
                <!-- 搜索框也在元数据里声明（`option.split.search`）：搜父表与子表哪些字段是数据 -->
                <el-input v-if="treeSearch" v-model="keyword" class="runtime-crud__aside-search" size="small"
                    clearable :prefix-icon="Search" :placeholder="treeSearchPlaceholder" />
                <el-tree ref="treeRef" :data="treeRows" :props="treeProps" node-key="value"
                    :default-expanded-keys="expandedKeys" :expand-on-click-node="false"
                    :empty-text="keyword.trim() ? t('splitSearchEmpty') : t('splitEmpty')"
                    highlight-current @current-change="selectTreeNode">
                    <template #default="{ data }">
                        <span class="runtime-crud__node" :class="{ 'is-item': data.item }">
                            {{ treeNodeLabel(data) }}
                            <span v-if="data.orphan" class="runtime-crud__node-hint">{{ t('splitOrphan') }}</span>
                        </span>
                    </template>
                </el-tree>
            </aside>
            <div class="runtime-crud__main">
                <avue-crud v-if="state.metadata?.permissions.read" :key="resource" v-model="form"
                    v-model:page="state.page" :data="tableRows" :option="option"
                    :table-loading="state.loading" @row-save="saveRow"
                    @row-update="updateRow" @row-del="remove" @search-change="controller.search"
                    @search-reset="controller.reset"
                    @selection-change="handleSelectionChange" @sort-change="controller.sort"
                    @current-change="controller.current" @size-change="controller.size"
                    @refresh-change="controller.load">
                    <!-- 页面级动作（导出 / 批量删除…）与内置「新增」同一排，避免按钮散在标题区、搜索区与表格工具条。 -->
                    <template #menu-left>
                        <slot name="toolbar" :search="state.search" :rawSearch="state.rawSearch" :selected="selectedRows" :reload="controller.load" />
                    </template>
                    <!-- 枚举列按元数据 tag 标记渲染成标签；有 dictType 时颜色取数据字典配置。 -->
                    <template v-for="column in tagColumns" #[column.prop]="scope">
                        <!-- 页面给了同名列插槽就整格替换（例如用户状态要就地开关，而不是只读标签）。 -->
                        <slot v-if="$slots[column.prop]" :name="column.prop" v-bind="scope" />
                        <el-tag v-else v-bind="tagViewOf(column, scope.label, dictOptionOf(column, scope.row))" size="small">{{ scope.label }}</el-tag>
                    </template>
                    <!-- menu-before 是 Avue 的操作列前置插槽：追加按钮而不覆盖自带的编辑/删除/查看。 -->
                    <!--
                        元数据登记表自身：`definition` 不再用 textarea。表单里是「基础信息 + 字段表格 +
                        高级 JSON」，列表里是摘要。插槽名 `definition-form` 由 Avue 的
                        `getSlotName(column, 'F')` 映射到列的 `-form` 后缀，只影响编辑弹窗，
                        列表单元格仍走下面的 `#definition`。
                    -->
                    <template v-if="isRuntimeRegistry" #definition-form="{ value, type, readonly }">
                        <MetadataEditor v-if="type !== 'view' && !readonly" :model-value="asDefinitionText(value)"
                            ref="rowEditor" :creating="type === 'add'" :open-assistant="openAssistant"
                            :code="String(form.code ?? '')" code-locked @update:code="form.code = $event"
                            @update:model-value="writeDefinitionDraft" @invalid="definitionInvalid = $event" />
                        <!-- 查看态也走表单 + 表格；原文坏到解析不了时才退回原文，问题不能藏进空骨架。 -->
                        <MetadataEditor v-else-if="definitionReadable(value)" :model-value="asDefinitionText(value)"
                            :code="String(form.code ?? '')" code-locked readonly />
                        <pre v-else class="runtime-crud__definition-json">{{ asDefinitionText(value) }}</pre>
                    </template>
                    <template v-if="isRuntimeRegistry" #definition="{ row }">
                        <span :class="{ 'runtime-crud__definition-invalid': !summaryOf(row).valid }">
                            {{ summaryTextOf(row) }}
                        </span>
                    </template>
                    <template #menu-before="{ row }">
                        <!-- 页面级行内动作（视图权限 / 数据权限…）先渲染，测试发送随后。 -->
                        <slot name="menu-before" :row="row" />
                        <el-button v-if="testSend" link type="primary" @click="openTestSend(row)">
                            {{ t('testSend') }}
                        </el-button>
                    </template>
                </avue-crud>
            </div>
        </div>
        <avue-crud v-else-if="state.metadata?.permissions.read" :key="resource" v-model="form"
            v-model:page="state.page" :data="tableRows" :option="option" :table-loading="state.loading"
            @row-save="saveRow" @row-update="updateRow" @row-del="remove"
            @search-change="controller.search" @search-reset="controller.reset"
            @selection-change="handleSelectionChange" @sort-change="controller.sort" @current-change="controller.current"
            @size-change="controller.size" @refresh-change="controller.load">
            <template #menu-left>
                <slot name="toolbar" :search="state.search" :rawSearch="state.rawSearch" :selected="selectedRows" :reload="controller.load" />
            </template>
            <template v-for="column in tagColumns" #[column.prop]="scope">
                <slot v-if="$slots[column.prop]" :name="column.prop" v-bind="scope" />
                <el-tag v-else v-bind="tagViewOf(column, scope.label, dictOptionOf(column, scope.row))" size="small">{{ scope.label }}</el-tag>
            </template>
            <template v-if="isRuntimeRegistry" #definition-form="{ value, type, readonly }">
                <MetadataEditor v-if="type !== 'view' && !readonly" :model-value="asDefinitionText(value)"
                    ref="rowEditor" :creating="type === 'add'" :open-assistant="openAssistant"
                    :code="String(form.code ?? '')" code-locked @update:code="form.code = $event"
                    @update:model-value="writeDefinitionDraft" @invalid="definitionInvalid = $event" />
                <MetadataEditor v-else-if="definitionReadable(value)" :model-value="asDefinitionText(value)"
                    :code="String(form.code ?? '')" code-locked readonly />
                <pre v-else class="runtime-crud__definition-json">{{ asDefinitionText(value) }}</pre>
            </template>
            <template v-if="isRuntimeRegistry" #definition="{ row }">
                <span :class="{ 'runtime-crud__definition-invalid': !summaryOf(row).valid }">
                    {{ summaryTextOf(row) }}
                </span>
            </template>
            <template #menu-before="{ row }">
                <slot name="menu-before" :row="row" />
                <el-button v-if="testSend" link type="primary" @click="openTestSend(row)">
                    {{ t('testSend') }}
                </el-button>
            </template>
        </avue-crud>
        <el-empty v-else-if="state.metadata" :description="t('denied')" />

        <el-dialog v-model="metadataDialogVisible" :title="t('metadataTitle')" width="min(1100px, 94vw)"
            destroy-on-close top="5vh" :close-on-click-modal="false">
            <el-alert v-if="metadataError" :title="metadataError" type="error" :closable="false" show-icon />
            <!--
                与「元数据管理」页同一份编辑器：基础信息 / 字段定义 / 高级 JSON 三个页签。
                此前那版三个 tab（表格列 / 查询条件 / JSON）只能改显示名与 `search`，
                必填、存储类型、权限点都改不到 —— 用户只能在 JSON tab 里手改。
            -->
            <MetadataEditor v-if="metadataDialogVisible" v-model="metadataText" :code="resource" code-locked
                ref="pageEditor" :open-assistant="openAssistant" @invalid="metadataInvalid = $event" />
            <template #footer>
                <el-button @click="metadataDialogVisible = false">{{ t('cancel') }}</el-button>
                <el-button type="primary" :loading="metadataSaving" @click="saveMetadata">{{ t('save') }}</el-button>
            </template>
        </el-dialog>

        <!-- 测试发送：字段由 option.testSend 声明，参数名从该行模板提取；端点走真投递链路。 -->
        <el-dialog v-model="testDialogVisible" :title="t('testSend')" width="min(560px, 92vw)"
            destroy-on-close>
            <el-alert v-if="testError" :title="testError" type="error" :closable="false" show-icon />
            <el-form v-if="testRow" label-position="top" class="runtime-crud__test-form">
                <el-alert v-if="alarmTemplate" :title="t('authoritativeContentHint')" type="info" :closable="false" show-icon />
                <el-form-item :label="testSend?.recipientLabel ?? t('recipient')">
                    <el-input v-model="testRecipient" :placeholder="testSend?.recipientPlaceholder" clearable />
                </el-form-item>
                <el-form-item :label="t('templateContent')">
                    <el-input :model-value="String(testRow.content ?? '')" type="textarea" :rows="4" readonly />
                    <el-button v-if="alarmTemplate" link type="primary" class="mt-4px" @click="fillExampleAlarm">
                        {{ t('fillExampleAlarm') }}
                    </el-button>
                </el-form-item>
                <el-form-item v-for="param in testParams" :key="param" :label="`${t('param')} {${param}}`">
                    <el-input v-model="testValues[param]" :placeholder="`${t('param')} ${param}`" />
                </el-form-item>
                <el-alert v-if="testResult && testResult.unresolvedKeys?.length"
                    :title="t('unresolvedParamsHint') + testResult.unresolvedKeys.join('、')"
                    type="warning" :closable="false" show-icon />
                <el-alert v-if="testResult"
                    :title="testResult.ok ? t('testSent') : t('testFailed')"
                    :type="testResult.ok ? 'success' : 'error'" :closable="false" show-icon>
                    <template #default>
                        <div>{{ testResult.rendered }}</div>
                        <div v-if="testResult.error">{{ testResult.error }}</div>
                        <div v-if="testResult.externalId">ID: {{ testResult.externalId }}</div>
                    </template>
                </el-alert>
            </el-form>
            <template #footer>
                <el-button @click="testDialogVisible = false">{{ t('cancel') }}</el-button>
                <el-button type="primary" :loading="testLoading" @click="submitTestSend">
                    {{ t('confirm') }}
                </el-button>
            </template>
        </el-dialog>
    </section>
</template>
<script setup lang="ts">
import { Refresh, Search, Setting } from '@element-plus/icons-vue'
import { MENUS_CHANGED_EVENT } from '@zjarlin/navigation/events'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, nextTick, onBeforeUnmount, reactive, ref, shallowRef, watch } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { HOST_PAGE_AGENT } from '@zjarlin/ui-ports/shared/page-agent.ts'
import { metadataContext, metadataParameters, metadataPrompt } from './metadata-assistant.mjs'
import { useI18n } from 'vue-i18n'
import type { MetadataField, RuntimeSplitOption } from '../shared/index.ts'
import MetadataEditor from './MetadataEditor.vue'
import { definitionProblems, definitionSummaryOf, normalizeDefinition, parseDefinition } from './metadata-editor.mjs'
import { avueDefaultSortOf, avueLongDictionaries, createController, initialState, treeRowsOf, type Row } from './controller.mjs'
import { messages } from './messages.ts'
import { exampleValuesOf, isAlarmTemplateParams, templateParamsOf, testSendOf } from './template-test.mjs'
import { isTagColumn, tagViewOf } from './tag-display.mjs'
import { getDictOptions } from '@zjarlin/ui-ports/host/dict'
import { requireRequestClient } from './transport.ts'
import { childLabelOf, expandedKeysOf, isSearchKeyword, searchTree, splitSearchOf, type TreeNode } from './split-search.mjs'
import { useRuntimeCrudService } from './service.ts'

const props = withDefaults(defineProps<{
    resource: string
    metadataEditable?: boolean
    /** 整列摘掉（表格 / 表单 / 查询都不渲染）。用于页面明确不要的列。 */
    hiddenColumns?: readonly string[]
    /** 按列 `prop` 叠加 Avue 列配置（`hide` / `tag` / `addDisplay` …）。 */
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
     * 覆盖元数据里的 `option.actions`：哪些 Avue 内建动作要关掉。
     * 页面自带新增/修改表单时用（例如租户页），不必为了这一位再写一条迁移。
     */
    actions?: Record<string, boolean>
}>(), { metadataEditable: true })
const { t } = useI18n({ useScope: 'local', messages })
const state = reactive(initialState())
const form = ref<Row>({})
/** 勾选行（`selection` 打开时由 avue-crud 维护），供 `#toolbar` 的批量动作使用。 */
const selectedRows = ref<Row[]>([])
const handleSelectionChange = (rows: Row[] | undefined) => { selectedRows.value = rows ?? [] }

/** 树表用：扁平行 → `children`；非树资源原样返回同一份数组。 */
const tableRows = computed(() => {
    if (props.tree !== true) return state.rows
    const rowKey = state.metadata?.option?.rowKey
    return treeRowsOf(
        state.rows,
        props.treeParentKey ?? 'parentId',
        typeof rowKey === 'string' && rowKey !== '' ? rowKey : 'id'
    )
})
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
/**
 * `definition` 表单槽的草稿。
 *
 * Avue 的自定义表单槽只发 `value`，没有 setter；行内编辑要落到提交体里只能先把
 * 文本存在这里，`row-save` / `row-update` 的包装函数再把它写回 `row.definition`。
 * `null` = 本次弹窗没有用结构化编辑器改过定义（保持元数据原值不动）。
 */
const definitionDraft = ref<string | null>(null)
/** 编辑器里有没写回表单的 JSON（语法错 / 列 JSON 未应用）：保存前要拦住。 */
const definitionInvalid = ref(false)
/** 当前页是不是「元数据管理」自己（`runtime_resource` 的登记表）。 */
const isRuntimeRegistry = computed(() => props.resource === 'runtime_resource')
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
        ? `registry:${rowEditor.value.creating ? 'new' : form.value.code}`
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
 * 形状刻意只有七个键（都可由登记人填 JSON）：
 *
 * | 键 | 含义 |
 * | --- | --- |
 * | `resource` | 左树的资源编码（一般就是父表，例如 `dict_type`） |
 * | `labelProp` | 树节点显示哪个字段（默认 `name`） |
 * | `valueProp` | 树节点取值用哪个字段（默认 `id`） |
 * | `filterProp` | 右表按哪个字段过滤（例如 `dictType`） |
 * | `query` | 左树自己的静态过滤（例如 `{ "deleted": 0 }`） |
 * | `title` | 左树标题（缺省用组件词条「上级分类」） |
 * | `search` | 左树搜索：`{ "parent": ["name"], "child": ["label"] }`（见 `split-search.mjs`） |
 *
 * 为什么放在元数据而不是写一个「字典页」组件：任何「父表 + 子表」形状都长得一样
 * （字典类型/字典项、产品/设备、目录/文件），写一次组件就只有一份布局知识；
 * 每加一对表只加一条 JSON。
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
/** 左树搜索声明（`option.split.search`）；为空 = 这张表的父表不值得搜（组件不画搜索框）。 */
const treeSearch = computed(() => splitSearchOf(split.value ?? undefined))
const treeSearchPlaceholder = computed(() => treeSearch.value?.placeholder || t('splitSearchPlaceholder'))
const keyword = ref('')
const expandedKeys = ref<string[]>([])
// 搜索要防抖：每敲一个字就发 2 个请求（父表 like + 子表 like）在真库上肉眼可见卡顿。
const SEARCH_DEBOUNCE = 300
let searchTimer: ReturnType<typeof setTimeout> | null = null
/**
 * 元数据里的 `option.actions` 开关：`false` 表示这一页不用 Avue 自带的增/改/删/
 * 查看按钮（用户页的写动作走自己的表单，行内动作由 `#menu-before` 提供）。
 * 没声明一律按 true —— 既有登记的行为逐字不变。
 */
function builtinActionOf(action: 'create' | 'update' | 'delete' | 'view'): boolean {
    const actions = props.actions ?? state.metadata?.option?.actions
    if (!actions || typeof actions !== 'object' || Array.isArray(actions)) return true
    return (actions as Record<string, unknown>)[action] !== false
}
const option = computed(() => {
    const base = state.metadata?.option
    // 后端口径的 `asc`/`desc` 不能直接给 Element Plus：它只认 `ascending`/`descending`，
    // `desc` 会被当成升序，把后端排好的倒序在客户端翻回去（见 controller.mjs 注释）。
    const defaultSort = avueDefaultSortOf(state.metadata ?? undefined)
    // 没配子列的 dynamic 列在 Avue 里既渲染不出可编辑字段，又会把存量 JSON 数组的
    // 字符串元素当对象写 `$cellEdit`，打开编辑弹窗即抛 TypeError（见 controller.mjs）。
    // 这里只改展示形态；controller 负责装载时 stringify、提交时 parse，后端口径不变。
    const rawColumns = base?.column
    const hidden = new Set(props.hiddenColumns ?? [])
    const patch = props.columnPatch ?? {}
    let columns = Array.isArray(rawColumns)
        ? rawColumns.map((column) => {
            const item = column as Record<string, unknown>
            // 元数据管理自身：definition 的编辑与单元格都有自定义槽，列类型只剩查询栏会用。
            // Avue 的 `searchType` 就是为此存在的：查询栏用单行输入，不继承 textarea 的 minRows:16。
            // 编辑弹窗里 Avue 默认两列（span 12），而 definition 是整块编辑器：两列并排时
            // 左列只有一个资源编码、下方整片留白。code 与 definition 都占满整行，编辑器拿全宽。
            if (isRuntimeRegistry.value && (item?.prop === 'code' || item?.prop === 'definition')) {
                return item?.prop === 'definition'
                    ? { ...item, searchType: 'input', span: 24 }
                    : { ...item, span: 24 }
            }
            if (item?.type !== 'dynamic' || (item.children as Record<string, unknown> | undefined)?.column) return column
            return { ...item, type: 'textarea', minRows: 3, span: item.span ?? 24 }
        })
        : undefined
    if (columns !== undefined) {
        columns = columns
            .filter((column) => !hidden.has(String((column as Record<string, unknown>)?.prop ?? '')))
            .map((column) => {
                const item = column as Record<string, unknown>
                const extra = patch[String(item.prop ?? '')]
                return extra === undefined ? column : { ...item, ...extra }
            })
    }
    return {
        searchSpan: 6,
        searchMenuSpan: 6,
        searchMenuPosition: 'left',
        // 兜底：元数据若带 storage，把 long 列的字典值统一成字符串（见 controller.mjs）。
        // 正常路径由后端 metadata() 出口按字段类型归一化，那里才是权威修正。
        // dynamic → textarea 的展示修正也在这一份 columns 里；不要再展开原始 columns
        // 把它盖掉。
        ...avueLongDictionaries(columns === undefined ? base : { ...base, column: columns }),
        // 必须放在元数据之后：覆盖元数据里的后端口径原值。
        ...(defaultSort === undefined ? {} : { defaultSort }),
        ...(props.selection === true ? { selection: true } : {}),
        ...(props.tree === true
            ? {
                tree: true,
                treeProps: { children: 'children' },
                defaultExpandAll: props.defaultExpandAll !== false,
            }
            : {}),
        // 元数据登记表自己的编辑弹窗：definition 是「表单 + 字段表」，默认宽度放不下。
        ...(isRuntimeRegistry.value ? { dialogWidth: '85%' } : {}),
        title: '',
        // 新增需要「归属」：有没有范围是**数据**（`state.scope`），不是「树上高亮了谁」。
        // 用后者会让「搜索视图里没高亮」顺手把新增也关掉，而右表其实还在某个类型下。
        addBtn: state.metadata?.permissions.create === true
            && builtinActionOf('create')
            && (!split.value || split.value.filterProp === '' || Object.keys(state.scope).length > 0),
        editBtn: state.metadata?.permissions.update === true && builtinActionOf('update'),
        delBtn: state.metadata?.permissions.delete === true && builtinActionOf('delete'),
        viewBtn: state.metadata?.permissions.read === true && builtinActionOf('view')
    }
})
/**
 * `definition` 表单槽的读写桥。
 *
 * `value` 来自 Avue 内部表单的克隆，不能原地改；文本先存 `definitionDraft`，
 * `saveRow` / `updateRow` 在提交前替换 `row.definition`。列表单元格的摘要也复用
 * 同一个解析器（`definitionSummaryOf`），坏 JSON 会显示「定义无效」而不是整格空白。
 */
function asDefinitionText(value: unknown): string {
    return typeof value === 'string' ? value : ''
}

/** 查看态只有「能解析成对象」的定义才用只读表单；坏原文直接显示，避免把问题藏进空骨架。 */
function definitionReadable(value: unknown): boolean {
    const parsed = parseDefinition(asDefinitionText(value))
    return parsed.error === '' && parsed.doc !== null
}

/**
 * 槽里的编辑器只能发值、不能写 Avue 的表单模型，所以草稿存在这里。
 *
 * 生命周期用「弹窗关闭」而不是「记住是哪一行」：Avue 每次表单变化都会把
 * `v-model` 换成新的克隆对象，按引用比对会在保存时判成「不是同一行」而丢草稿；
 * 而 `hide()` 一定会把表单重置成 `{}`（见下面的 `watch(form)`），取消/提交后的
 * 残留都能可靠清掉。
 */
function writeDefinitionDraft(value: string) {
    definitionDraft.value = value
    // 同步到 Avue 的表单模型：新增时 `definition` 有 `required` 规则，
    // 只把草稿存在组件里的话，表单校验会继续看到空值而拒绝提交。
    // 这一步同时让 `row-save` 收到的是最新文本（submitRow 仍会兜一次）。
    if (form.value && typeof form.value === 'object') {
        form.value.definition = value
    }
}

/** 列表单元格摘要：表名 + 字段数；定义坏了就显示「定义无效」而不是整格空白。 */
function summaryOf(row: Row) {
    return definitionSummaryOf(row?.definition)
}

function summaryTextOf(row: Row): string {
    const summary = summaryOf(row)
    if (!summary.valid) {
        return t('summaryInvalid')
    }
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
 * 草稿的清理靠弹窗关闭（`watch(form)` 的 `{}`）：取消后再保存另一行时，
 * 上一行没提交的草稿已经作废，不可能被拼进当前行。
 */
function submitRow(
    action: 'save' | 'update',
    row: Row,
    done: () => void,
    stop?: () => void,
    index = -1
) {
    let next = row
    // 树表的 `children` 是客户端折出来的展示结构，不是实体字段；带进 update 会多一批嵌套行。
    if (props.tree === true && Array.isArray(row.children)) {
        const { children: _children, ...rest } = row
        next = rest
    }
    if (definitionDraft.value !== null) {
        const draft = definitionDraft.value
        // 编辑器里有未写回的 JSON：不提交，但**保留草稿**，让用户回编辑器修完再存。
        if (definitionInvalid.value) {
            ElMessage.error(t('definitionProblems'))
            stop?.()
            return
        }
        const parsed = parseDefinition(draft)
        if (parsed.error !== '' || parsed.doc === null) {
            ElMessage.error(t('metadataInvalid'))
            stop?.()
            return
        }
        const code = String(row.code ?? '')
        const blockers = definitionProblems(normalizeDefinition(parsed.doc, code), code)
            .filter((problem) => problem.severity === 'error')
        if (blockers.length > 0) {
            // 编辑器底部有同一份列表；这里再兜一次，避免把必然 400 的形状提交出去。
            ElMessage.error(`${t('definitionProblems')}（${blockers.length}）`)
            stop?.()
            return
        }
        next = { ...next, definition: draft }
        // 提交成功（`done` 由 controller 在刷新列表前调用）才丢草稿；失败时用户还要改。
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

/**
 * 需要标签化的枚举列。只认元数据里显式声明 `tag` 的列，未声明的列继续走 Avue
 * 默认渲染；用原始 metadata 而不是 `option.value`，是因为后者可能做过展示修正。
 */
const tagColumns = computed(() => {
    const columns = (option.value as { column?: MetadataField[] }).column
    if (!Array.isArray(columns)) return []
    return columns.filter(isTagColumn)
})
/** 按元数据声明的 dictType + 当前行值取字典项；颜色跟随数据字典页面里的配置。 */
const dictOptionOf = (column: MetadataField, row: Row) => {
    const dictType = column.dictType
    if (typeof dictType !== 'string' || dictType === '') return undefined
    const value = row?.[column.prop]
    if (value === undefined || value === null || value === '') return undefined
    return getDictOptions(dictType).find((item) => String(item.value) === String(value))
}
watch(form, (value) => {
    // 弹窗被 Avue 收起时 `tableForm` 会重置成 `{}`：草稿与它的行引用一起作废。
    if (!value || Object.keys(value).length === 0) {
        clearDefinitionDraft()
    }
})
watch(() => props.resource, (code) => {
    metadataDialogVisible.value = false
    form.value = {}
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
 * 知道自己站在哪个视图里 —— 靠 `rows[0].value` 猜前缀会在「搜索结果里第一项
 * 恰好是子项」时猜错，那种错误只在特定关键词下出现。
 */
function scopeKeyOf(rows: TreeNode[], option: RuntimeSplitOption, scope: Row, searching: boolean): string | null {
    if (option.filterProp === '') return null
    const wanted = scope[option.filterProp]
    if (wanted === undefined || wanted === null || wanted === '') return null
    const key = `${searching ? 'p:' : ''}${String(wanted)}`
    return rows.some((row) => row.value === key) ? key : null
}

/** 节点文本：父节点用 `labelProp`（交给 el-tree），子节点显示被搜中的那个字段。 */
function treeNodeLabel(node: TreeNode): string {
    if (node.item === true) return childLabelOf(node) || String(node[split.value?.labelProp ?? 'name'] ?? '')
    return String(node[split.value?.labelProp ?? 'name'] ?? '')
}

/**
 * 取左树：有关键词就搜（父表 + 子表），没有就取父表的一页。
 *
 * 两条路径的区别只在**取数**：结果都渲染成同一棵树、点节点都走同一套
 * `setBase` / `pick`。所以搜索不是「第二个模式」，只是同一棵树换了数据源。
 *
 * 分页上限 200：超出的父表不适合当树用（那是另一套「懒加载」需求）；
 * 搜索时每侧每个字段取 `split.search.limit` 行（默认 50）。
 */
async function loadTree() {
    const current = split.value
    if (!current) return
    const searching = isSearchKeyword(treeSearch.value, keyword.value)
    treeLoading.value = true
    try {
        // 退出搜索（关键词清空 / 已到 minLength 以下）时松开「只看这一行」：
        // 那一行是搜索给的临时视图，树回到整表了、右表还锁着一行，看起来像数据没了。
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
            // 否则用户刚输完字、右表就被换成他还没看过的第一名。
            // 高亮只跟随「当前范围在搜索结果里露面的那一项」（没露面就不高亮）——
            // 高亮是提示，不是状态：范围与右表都不因搜索而改变。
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
        // 回到整树：先把高亮放回**当前范围**那一项（不是第一项）。用户可能刚搜过、
        // 点过别的类型；回到整树就跳回第一名会让他以为范围变了。
        const key = scopeKeyOf(treeRows.value, current, state.scope, false)
        if (key !== null) {
            setTreeCurrent(key)
            return
        }
        // 没有范围（首屏，或用户刚松开）：默认选中第一项。
        // 右表要是「整表混着所有类型」，用户第一眼看到的是无序数据。
        if (treeRows.value.length > 0) {
            const first = treeRows.value[0] as TreeNode
            setTreeCurrent(first.value)
            selectTreeNode(first)
        }
    } catch (error) {
        // 左树取不到不该把右表一起打成错误态：右表是整表视图，仍然可用。
        ElMessage.error(error instanceof Error ? error.message : t('failed'))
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
 *
 * 子节点也是「范围 + 主键」，不是新的查询语言：`focus` 一次给两样；两者都进
 * `page`、都不进新增体 —— 新建的字典项属于这个类型，但主键是它自己的。
 */
function selectTreeNode(row: TreeNode | null) {
    // 程序化设置高亮也会走到这里（`el-tree.setCurrentKey()` 会 emit `current-change`）。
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
        ElMessage.error(error instanceof Error ? error.message : t('failed'))
    } finally {
        metadataLoading.value = false
    }
}

/**
 * 「元数据」弹窗保存。
 *
 * 编辑器写回的是**原文**；这里再解析一次是保存链路的最后一道闸：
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
            // 一次把全部问题说出来：编辑器底部的检查列表同判据，这里只是兜底。
            throw new Error(`${t('definitionProblems')}（${blockers.length}）`)
        }
        await service.saveDefinition(props.resource, definition)
        metadataDialogVisible.value = false
        ElMessage.success(t('saved'))
        await controller.select(props.resource)
        window.dispatchEvent(new Event(MENUS_CHANGED_EVENT))
    } catch (error) {
        metadataError.value = error instanceof Error ? error.message : t('failed')
    } finally {
        metadataSaving.value = false
    }
}

async function remove(row: Row, index: number, done: () => void) {
    try {
        await ElMessageBox.confirm(t('remove'), t('confirm'), {
            confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning'
        })
    } catch { return }
    await controller.remove(row, index, done)
    // 登记表里删一行 = 注销一个运行期资源：宿主菜单需要跟着重建。
    window.dispatchEvent(new Event(MENUS_CHANGED_EVENT))
}
defineExpose({ reload: () => controller.load() })
</script>

<style scoped>
.runtime-crud__toolbar {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 8px;
}
.runtime-crud__toolbar > .el-button { margin-inline-start: auto; }
.runtime-crud__metadata-form {
    margin-bottom: 12px;
}

/* 左树右表：树宽固定、表格自适应；窄屏下退化成上下两块，不做第二套布局组件。 */
.runtime-crud__split {
    display: grid;
    grid-template-columns: 260px minmax(0, 1fr);
    gap: 12px;
    align-items: start;
}

@media (max-width: 900px) {
    .runtime-crud__split {
        grid-template-columns: minmax(0, 1fr);
    }
}

.runtime-crud__aside {
    border: 1px solid var(--el-border-color-lighter);
    border-radius: 4px;
    padding: 8px;
    max-height: 70vh;
    overflow: auto;
}

.runtime-crud__aside-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 8px;
}

.runtime-crud__aside-title {
    font-weight: 600;
}

.runtime-crud__aside-search {
    margin-bottom: 8px;
}

/* 子节点是「搜索命中」而不是分类本身：弱化一点、留出缩进差异。 */
.runtime-crud__node.is-item {
    color: var(--el-text-color-secondary);
    font-size: 13px;
}

.runtime-crud__node-hint {
    margin-left: 4px;
    font-size: 12px;
    color: var(--el-text-color-placeholder);
}

.runtime-crud__main {
    min-width: 0;
}

/* 元数据登记表：查看态的原文与列表里的坏定义。 */
.runtime-crud__definition-json {
    margin: 0;
    max-height: 52vh;
    overflow: auto;
    padding: 8px 10px;
    border-radius: 4px;
    font-size: 12px;
    line-height: 1.6;
    white-space: pre-wrap;
    word-break: break-all;
    background: var(--el-fill-color-light);
}

.runtime-crud__definition-invalid {
    color: var(--el-color-danger);
}
</style>
