import {
    PAGE_ASSET_ACTIONS,
    PAGE_LAYOUT_CODES,
    PAGE_SWITCH_ACTION,
    PAGE_WIDGET_CODES,
    PAGE_WIDGET_SYMBOLS,
    assetFormWriteBody,
    formDefaults,
    formValuesFromRow,
    normalizeFormValues,
    normalizePagePayload,
    normalizeProductNodes,
    resolveBindPatches,
    resolveColumns,
    resolveEffectiveMeta,
    descriptorFromResourceOption,
    resolveFilterBarConfig,
    resolveSortQuery,
    resolveTreeNodes,
    resourcePageSearch,
    validateFormValues,
    withMetaConfig
} from '@scada-widgets/plugins/page-widgets/page-widgets.mjs'
import type { NodeDataRequest } from '@zjarlin/canvas-kernel/plugin/types'
import { reactive } from 'vue'
import type { PageDataSource, ScadaPageDataService } from '../../shared/index.ts'
import { isIotPageSource, normalizePageSource } from '../../shared/page-source.mjs'

// 页面控件数据提供者：把画布控件上抛的取数/动作请求转成真实接口调用。
// 控件不直接访问网络，鉴权、取数与错误提示都收敛在这里。

/** 资产表单状态：按数据来源共享，表单控件只读渲染。 */
export interface PageFormState {
    visible: boolean
    mode: 'create' | 'edit'
    id: string | number | null
    values: Record<string, unknown>
    errors: string[]
    saving: boolean
    error: string
}

export interface PageWidgetState {
    /** 控件只读消费：分类树、表格行、分页与错误都来自这里。 */
    tree: unknown[]
    /** 筛选栏的分类下拉选项（接口原始树的形态，控件侧再归一化成 value/label）。 */
    categories: unknown[]
    rows: unknown[]
    total: number
    pageNo: number
    pageSize: number
    query: Record<string, unknown>
    /** 运行期元数据：命中元数据规则时覆盖节点配置的列/查询字段；空对象表示回落配置。 */
    meta: Record<string, unknown>
    /** 当前排序列与方向：翻页时随取数一起发出去，否则第 2 页会回到默认顺序。 */
    sortProp: string
    sortOrder: 'ascending' | 'descending' | ''
    /** 来源登记声明（`runtime-crud/<code>/metadata` 的列/表单）：空对象表示这个来源没有。 */
    sourceDescriptor: Record<string, unknown>
    /** 行选中键：由宿主回填，控件据此渲染选中态。 */
    selectedKey: string
    /** 树选中标识：与行选中分开，树节点高亮只认这一项。 */
    selectedId: string
    form: PageFormState
    status: 'idle' | 'loading' | 'ready' | 'error'
    error: string
}

export interface PageWidgetNode {
    id: string
    symbol: string
    config?: Record<string, unknown>
}

function emptyForm(): PageFormState {
    return {
        visible: false,
        mode: 'create',
        id: null,
        values: {},
        errors: [],
        saving: false,
        error: ''
    }
}

function emptyState(): PageWidgetState {
    return {
        tree: [],
        categories: [],
        rows: [],
        total: 0,
        pageNo: 1,
        pageSize: 10,
        query: {},
        meta: {},
        sortProp: '',
        sortOrder: '',
        sourceDescriptor: {},
        selectedKey: '',
        selectedId: '',
        form: emptyForm(),
        status: 'idle',
        error: ''
    }
}

function message(cause: unknown) {
    return cause instanceof Error ? cause.message : String(cause)
}

/**
 * 一张画面内的页面控件状态机。
 * 分类选中按数据来源共享（同来源的表格一起联动），查询条件与分页按节点独立。
 *
 * 取数与写入全部经注入的 `service`：树、分页、分类下拉与表单增删改都不在这里拼 URL，
 * 换宿主（演示数据、只读大屏）只换 provider，状态机一行不改。
 */
