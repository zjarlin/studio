<template>
    <section v-loading="state.loading" class="runtime-crud">
        <el-alert v-if="state.error" :title="state.error" type="error" :closable="false" show-icon>
            <el-button link @click="controller.select(resource)">{{ t('retry') }}</el-button>
        </el-alert>
        <div v-if="state.metadata?.permissions.read" class="runtime-crud__toolbar">
            <h2 v-if="state.metadata.option?.title" class="m-0 text-lg font-semibold">{{ state.metadata.option.title }}</h2>
            <el-button v-if="metadataEditable" :icon="Setting" :loading="metadataLoading" @click="openMetadataEditor">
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
                    v-model:page="state.page" :data="state.rows" :option="option"
                    :table-loading="state.loading" @row-save="controller.save"
                    @row-update="controller.update" @row-del="remove" @search-change="controller.search"
                    @search-reset="controller.reset" @sort-change="controller.sort"
                    @current-change="controller.current" @size-change="controller.size"
                    @refresh-change="controller.load">
                    <!-- 枚举列按元数据 tag 标记渲染成标签；有 dictType 时颜色取数据字典配置。 -->
                    <template v-for="column in tagColumns" #[column.prop]="{ row, label }">
                        <el-tag v-bind="tagViewOf(column, label, dictOptionOf(column, row))" size="small">{{ label }}</el-tag>
                    </template>
                    <!-- menu-before 是 Avue 的操作列前置插槽：追加按钮而不覆盖自带的编辑/删除/查看。 -->
                    <template #menu-before="{ row }">
                        <el-button v-if="testSend" link type="primary" @click="openTestSend(row)">
                            {{ t('testSend') }}
                        </el-button>
                    </template>
                </avue-crud>
            </div>
        </div>
        <avue-crud v-else-if="state.metadata?.permissions.read" :key="resource" v-model="form"
            v-model:page="state.page" :data="state.rows" :option="option" :table-loading="state.loading"
            @row-save="controller.save" @row-update="controller.update" @row-del="remove"
            @search-change="controller.search" @search-reset="controller.reset"
            @sort-change="controller.sort" @current-change="controller.current"
            @size-change="controller.size" @refresh-change="controller.load">
            <template v-for="column in tagColumns" #[column.prop]="{ row, label }">
                <el-tag v-bind="tagViewOf(column, label, dictOptionOf(column, row))" size="small">{{ label }}</el-tag>
            </template>
            <template #menu-before="{ row }">
                <el-button v-if="testSend" link type="primary" @click="openTestSend(row)">
                    {{ t('testSend') }}
                </el-button>
            </template>
        </avue-crud>
        <el-empty v-else-if="state.metadata" :description="t('denied')" />

        <el-dialog v-model="metadataDialogVisible" :title="t('metadataTitle')" width="min(1000px, 92vw)"
            destroy-on-close>
            <el-alert v-if="metadataError" :title="metadataError" type="error" :closable="false" show-icon />
            <el-tabs>
            <el-tab-pane :label="t('columns')" :disabled="!metadataDocument">
                <el-table :data="queryFields" row-key="prop" max-height="50vh">
                    <el-table-column prop="prop" :label="t('fieldKey')" min-width="130" />
                    <el-table-column :label="t('fieldLabel')" min-width="160">
                        <template #default="{ row }"><el-input v-model="row.label" :aria-label="`${t('fieldLabel')} ${row.prop}`" @input="writeDocument" /></template>
                    </el-table-column>
                    <el-table-column :label="t('visible')" width="100">
                        <template #default="{ row }"><el-switch :model-value="!row.hide" :aria-label="`${t('visible')} ${row.prop}`" @change="row.hide = !row.hide; writeDocument()" /></template>
                    </el-table-column>
                    <el-table-column :label="t('order')" width="110">
                        <template #default="{ $index }">
                            <el-button link :icon="ArrowUp" :title="t('up')" :aria-label="t('up')" :disabled="$index === 0" @click="moveColumn($index, -1)" />
                            <el-button link :icon="ArrowDown" :title="t('down')" :aria-label="t('down')" :disabled="$index === queryFields.length - 1" @click="moveColumn($index, 1)" />
                        </template>
                    </el-table-column>
                </el-table>
            </el-tab-pane>
            <el-tab-pane :label="t('queryFields')" :disabled="!metadataDocument">
            <el-form v-if="queryFields.length" label-position="top" class="runtime-crud__metadata-form">
                <el-form-item :label="t('queryFields')">
                    <el-checkbox-group v-model="selectedSearchFields">
                        <el-checkbox v-for="field in queryFields" :key="field.prop" :label="field.prop">
                            {{ field.label || field.prop }}
                        </el-checkbox>
                    </el-checkbox-group>
                </el-form-item>
            </el-form>
            </el-tab-pane>
            <el-tab-pane label="JSON">
            <el-input v-model="metadataText" type="textarea" :rows="24" spellcheck="false"
                @input="syncMetadataDocument" />
            </el-tab-pane>
            </el-tabs>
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
import { ArrowDown, ArrowUp, Refresh, Search, Setting } from '@element-plus/icons-vue'
import { MENUS_CHANGED_EVENT } from '@ui-kit/features/navigation/events'
import { ElMessage, ElMessageBox } from 'element-plus'
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type {
    MetadataDocument,
    MetadataField,
    RuntimeSplitOption,
} from '../shared/index.ts'
import { avueDefaultSortOf, avueLongDictionaries, createController, initialState, type Row } from './controller.mjs'
import { messages } from './messages.ts'
import { exampleValuesOf, isAlarmTemplateParams, templateParamsOf, testSendOf } from './template-test.mjs'
import { isTagColumn, tagViewOf } from './tag-display.mjs'
import { getDictOptions } from '@zjarlin/system-dict-ui/dict'
import { requireRequestClient } from './transport.ts'
import { childLabelOf, expandedKeysOf, isSearchKeyword, searchTree, splitSearchOf, type TreeNode } from './split-search.mjs'
import { useRuntimeCrudService } from './service.ts'