export function createPageDataStore(service: ScadaPageDataService) {
    const byNode = reactive<Record<string, PageWidgetState>>({})
    const nodes = new Map<string, PageWidgetNode>()
    const categoryBySource = new Map<string, unknown>()
    // 查询条件按数据来源共享：查询栏与同一来源的表格联动，与分类选中同一套规则。
    const queryBySource = new Map<string, Record<string, unknown>>()
    // 绑定按目标节点记录：params 提交给接口并参与元数据选择，meta 只参与元数据选择。
    const boundByNode = new Map<string, { params: Record<string, unknown>; meta: Record<string, unknown> }>()
    // 已取过数的控件：布局重渲染/多个视图共享同一状态时，不重复打接口。
    const loaded = new Set<string>()

    function boundOf(nodeId: string) {
        const existing = boundByNode.get(nodeId)
        if (existing) {
            return existing
        }
        const created = { params: {}, meta: {} }
        boundByNode.set(nodeId, created)
        return created
    }

    /** 元数据规则看得到当前所有生效值：来源分类、查询条件与绑定写入的值。 */
    function valuesOf(nodeId: string) {
        const categoryId = String(categoryBySource.get(sourceOf(nodeId)) ?? '')
        return {
            ...(categoryId ? { categoryId } : {}),
            ...(queryBySource.get(sourceOf(nodeId)) ?? {}),
            ...boundOf(nodeId).meta
        }
    }

    /**
     * 重算某个节点的运行期元数据。
     * 没配元数据规则时结果是空对象，控件回落节点配置——不配置就等于今天的行为。
     */
    function applyMeta(nodeId: string) {
        state(nodeId).meta = resolveEffectiveMeta(nodes.get(nodeId)?.config ?? {}, valuesOf(nodeId)) ?? {}
    }

    /**
     * 按绑定表把源控件的端口值推给目标控件：先记录参数与元数据，再让目标取数。
     * 悬空目标（节点已删）直接忽略，不把配置错误升级成运行时异常。
     */
    async function applyBindings(nodeId: string, port: string, payload: Record<string, unknown>) {
        const patches = resolveBindPatches(nodes.get(nodeId)?.config?.binds, port, payload)
        const targets = new Set<string>()
        for (const patch of patches) {
            if (!nodes.has(patch.nodeId)) {
                continue
            }
            const bound = boundOf(patch.nodeId)
            bound.meta = { ...bound.meta, ...patch.params }
            if (patch.input === 'params') {
                bound.params = { ...bound.params, ...patch.params }
            }
            targets.add(patch.nodeId)
        }
        for (const target of targets) {
            applyMeta(target)
            await load(target)
        }
    }

    function state(nodeId: string): PageWidgetState {
        byNode[nodeId] ||= emptyState()
        return byNode[nodeId]
    }

    /** 按请求里声明的联动目标找节点；找不到（节点已删/未配置）时返回 undefined 走同来源。 */
    function linkedNodeOf(value: unknown) {
        const id = typeof value === 'string' ? value.trim() : ''
        return id ? nodes.get(id) : undefined
    }

    function sourceOf(nodeId: string) {
        return String(nodes.get(nodeId)?.config?.source ?? 'product')
    }

    /**
     * 画布配置里的来源是自由字符串（历史画面可能写了别的值，也可能还没配）。
     *
     * 判别与端点形状只有一份规则：`shared/page-source.mjs`。走 `iot-*` 的来源保留
     * 左树右表与「按所选产品收窄」的既有语义，其余标识按 `runtime-crud/<code>` 发。
     * 收窄只做一次，免得每个调用点各写一遍三元表达式。
     */
    function sourceOfKind(source: string): PageDataSource {
        return normalizePageSource(source) || 'product'
    }

    /**
     * 通用资源的登记声明：每个来源只拉一次，失败就当「这个来源没有声明」。
     *
     * 它是「任何 runtime_resource 都能当页面来源」的最后一米：登记表里已经有中文列名、
     * 枚举、必填与只读位，控件不该要求每张画布再手抄一遍。拉不到（无权限、登记被删、
     * 断网）**不抛**：一张画面上的某个节点来源暂时不可读，不该让整张画面白屏 ——
     * 退回「没有声明」，控件按手写配置或内置来源渲染，用户仍看得见、仍能改。
     */
    const descriptorBySource = new Map<string, Record<string, unknown>>()
    async function descriptorOf(source: string): Promise<Record<string, unknown>> {
        const key = sourceOfKind(source)
        const cached = descriptorBySource.get(key)
        if (cached !== undefined) {
            return cached
        }
        let descriptor: Record<string, unknown> = {}
        if (!isIotPageSource(key)) {
            try {
                const metadata = await service.metadata(key)
                const option = (metadata?.option ?? {}) as Record<string, unknown>
                descriptor = (descriptorFromResourceOption(option, String(option.title ?? key)) ??
                    {}) as Record<string, unknown>
            } catch {
                descriptor = {}
            }
        }
        descriptorBySource.set(key, descriptor)
        return descriptor
    }

    /**
     * 节点配置 + 来源登记声明：登记是「没手抄时才用」的那一层。
     *
     * `sourceOverride` 给「请求里显式带了来源」的调用点用：动作可能从一个
     * `source` 与节点配置不同的控件上抛（布局把来源统一写在布局节点上），
     * 这时要按**请求实际打的来源**取登记，否则会拿另一张资源的列去归一化表单。
     */
    async function configOf(nodeId: string, sourceOverride?: string): Promise<Record<string, unknown>> {
        const config = nodes.get(nodeId)?.config ?? {}
        const source = String(sourceOverride || config.source || 'product')
        if (sourceOverride && source !== String(config.source ?? 'product')) {
            // 来源被覆盖**只丢列/查询字段**：它们是给原来源手抄的，套到另一个来源上会
            // 「按 A 的列去渲染 B 的行」。其余键（`writePath` / `rowKey` / `pagination` …）
            // 是节点级行为声明，与来源无关，丢掉会让「登记来源 + 资产写路径」这个组合失效。
            const { columns: _columns, queryFields: _queryFields, sourceDescriptor: _ignored, ...rest } = config
            const descriptor = await descriptorOf(source)
            const base = { ...rest, source }
            return Object.keys(descriptor).length ? withMetaConfig(base, { sourceDescriptor: descriptor }) : base
        }
        const descriptor = await descriptorOf(source)
        if (!Object.keys(descriptor).length) {
            return config
        }
        const merged = withMetaConfig(config, { sourceDescriptor: descriptor })
        // 登记声明同步进节点状态：表格/查询/表单三个控件都从 `data.sourceDescriptor` 取，
        // 只有一处合并，三个控件看到的就是同一份列。
        const kind = sourceOfKind(source)
        for (const node of nodes.values()) {
            if (sourceOfKind(String(node.config?.source ?? 'product')) === kind) {
                state(node.id).sourceDescriptor = descriptor
            }
        }
        return merged
    }

    async function fetchTree(nodeId: string, current: PageWidgetState) {
        // 配了静态树数据就不再请求接口：配置是唯一数据源。
        const configured = resolveTreeNodes(nodes.get(nodeId)?.config ?? {})
        if (configured.length) {
            current.tree = configured
            return
        }
        const source = sourceOfKind(String(nodes.get(nodeId)?.config?.source ?? ''))
        // 通用资源没有「左树右表」的默认树：留空，由资产显式给 `tree`。
        // 这里不能拿列表第一页冒充树 —— 那会把「没有树」变成「一棵按分页截断的树」。
        if (!isIotPageSource(source)) {
            current.tree = []
            return
        }
        // 左侧树只列业务产品本身，不再引入产品/设备分类。
        const payload = await service.page('product', { pageNo: 1, pageSize: 200 })
        current.tree = normalizeProductNodes(payload)
    }

    /**
     * 筛选栏的分类下拉：产品页取产品分类树、设备页取设备分类树。
     *
     * 这是「筛选项的数据」，与列表查询条件无关，所以单独一个请求种类（`category`）：
     * 复用 `select` 会把设备的分类选中误记成「左树选中的产品」。
     * `categorySource` 为 `none` 时清空，不让上一张画面的选项留在下拉里。
     */
    async function fetchCategories(_nodeId: string, current: PageWidgetState) {
        const settings = resolveFilterBarConfig(nodes.get(_nodeId)?.config ?? {})
        if (settings.categorySource === 'none') {
            current.categories = []
            return
        }
        // 通用资源没有分类维度：不发必然 404 的请求，下拉直接为空。
        if (!isIotPageSource(settings.categorySource)) {
            current.categories = []
            return
        }
        // 存接口原树，不在宿主这层转 value/label：归一化只有一处（筛选栏控件调
        // `normalizeCategoryTreeOptions`），宿主多转一遍会让「空分类」判定出现两套口径。
        current.categories = await service.categories(sourceOfKind(settings.categorySource))
    }

    async function fetchList(
        _nodeId: string,
        current: PageWidgetState,
        overrides: Record<string, unknown> = {}
    ) {
        applyMeta(_nodeId)
        const source = String(nodes.get(_nodeId)?.config?.source ?? 'product')
        const pageNo = Number(overrides.pageNo) || current.pageNo || 1
        const pageSize = Number(overrides.pageSize) || current.pageSize || 10
        const kind = sourceOfKind(source)
        // 左侧树选中的是产品：设备列表按 productId 收窄，不再走分类参数。
        // 这条只属于 `iot-*` 专用的左树右表语义，通用资源不做隐式收窄
        // （通用资源的联动一律走配置的 `binds`，不猜字段名）。
        const selectedProductId = isIotPageSource(kind) ? String(categoryBySource.get(source) ?? '') : ''
        // 列定义：节点手写优先，没写就用来源登记声明（`runtime-crud/<code>/metadata`）。
        // 排序与行归一化必须看到**同一份**列，否则点一个登记里存在、手抄里没有的列会排不动。
        //
        // 这一份必须取在拼 `params` **之前**：`base` 与 `columns` 是同一份合并结果的两半，
        // 读节点原始配置只能拿到手写的那一半 —— 登记声明的 `deleted: 0` 会整条漏掉。
        const nodeConfig = await configOf(_nodeId)
        /**
         * 静态过滤（登记的 `option.base`，典型是 `{"deleted": 0}`）排在**用户条件之前**，
         * 让用户填的值能覆盖它 —— 与 Avue 那条路径的顺序一致（`{...search, ...base, ...scope}`）。
         *
         * 不接这一位时画布页与 Avue 页看到的是不同的行：同一份登记，Avue 只见未删除、
         * 画布连已删的一起列。而两边都显示「成功」，没有报错可查。
         */
        const declaredBase = baseDefaultsOf(source, nodeConfig)
        // 绑定参数最后合并：它来自控件间联动，比来源级条件更具体。
        const params: Record<string, unknown> = {
            pageNo,
            pageSize,
            ...declaredBase,
            ...resourcePageSearch(queryBySource.get(source), nodeConfig.sourceDescriptor),
            ...overrides,
            ...(kind === 'device' && selectedProductId ? { productId: selectedProductId } : {}),
            ...boundOf(_nodeId).params
        }
        const columns = resolveColumns(source, nodeConfig)
        // 排序跟查询条件同一层：翻页时不能丢（否则点第 2 页又回到默认顺序），
        // 也不能被 overrides 里的空值抹掉（`resolveSortQuery` 取消排序时给的是空对象）。
        const sort = resolveSortQuery(String(current.sortProp ?? ''), current.sortOrder, columns)
        if (sort.orderBy) {
            params.orderBy = sort.orderBy
            params.orderDirection = sort.orderDirection
        } else {
            // 取消排序：清掉这两个参数，后端默认顺序接管。
            delete params.orderBy
            delete params.orderDirection
        }
        delete params.source
        // 产品分类在后端是单选 `EQ`（product.category_id），选父分类不会自动含子分类；
        // 设备分类同理。要「选父含子」必须前端展开子分类多次查询或改后端，这一版不做。
        const payload = await service.page(kind, params)
        // 列由节点配置决定，行归一化跟着同一份列定义走，配置出来的列才能取到值。
        const normalized = normalizePagePayload(source, payload, columns)
        current.rows = normalized.rows
        current.total = normalized.total
        current.pageNo = pageNo
        current.pageSize = pageSize
    }

    /** 把来源级查询条件同步到该来源的每个控件节点，保证各控件显示一致。 */
    function applyQueryToSource(source: string, query: Record<string, unknown>) {
        for (const node of nodes.values()) {
            if (String(node.config?.source ?? 'product') !== source) continue
            state(node.id).query = { ...query }
        }
    }

    /** 把来源级表单状态同步到该来源的每个控件节点，表单控件与列表看到同一份状态。 */
    function applyFormToSource(source: string, form: PageFormState) {
        for (const node of nodes.values()) {
            if (String(node.config?.source ?? 'product') !== source) continue
            state(node.id).form = { ...form, values: { ...form.values } }
        }
    }

    /**
     * 同来源的所有表格节点一起取数，保证分类/查询变化时列表同步。
     * 条件变化必须回到第 1 页：否则在第 3 页选产品会看到空列表，
     * 用户会误判成「这个产品没有设备」，而实际只是页码越界。
     */
    async function refreshTablesOfSource(source: string, resetPage = false) {
        const tables = [...nodes.values()].filter(
            (node) => node.symbol === PAGE_WIDGET_SYMBOLS.assetTable && String(node.config?.source ?? 'product') === source
        )
        for (const node of tables) {
            if (resetPage) state(node.id).pageNo = 1
            await load(node.id)
        }
    }

    /** 首次出现时取一次数；repeat 为 false 时重复调用直接返回。 */
    async function ensure(nodeId: string) {
        if (!nodes.has(nodeId) || loaded.has(nodeId)) return
        loaded.add(nodeId)
        await load(nodeId)
    }

    async function load(nodeId: string) {
        const current = state(nodeId)
        const node = nodes.get(nodeId)
        if (!node) {
            return
        }
        try {
            current.status = 'loading'
            current.error = ''
            applyMeta(nodeId)
            if (node.symbol === PAGE_WIDGET_SYMBOLS.categoryTree) {
                await fetchTree(nodeId, current)
            } else if (node.symbol === PAGE_WIDGET_SYMBOLS.filterBar) {
                await fetchCategories(nodeId, current)
            } else if (node.symbol === PAGE_WIDGET_SYMBOLS.assetTable) {
                await fetchList(nodeId, current)
            }
            current.status = 'ready'
        } catch (cause) {
            current.status = 'error'
            current.error = message(cause)
        }
    }

    async function page(nodeId: string, pageNo: number, pageSize: number) {
        const current = state(nodeId)
        try {
            current.status = 'loading'
            current.error = ''
            await fetchList(nodeId, current, { pageNo, pageSize })
            current.status = 'ready'
        } catch (cause) {
            current.status = 'error'
            current.error = message(cause)
        }
        return byNode
    }

    async function refreshSource(source: string) {
        const trees = [...nodes.values()].filter(
            (node) =>
                node.symbol === PAGE_WIDGET_SYMBOLS.categoryTree &&
                String(node.config?.source ?? 'product') === source
        )
        for (const node of trees) {
            await load(node.id)
        }
    }

    /** 画面加载或进入运行态时登记节点，供共享状态与联动使用。 */
    /**
     * 登记本画面的页面控件。
     * `layoutChildren` 是布局图元内部子控件（树/查询/表格/表单）：它们不在节点表里，
     * 但走同一套状态与取数逻辑——布局只负责分栏，不另立一套实现。
     */
    function register(list: PageWidgetNode[], layoutChildren: PageWidgetNode[] = []) {
        nodes.clear()
        boundByNode.clear()
        loaded.clear()
        // 节点状态挂在响应式对象上：重新登记时先清空，避免上一张画面的旧状态混进来。
        for (const key of Object.keys(byNode)) {
            delete byNode[key]
        }
        for (const node of list) {
            if (node.symbol === PAGE_WIDGET_SYMBOLS.screenTabs || !PAGE_WIDGET_CODES.includes(node.symbol)) continue
            // 布局图元本身由 layoutDataProvider 维护区域，避免两套状态互相覆盖。
            if (PAGE_LAYOUT_CODES.includes(node.symbol)) continue
            nodes.set(node.id, node)
            state(node.id)
        }
        for (const child of layoutChildren) {
            nodes.set(child.id, child)
            state(child.id)
        }
    }

    /**
     * 处理控件请求：查询/重置/翻页取列表，刷新取树，选中分类联动同来源表格。
     * 变更类动作交给宿主，控件层不自动取数。
     */
    async function handle(payload: NodeDataRequest) {
        const nodeId = payload.nodeId
        // 控件可以不带 source（例如未配置来源的按钮）：回落到节点自身配置。
        // 请求里显式带来源就优先用它；空串/缺省才回落到节点配置。
        const payloadSource =
            typeof payload.params?.source === 'string' ? payload.params.source.trim() : ''
        const source = payloadSource || sourceOf(nodeId) || 'product'
        const current = state(nodeId)
        if (payload.kind === 'select') {
            const row = payload.params?.row as Record<string, unknown> | undefined
            if (row) {
                // 行选中：先记选中态，再按绑定表把行值推给目标控件。
                current.selectedKey = String(payload.params?.rowKey ?? row.id ?? '')
                applyMeta(nodeId)
                await applyBindings(nodeId, 'row', { row })
                return byNode
            }
            // 布局里的树与表同属一份来源：用「来源 + 区域」认出来，选中产品后只刷新同来源的表格。
            const rawCategory = payload.params?.categoryId
            const categoryId =
                typeof rawCategory === 'string' || typeof rawCategory === 'number'
                    ? String(rawCategory).trim()
                    : ''
            // 选中项落到「列表」的来源上：布局树用 linkedTo 指明要刷新哪张表；
            // 没配联动（平铺树）时沿用同来源，行为与之前一致。
            const linkedNode = linkedNodeOf(payload.params?.linkedTo)
            const targetSource = linkedNode
                ? String(linkedNode.config?.source ?? source)
                : source
            if (categoryId) categoryBySource.set(targetSource, categoryId)
            else categoryBySource.delete(targetSource)
            current.selectedKey = categoryId
            current.selectedId = categoryId
            await refreshTablesOfSource(targetSource, true)
            await applyBindings(nodeId, 'categoryId', { value: categoryId ?? '' })
            return byNode
        }
        if (payload.kind === 'category') {
            // 分类维护面板关闭后重新取一次下拉：新增/改名/删除都要立刻反映到筛选栏。
            await load(nodeId)
            return byNode
        }
        if (payload.kind === 'query') {
            const query = payload.params?.query as Record<string, unknown> | undefined
            if (query) {
                // 查询栏提交：条件写进来源并刷新同来源表格，避免只更新没有列表的查询栏节点。
                queryBySource.set(source, { ...query })
                applyQueryToSource(source, query)
                await refreshTablesOfSource(source, true)
                await applyBindings(nodeId, 'query', { value: query })
                return byNode
            }
            /**
             * 排序请求与翻页请求共用 `query` 种类，靠 `orderBy` / `orderDirection` 区分。
             *
             * 排序是**表格节点的**状态，不是来源级查询条件：同一来源的两张表各排各的，
             * 写进 `queryBySource` 会让两张表互相抢排序。这里只记在当前节点上，
             * 由 `fetchList` 在每次取数时带上（翻页也不会丢）。
             */
            const hasSort = typeof payload.params?.orderBy === 'string'
            if (hasSort) {
                const orderBy = String(payload.params?.orderBy ?? '').trim()
                const direction = String(payload.params?.orderDirection ?? '').trim()
                current.sortProp = orderBy
                current.sortOrder = direction === 'desc' ? 'descending' : direction === 'asc' ? 'ascending' : ''
                current.pageNo = 1
                await fetchList(nodeId, current, { pageNo: 1, pageSize: current.pageSize || 10 })
                return byNode
            }
            // 只带页码的查询来自分页控件，复用同一取数路径。
            const pageNo = Number(payload.params?.pageNo) || current.pageNo
            const pageSize = Number(payload.params?.pageSize) || current.pageSize
            await page(nodeId, pageNo, pageSize)
            return byNode
        }
        if (payload.kind === 'reset') {
            queryBySource.delete(source)
            applyQueryToSource(source, {})
            categoryBySource.delete(source)
            // 排序也是「条件」的一部分：重置后回到后端默认顺序，
            // 不能留下一张按上一轮条件排好的表。
            for (const node of nodes.values()) {
                if (String(node.config?.source ?? 'product') !== source) continue
                const nodeState = state(node.id)
                nodeState.sortProp = ''
                nodeState.sortOrder = ''
            }
            // 重置同时清空树高亮：选中态是条件的一部分，不能留下与列表不一致的高亮。
            // 树节点自身的来源是 product，它通过 linkSource 指向被过滤的表格，必须按目标来源判断。
            for (const node of nodes.values()) {
                if (node.symbol !== PAGE_WIDGET_SYMBOLS.categoryTree) {
                    continue
                }
                const target = linkedNodeOf(node.config?.linkSource)
                const targetSource = String(target?.config?.source ?? node.config?.source ?? 'product')
                if (targetSource === source) {
                    state(node.id).selectedId = ''
                }
            }
            // 重置是「清空全部条件」，绑定写入的参数同样属于条件，一起清掉。
            for (const node of nodes.values()) {
                if (String(node.config?.source ?? 'product') === source) {
                    boundByNode.delete(node.id)
                }
            }
            await refreshTablesOfSource(source, true)
            return byNode
        }
        if (payload.kind === 'refresh') {
            // 刷新不是「只刷新被点的那个控件」：左树右表是一对，
            // 只刷表格会出现「产品新增了但树里没有」的错觉，反之表格也看不到新归属。
            // 因此按 linkSource 把关联的树一起刷新，其余场景仍只刷当前节点。
            await load(nodeId)
            for (const node of nodes.values()) {
                if (node.symbol !== PAGE_WIDGET_SYMBOLS.categoryTree) continue
                if (String(node.config?.linkSource ?? '') !== nodeId) continue
                await load(node.id)
            }
            // 反过来：点树上的刷新时，也带着它指向的表格一起取数。
            const target = linkedNodeOf(nodes.get(nodeId)?.config?.linkSource)
            if (target && target.symbol === PAGE_WIDGET_SYMBOLS.assetTable) {
                await load(target.id)
            }
            return byNode
        }
        return byNode
    }

    /**
     * 新增/编辑提交：设备必须带上所属产品。
     * 租户由请求头统一携带，不在表单里重复；产品是上下文而不是用户输入。
     */
    async function saveAsset(
        source: string,
        mode: 'create' | 'edit',
        id: string | number | null,
        values: Record<string, unknown>,
        config: Record<string, unknown>
    ) {
        const kind = sourceOfKind(source)
        if (kind === 'device') {
            // 左侧产品树选中的就是所属产品：新增时必填，编辑时不覆盖已有归属。
            const productId = String(categoryBySource.get('device') ?? '')
            if (mode === 'create' && !productId) {
                throw new Error('请先在左侧选择所属产品')
            }
            const context: Record<string, unknown> = {}
            if (mode === 'create') {
                context.productId = productId
            } else {
                // 编辑只回填未变更的归属：已选产品时以当前选择为准，避免保存后跳出左侧筛选。
                if (productId) context.productId = productId
            }
            if (mode === 'edit' && id !== null) {
                await service.update('device', { ...values, ...context, id }, config)
            } else {
                await service.create('device', { ...values, ...context }, config)
            }
            return
        }
        /**
         * 新增时把静态过滤并进提交体（更新时不带 —— 与 Avue 的 `createBody()` 同一条判据：
         * 过滤列本来也不可改，带上它只会把「当前页的范围」写进别的行）。
         *
         * 不合并的后果不是报错：库若没有默认值就 409，有默认值但值不是登记声明的那个时，
         * 新行建出来立刻被自己的过滤条件藏起来 —— 用户点保存，列表里什么都不多。
         */
        if (mode === 'edit' && id !== null) {
            await service.update(kind, { ...values, id }, config)
        } else {
            await service.create(kind, { ...baseDefaultsOf(source, config), ...values }, config)
        }
    }

    /**
     * 登记声明的静态过滤（`option.base`），只取标量。
     *
     * 与 `page-widgets.mjs` 的 `normalizeSourceBase()` 同一判据，但这里拿的是**合并后**的
     * 节点配置（`configOf()` 已经把登记提升进 `base`），所以两处不会各算一份。
     */
    function baseDefaultsOf(_source: string, config: Record<string, unknown>): Record<string, unknown> {
        const result: Record<string, unknown> = {}
        for (const [key, value] of Object.entries((config.base as Record<string, unknown>) ?? {})) {
            if (value !== undefined && value !== null && typeof value !== 'object') {
                result[key] = value
            }
        }
        return result
    }

    async function removeAsset(source: string, id: string | number | null, config: Record<string, unknown>) {
        if (id === null || id === '') {
            throw new Error('删除缺少资产标识')
        }
        await service.remove(sourceOfKind(source), id, config)
    }

    /**
     * 变更类动作：新增/编辑打开表单，提交调用真实新增或更新接口，删除直接按标识删除。
     * 提交与删除成功后刷新同来源列表；失败把错误留在表单上，不静默忽略。
     */
    async function runAction(payload: NodeDataRequest) {
        const nodeId = payload.nodeId
        // 请求里显式带来源就优先用它；空串/缺省才回落到节点配置。
        const payloadSource =
            typeof payload.params?.source === 'string' ? payload.params.source.trim() : ''
        const source = payloadSource || sourceOf(nodeId) || 'product'
        const action = String(payload.params?.action ?? '')
        const detail = (payload.params?.payload as Record<string, unknown>) ?? {}
        const current = state(nodeId)
        /**
         * 动作路径同样要拿到登记声明。
         *
         * 表单的「字段表 / 必填 / 只读 / 默认值」全部由来源描述派生：不合并登记声明，
         * 一个通用资源（登记里才有列）的表单在 `normalizeFormValues` 里会**一列都不剩** ——
         * 用户填完点保存，请求体是空的，看起来像「保存没反应」。
         */
        const actionConfig = await configOf(nodeId, source)
        /**
         * 内联开关：`{ row, field, value }` → 一次 `update`。
         *
         * 放在资产动作之前：它不属于 `create/edit/delete/submit/cancel` 这一族，
         * 但同样「改数据 + 刷新列表」，所以由宿主直接执行而不是甩给 `onAction`，
         * 否则每个用到开关的页面都要各写一遍同样的更新。
         */
        if (action === PAGE_SWITCH_ACTION) {
            const row = (detail.row as Record<string, unknown>) ?? {}
            const field = String(detail.field ?? '').trim()
            const id = row.id as string | number | undefined
            if (!field || id === undefined || id === null || id === '') {
                current.error = '开关缺少字段名或行标识'
                return byNode
            }
            try {
                current.status = 'loading'
                current.error = ''
                // 只提交「主键 + 这一列」：整行回写会把界面上的旧值一起写回去。
                // 开关走 `update` 那一位：`writePath.update` 声明了就走业务端点，
                // 没声明才落到 `runtime-crud`。
                await service.update(sourceOfKind(source), { id, [field]: detail.value }, actionConfig)
                await refreshTablesOfSource(source)
                current.status = 'ready'
            } catch (cause) {
                current.status = 'error'
                current.error = message(cause)
            }
            return byNode
        }
        if (!PAGE_ASSET_ACTIONS.includes(action)) {
            await actionHandler(payload)
            return byNode
        }
        if (action === 'create') {
            applyFormToSource(source, {
                visible: true,
                mode: 'create',
                id: null,
                values: formDefaults(source, actionConfig),
                errors: [],
                saving: false,
                error: ''
            })
            return byNode
        }
        if (action === 'edit') {
            const row = (detail.row as Record<string, unknown>) ?? {}
            applyFormToSource(source, {
                visible: true,
                mode: 'edit',
                id: (row.id as string | number) ?? null,
                values: formValuesFromRow(source, row, actionConfig),
                errors: [],
                saving: false,
                error: ''
            })
            return byNode
        }
        if (action === 'cancel') {
            applyFormToSource(source, emptyForm())
            return byNode
        }
        const form = current.form
        if (action === 'submit') {
            if (!form.visible || form.saving) {
                return byNode
            }
            const mode = form.mode
            const id = form.id
            const values = normalizeFormValues(
                source,
                (detail.values as Record<string, unknown>) ?? form.values,
                actionConfig,
                mode
            ) as Record<string, unknown>
            const errors = validateFormValues(source, values, actionConfig, mode) as string[]
            if (mode === 'edit' && (id === null || id === '')) {
                errors.push('修改缺少资产标识')
            }
            if (errors.length) {
                applyFormToSource(source, { ...form, errors, values, error: '' })
                return byNode
            }
            try {
                applyFormToSource(source, {
                    ...form,
                    values: { ...(values as Record<string, unknown>) },
                    errors: [],
                    saving: true,
                    error: ''
                })
                const body = assetFormWriteBody(source, values, actionConfig, mode)
                await saveAsset(source, mode, id, body, actionConfig)
                applyFormToSource(source, emptyForm())
                // 新增/编辑后回到第 1 页：数据总量可能已变化，停在旧页码同样会误导。
                await refreshTablesOfSource(source, true)
            } catch (cause) {
                applyFormToSource(source, {
                    ...state(nodeId).form,
                    values: { ...(values as Record<string, unknown>) },
                    saving: false,
                    errors: [],
                    error: message(cause)
                })
            }
            return byNode
        }
        if (action === 'delete') {
            const row = (detail.row as Record<string, unknown>) ?? {}
            try {
                current.error = ''
                await removeAsset(source, (row.id as string | number) ?? null, actionConfig)
                await refreshTablesOfSource(source, true)
            } catch (cause) {
                current.status = 'error'
                current.error = message(cause)
            }
            return byNode
        }
        return byNode
    }

    /** 宿主自定义动作处理器：不在资产动作目录里的请求交给它。 */
    let actionHandler: (payload: NodeDataRequest) => void | Promise<void> = () => { }
    function onAction(handler: (payload: NodeDataRequest) => void | Promise<void>) {
        actionHandler = handler
    }

    return {
        state: byNode,
        register,
        ensure,
        getState: state,
        handle,
        page,
        refreshSource,
        onAction,
        runAction
    }
}