const props = defineProps<{ resource: string; metadataEditable?: boolean }>()
const { t } = useI18n({ useScope: 'local', messages })
const state = reactive(initialState())
const form = ref<Row>({})
// 页面只拿 token：资源端点与传输形态都由 backend 实现决定。
const service = useRuntimeCrudService()
const controller = createController(service, state, {
    failed: t('failed'), invalid: t('invalid'), denied: t('denied'), missingId: t('missingId')
})
const metadataEditable = computed(() => props.metadataEditable === true && state.metadata?.metadataEditable !== false)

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
const metadataDocument = ref<MetadataDocument | null>(null)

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
const queryFields = computed<MetadataField[]>(() => {
    const columns = metadataDocument.value?.option?.column
    if (!Array.isArray(columns)) return []
    return columns
})
const selectedSearchFields = computed<string[]>({
    get: () => queryFields.value.filter((field) => field.search === true).map((field) => field.prop),
    set: (selectedFields) => {
        for (const field of queryFields.value) field.search = selectedFields.includes(field.prop)
        metadataText.value = JSON.stringify(metadataDocument.value, null, 2)
    },
})
const option = computed(() => {
    const base = state.metadata?.option
    // 后端口径的 `asc`/`desc` 不能直接给 Element Plus：它只认 `ascending`/`descending`，
    // `desc` 会被当成升序，把后端排好的倒序在客户端翻回去（见 controller.mjs 注释）。
    const defaultSort = avueDefaultSortOf(state.metadata ?? undefined)
    // 没配子列的 dynamic 列在 Avue 里既渲染不出可编辑字段，又会把存量 JSON 数组的
    // 字符串元素当对象写 `$cellEdit`，打开编辑弹窗即抛 TypeError（见 controller.mjs）。
    // 这里只改展示形态；controller 负责装载时 stringify、提交时 parse，后端口径不变。
    const rawColumns = base?.column
    const columns = Array.isArray(rawColumns)
        ? rawColumns.map((column) => {
            const item = column as Record<string, unknown>
            if (item?.type !== 'dynamic' || (item.children as Record<string, unknown> | undefined)?.column) return column
            return { ...item, type: 'textarea', minRows: 3, span: item.span ?? 24 }
        })
        : undefined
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
        title: '',
        // 新增需要「归属」：有没有范围是**数据**（`state.scope`），不是「树上高亮了谁」。
        // 用后者会让「搜索视图里没高亮」顺手把新增也关掉，而右表其实还在某个类型下。
        addBtn: state.metadata?.permissions.create === true
            && (!split.value || split.value.filterProp === '' || Object.keys(state.scope).length > 0),
        editBtn: state.metadata?.permissions.update === true,
        delBtn: state.metadata?.permissions.delete === true,
        viewBtn: state.metadata?.permissions.read === true
    }
})
/**
 * 需要标签化的枚举列。只认元数据里显式声明 `tag` 的列，未声明的列继续走 Avue
 * 默认渲染；用原始 metadata 而不是 `option.value`，是因为后者可能做过展示修正。
 */