export type PageDataStore = ReturnType<typeof createPageDataStore>

/**
 * 画面进入运行态时登记节点并首次取数。
 *
 * 分类树与筛选栏的分类下拉是「来源级」数据，必须先取：控件一挂载就要能选分类，
 * 而平铺（不在布局里）的筛选栏没有别的地方会调 `ensure`——漏了这一步下拉永远是空的。
 * 表格不在这里 ensure：下面按来源发一次 `select` 就会把同来源的表格一起取回，
 * 两边都取会让首屏对 `/page` 打两次接口。
 */
export async function seedPageWidgets(
    store: PageDataStore,
    list: PageWidgetNode[],
    layoutChildren: PageWidgetNode[] = []
) {
    store.register(list, layoutChildren)
    const targets = [...list, ...layoutChildren].filter(
        (node) => node.symbol !== PAGE_WIDGET_SYMBOLS.screenTabs && PAGE_WIDGET_CODES.includes(node.symbol) && !PAGE_LAYOUT_CODES.includes(node.symbol)
    )
    if (!targets.length) {
        return
    }
    const initialTargets = targets.filter(
        (node) =>
            node.symbol === PAGE_WIDGET_SYMBOLS.categoryTree || node.symbol === PAGE_WIDGET_SYMBOLS.filterBar ||
            (node.symbol === PAGE_WIDGET_SYMBOLS.queryBar && !targets.some(
                (table) => table.symbol === PAGE_WIDGET_SYMBOLS.assetTable && table.config?.source === node.config?.source
            ))
    )
    await Promise.all(initialTargets.map((node) => store.ensure(node.id)))
    const sources = [...new Set(targets.map((node) => String(node.config?.source ?? 'product')))]
    for (const source of sources) {
        const anchor = targets.find((node) => String(node.config?.source ?? 'product') === source) ?? targets[0]
        await store.handle({
            nodeId: anchor.id,
            kind: 'select',
            params: { source, categoryId: '' }
        })
    }
}

/** 把 store 状态转成画布 pageData 契约（按节点 ID）。 */
export function toCanvasPageData(store: PageDataStore): Record<string, Record<string, unknown>> {
    const result: Record<string, Record<string, unknown>> = {}
    // 依赖必须显式建立：这是普通函数，读 store.state 不会自动被 computed 追踪。
    void Object.keys(store.state).length
    for (const [nodeId, current] of Object.entries(store.state)) {
        void current.rows.length
        void current.total
        void current.status
        const snapshot = {
            tree: current.tree,
            categories: current.categories,
            rows: current.rows,
            total: current.total,
            pageNo: current.pageNo,
            pageSize: current.pageSize,
            query: current.query,
            meta: current.meta,
            // 来源登记声明（列/表单）一起下发：三个控件各自按同一份合进配置，
            // 只在宿主这边算一次「谁覆盖谁」会漏掉控件的 metaRules 优先级。
            sourceDescriptor: current.sourceDescriptor,
            sortProp: current.sortProp,
            sortOrder: current.sortOrder,
            selectedKey: current.selectedKey,
            selectedId: current.selectedId,
            form: current.form,
            status: current.status,
            error: current.error
        }
        result[nodeId] = snapshot
    }
    return result
}