const tagColumns = computed(() => {
    const columns = state.metadata?.option?.column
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
watch(() => props.resource, (code) => {
    form.value = {}
    treeRows.value = []
    cancelSearch()
    keyword.value = ''
    expandedKeys.value = []
    void controller.select(code)
}, { immediate: true })
// 元数据到手后才知道有没有左树：有就去取父表那一页。
watch(() => split.value?.resource, (code) => { if (code) void loadTree() })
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

async function openMetadataEditor() {
    metadataLoading.value = true
    metadataError.value = ''
    try {
        const row = await service.definition(props.resource)
        if (row?.code !== props.resource || typeof row.definition !== 'string') {
            throw new Error(t('metadataMissing'))
        }
        const document: unknown = JSON.parse(row.definition)
        if (!isMetadataDocument(document)) {
            throw new Error(t('metadataInvalid'))
        }
        metadataDocument.value = document
        metadataText.value = JSON.stringify(metadataDocument.value, null, 2)
        metadataDialogVisible.value = true
    } catch (error) {
        ElMessage.error(error instanceof Error ? error.message : t('failed'))
    } finally {
        metadataLoading.value = false
    }
}

function writeDocument() {
    metadataText.value = JSON.stringify(metadataDocument.value, null, 2)
}

function moveColumn(index: number, delta: number) {
    const fields = queryFields.value
    const field = fields[index]
    if (!field || index + delta < 0 || index + delta >= fields.length) return
    fields.splice(index, 1)
    fields.splice(index + delta, 0, field)
    writeDocument()
}

function syncMetadataDocument() {
    metadataDocument.value = null
    try {
        const next: unknown = JSON.parse(metadataText.value)
        if (isMetadataDocument(next)) {
            metadataDocument.value = next
        }
    } catch {
        // 保存时统一校验并展示语法错误；编辑过程中保留用户原文。
    }
}

async function saveMetadata() {
    metadataSaving.value = true
    metadataError.value = ''
    try {
        const parsed: unknown = JSON.parse(metadataText.value)
        if (!isMetadataDocument(parsed)) {
            throw new Error(t('metadataInvalid'))
        }
        const definition = parsed
        if (definition.code !== props.resource) {
            throw new Error(t('metadataCodeMismatch'))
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

function isMetadataDocument(value: unknown): value is MetadataDocument {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
}

async function remove(row: Row, index: number, done: () => void) {
    try {
        await ElMessageBox.confirm(t('remove'), t('confirm'), {
            confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning'
        })
    } catch { return }
    await controller.remove(row, index, done)
}
</script>

<style scoped>
.runtime-crud__toolbar {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 8px;
}
.runtime-crud__toolbar .el-button { margin-inline-start: auto; }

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
</style>
