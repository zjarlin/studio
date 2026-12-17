<script setup lang="ts">
import { useService } from "@zjarlin/cordis-ext/frontend/vue";
import CardMatrix from "@zjarlin/ui-compose/card-matrix";
import SectionList from "@zjarlin/ui-compose/section-list";
import { computed, ref, watch } from "vue";
import { useRoute, useRouter, type LocationQueryRaw } from "vue-router";
import {
    isKernelPluginCategory,
    PLUGIN_CATEGORY_LABELS,
    PluginMarket,
    pluginRuntimeStateLabel,
    type PluginCategory,
    type PluginRuntimeState,
} from "../index.ts";
import PluginDependencyGraph from "./PluginDependencyGraph.vue";
import { isLockedPlugin, pluginActionOf } from "./pluginActions.ts";

// `embedded`：同一份面板既做侧栏页面，也做顶栏抽屉的内容。抽屉里不能写路由 query ——
// 那会把「搜索词 / 分类」写进用户当前正在看的页面地址，刷新后还留着。所以嵌入形态
// 只在本组件内保存筛选状态；`syncQuery={false}` 时连 `useRouter` 的写回也一并停掉。
const props = withDefaults(
    defineProps<{ embedded?: boolean; syncQuery?: boolean }>(),
    { embedded: false, syncQuery: true },
);

const market = useService(PluginMarket);

const route = useRoute();
const router = useRouter();
// 只有「页面形态 + 允许同步」时才把 URL 当真相源；其余形态以本地 ref 为准。
const urlState = computed(() => props.syncQuery && !props.embedded);
const keyword = ref(
    urlState.value && typeof route.query.q === "string" ? route.query.q : "",
);
const showInstalled = ref(urlState.value && route.query.installed === "1");
/**
 * 内核装配条目默认**隐藏**（`showBuiltIn` 命名沿用历史，语义是「显示内核条目」）。
 *
 * `platform` / `layout` / `developer` 三类是宿主自己的开机接线：Cordis、Vue、路由、
 * 顶栏扩展点、排查工具。用户既不能卸载也不能授权，它们只会把「物联网产品与设备」
 * 这类真正要用户决定的功能挤到几十屏之后。
 *
 * 判定只按分类，不按 `builtIn`：`builtIn` 只说明「构建期就装好了」，不说明
 * 「它不是功能」。业务类的内置条目在界面上就是「这个应用有什么」，
 * 藏起来会让用户以为功能没装（真实案例：市场里找不到「物联网产品与设备」）。
 *
 * 开关**默认关**，且不写进持久化偏好：这是一次「翻看一下」的临时动作。
 */
const showBuiltIn = ref(urlState.value && route.query.builtin === "1");
const categoryFilter = ref<PluginCategory | "all">(
    urlState.value &&
        typeof route.query.category === "string" &&
        route.query.category in PLUGIN_CATEGORY_LABELS
        ? (route.query.category as PluginCategory)
        : "all",
);
const busy = ref<string | null>(null);
const viewMode = ref<"cards" | "graph">(
    urlState.value && route.query.view === "graph" ? "graph" : "cards",
);

/** URL 写回：页面形态保留可分享的筛选状态，抽屉形态直接跳过。 */
function writeQuery(patch: (query: LocationQueryRaw) => void): void {
    if (!urlState.value) return;
    const query: LocationQueryRaw = { ...route.query };
    patch(query);
    void router.replace({ query });
}

watch(
    [keyword, showInstalled, showBuiltIn, viewMode],
    ([nextKeyword, nextShowInstalled, nextShowBuiltIn, nextViewMode]) => {
        writeQuery((query) => {
            if (nextKeyword.trim()) query.q = nextKeyword.trim();
            else delete query.q;
            if (nextShowInstalled) query.installed = "1";
            else delete query.installed;
            if (nextShowBuiltIn) query.builtin = "1";
            else delete query.builtin;
            if (nextViewMode === "graph") query.view = "graph";
            else delete query.view;
        });
    },
    { flush: "post" },
);

watch(
    categoryFilter,
    (nextCategory) => {
        writeQuery((query) => {
            if (nextCategory === "all") delete query.category;
            else query.category = nextCategory;
        });
    },
    { flush: "post" },
);

watch(
    () => route.query,
    (query) => {
        // 抽屉形态不读 URL：用户的地址栏属于当前页面，不该决定抽屉里的筛选。
        if (!urlState.value) return;
        const nextKeyword = typeof query.q === "string" ? query.q : "";
        const nextShowInstalled = query.installed === "1";
        const nextShowBuiltIn = query.builtin === "1";
        const nextCategory =
            typeof query.category === "string" &&
                query.category in PLUGIN_CATEGORY_LABELS
                ? (query.category as PluginCategory)
                : "all";
        const nextViewMode = query.view === "graph" ? "graph" : "cards";
        if (nextKeyword !== keyword.value) keyword.value = nextKeyword;
        if (nextShowInstalled !== showInstalled.value)
            showInstalled.value = nextShowInstalled;
        if (nextShowBuiltIn !== showBuiltIn.value)
            showBuiltIn.value = nextShowBuiltIn;
        if (nextCategory !== categoryFilter.value)
            categoryFilter.value = nextCategory;
        if (nextViewMode !== viewMode.value) viewMode.value = nextViewMode;
    },
);

/**
 * 除「内核条目」之外的筛选条件。
 *
 * 单独拆出来是为了让「被内核规则筛掉了多少条」复用同一份判定：
 * 空态文案要区分「打开开关就能看到」和「搜索真的没命中」，
 * 两处各写一遍条件迟早会漂。
 */
const recordsMatchingFilters = computed(() => {
    const normalized = keyword.value.trim().toLocaleLowerCase();
    return market.records.value.filter((record) => {
        if (showInstalled.value && record.state !== "installed") return false;
        if (
            categoryFilter.value !== "all" &&
            (record.manifest.category ?? "platform") !== categoryFilter.value
        )
            return false;
        if (!normalized) return true;
        const haystack = [
            record.manifest.name,
            record.manifest.description,
            record.manifest.publisher,
            ...(record.manifest.tags ?? []),
        ]
            .filter(Boolean)
            .join(" ")
            .toLocaleLowerCase();
        return haystack.includes(normalized);
    });
});

/** 内核装配条目默认隐藏：`showBuiltIn` 关闭时把 `platform`/`layout`/`developer` 摘掉。 */
const records = computed(() =>
    showBuiltIn.value
        ? recordsMatchingFilters.value
        : recordsMatchingFilters.value.filter(
            (record) => !isKernelPluginCategory(record.manifest.category),
        ),
);

/** 全部已登记 ID：图谱据此区分“被筛选隐藏”和“清单里根本没有”。 */
const allRecordIds = computed(
    () => new Set(market.records.value.map((record) => record.manifest.id)),
);

/**
 * 被内核规则筛掉的条目数。
 *
 * 只用来区分两种空态：开关关着且剩下的全是内核项时，给出「打开开关」的出口。
 */
const hiddenBuiltInCount = computed(
    () => recordsMatchingFilters.value.length - records.value.length,
);

const categoryGroups = computed(() => {
    const groups = new Map<PluginCategory, typeof records.value>();
    for (const record of records.value) {
        const category = record.manifest.category ?? "platform";
        const group = groups.get(category) ?? [];
        group.push(record);
        groups.set(category, group);
    }
    return (Object.keys(PLUGIN_CATEGORY_LABELS) as PluginCategory[])
        .map((category) => ({
            category,
            label: PLUGIN_CATEGORY_LABELS[category],
            records: groups.get(category) ?? [],
        }))
        .filter((group) => group.records.length > 0);
});

/** SectionList 接管分类小节：标题、计数和折叠都走共享组件，本面板只提供数据与卡片。 */
const categorySections = computed(() =>
    categoryGroups.value.map((group) => ({
        key: group.category,
        label: group.label,
        count: group.records.length,
        items: group.records,
    })),
);

/** 运行态徽标的色调：边框与文字一起换，避免默认色与状态色互相覆盖。 */
const runtimeStateClasses: Record<PluginRuntimeState, string> = {
    "not-loaded": "border-line text-muted",
    pending: "border-warning text-warning",
    loading: "border-primary text-primary",
    active: "border-success text-success",
    failed: "border-danger text-danger",
    unloading: "border-primary text-primary",
    disposed: "border-line text-placeholder",
};

/**
 * 装卸两个动作各走一个入口，不再共用一个「toggle」按钮。
 *
 * 用户的原话是「插件已安装的要显式卸载按钮(红色)」—— 灰色的「已安装」读起来像状态，
 * 不像按钮，更看不出点下去会发生什么。所以：
 *
 *   * 未安装 → 一个主色「安装」按钮；
 *   * 已安装且可卸 → 一个红色「卸载」按钮（不是灰色禁用态）；
 *   * 内置 / 宿主管理 → 灰掉的「内置」（真不可点，与上面那个红按钮一眼就能分开）。
 *
 * 这层 UI 只决定画哪个按钮；「能不能卸」仍然只有 `isLockedPlugin()` 一处判据，
 * 卡片与知识图谱共用 `pluginActionOf()`。
 */
async function uninstall(recordId: string): Promise<void> {
    const record = market.records.value.find(
        (entry) => entry.manifest.id === recordId,
    );
    if (!record || isLockedPlugin(record)) return;
    busy.value = recordId;
    try {
        await market.uninstall(recordId);
    } finally {
        busy.value = null;
    }
}

async function install(recordId: string): Promise<void> {
    busy.value = recordId;
    try {
        await market.install(recordId);
    } finally {
        busy.value = null;
    }
}

async function purchase(recordId: string): Promise<void> {
    busy.value = recordId;
    try {
        await market.openPurchase(recordId);
    } finally {
        busy.value = null;
    }
}

async function checkLicense(recordId: string): Promise<void> {
    busy.value = recordId;
    try {
        await market.checkEntitlement(recordId);
    } finally {
        busy.value = null;
    }
}

function refresh(): void {
    market.records.value = [...market.records.value];
}
</script>

<template>
    <section class="plugin-market text-strong bg-surface" :class="props.embedded
            ? 'is-embedded min-h-0 px-5 pb-6 pt-5 max-md:px-4 max-md:pb-8 max-md:pt-5'
            : 'min-h-full px-8 pb-12 pt-7 max-md:px-4 max-md:pb-8 max-md:pt-5'
        " :aria-labelledby="props.embedded ? undefined : 'plugin-market-title'"
        :aria-label="props.embedded ? '插件市场' : undefined">
        <!-- 抽屉形态的标题由启动器画在抽屉头上，面板不再重复一遍「扩展 / 插件市场」。 -->
        <header v-if="!props.embedded" class="market-header mb-6 flex items-center justify-between gap-6 max-md:items-start">
            <div>
                <p class="eyebrow m-0 mb-1 text-[12px] uppercase tracking-[0.08em] text-primary">扩展</p>
                <h1 id="plugin-market-title" class="m-0 text-[26px] leading-[1.2]">插件市场</h1>
                <p class="market-summary m-0 mt-2 text-muted">
                    发现、安装并管理由 Cordis Fiber 托管的前端插件。
                </p>
            </div>
            <button class="refresh-button cursor-pointer rounded-md border border-solid border-line bg-transparent px-3 py-2 text-inherit"
                type="button" title="刷新列表" @click="refresh">
                刷新
            </button>
        </header>

        <div class="market-toolbar mb-4 flex items-center gap-3">
            <label class="search-box flex-1">
                <span class="sr-only">搜索插件</span>
                <input v-model="keyword" type="search"
                    class="box-border w-full rounded-md border border-solid border-line bg-field px-3 py-2.5 text-inherit outline-none focus:border-primary"
                    placeholder="搜索插件、功能或发布者" />
            </label>
            <button class="filter-button cursor-pointer rounded-md border border-solid bg-transparent px-3 py-2"
                :class="showInstalled ? 'active border-primary text-primary' : 'border-line text-inherit'" type="button"
                @click="showInstalled = !showInstalled">
                {{ showInstalled ? "全部插件" : "已安装" }}
            </button>
            <!-- 内核装配条目默认隐藏：平台/布局/开发工具是宿主开机接线，既不能装卸也不能
           授权，摆在这里只会把真正可安装的功能挤到后面。业务功能（含内置的业务包）
           默认就在列表里，不需要先打开这个开关。 -->
            <button class="filter-button built-in-toggle cursor-pointer rounded-md border bg-transparent px-3 py-2"
                :class="showBuiltIn ? 'active border-solid border-primary text-primary' : 'border-dashed border-line text-placeholder'"
                type="button" :aria-pressed="showBuiltIn" :title="showBuiltIn
                        ? '隐藏宿主内核条目（平台 / 布局 / 开发工具）'
                        : '显示宿主内核条目（平台 / 布局 / 开发工具，不可装卸）'
                    " @click="showBuiltIn = !showBuiltIn">
                {{ showBuiltIn ? "隐藏内核条目" : "显示内核条目" }}
            </button>
            <!-- 抽屉形态没有页面标题栏，刷新按钮跟着筛选条走；页面形态仍留在标题行右侧。 -->
            <button v-if="props.embedded"
                class="refresh-button cursor-pointer rounded-md border border-solid border-line bg-transparent px-3 py-2 text-inherit"
                type="button" title="刷新列表" @click="refresh">
                刷新
            </button>
        </div>

        <nav class="category-tabs mb-6 flex flex-wrap gap-2" aria-label="插件分类">
            <button class="category-tab cursor-pointer rounded-md border border-solid bg-transparent px-[11px] py-[7px]"
                :class="categoryFilter === 'all' ? 'active border-primary text-primary' : 'border-line text-muted'"
                type="button" @click="categoryFilter = 'all'">
                全部
            </button>
            <button v-for="(label, category) in PLUGIN_CATEGORY_LABELS" :key="category"
                class="category-tab cursor-pointer rounded-md border border-solid bg-transparent px-[11px] py-[7px]"
                :class="categoryFilter === category ? 'active border-primary text-primary' : 'border-line text-muted'"
                type="button" @click="categoryFilter = category">
                {{ label }}
            </button>
        </nav>

        <!-- 视图开关放在内容上方：卡片与知识图谱共用同一份筛选结果与装卸动作。 -->
        <div class="market-view-bar mb-4 flex flex-wrap items-center justify-between gap-3">
            <div class="view-switch inline-flex rounded-md border border-solid border-line bg-fill p-0.5"
                role="group" aria-label="插件市场视图">
                <button class="view-switch-button cursor-pointer rounded border-0 bg-transparent px-3 py-1.5 font-inherit"
                    data-view="cards"
                    :class="viewMode === 'cards' ? 'bg-surface text-primary shadow-sm' : 'text-muted'"
                    type="button" :aria-pressed="viewMode === 'cards'" @click="viewMode = 'cards'">
                    卡片
                </button>
                <button class="view-switch-button cursor-pointer rounded border-0 bg-transparent px-3 py-1.5 font-inherit"
                    data-view="graph"
                    :class="viewMode === 'graph' ? 'bg-surface text-primary shadow-sm' : 'text-muted'"
                    type="button" :aria-pressed="viewMode === 'graph'" @click="viewMode = 'graph'">
                    知识图谱
                </button>
            </div>
            <span v-if="viewMode === 'graph'" class="text-[12px] text-muted">
                从当前筛选结果生成依赖关系
            </span>
        </div>

        <!-- 分类小节的标题、计数与折叠由 SectionList 统一渲染，卡片仍由 CardMatrix 铺阵列。 -->
        <PluginDependencyGraph v-if="viewMode === 'graph' && records.length" :records="records" :busy="busy"
            :known-ids="allRecordIds" @install="install" @uninstall="uninstall" @purchase="purchase"
            @check-license="checkLicense" />
        <SectionList v-else-if="records.length" :sections="categorySections">
            <template #section="{ items }">
                <CardMatrix :items="items" :key-of="(item) => item.manifest.id" min-column-width="480px">
                    <template #default="{ item: record }">
                        <!-- 卡片是「图标 + 文字列 + 操作」三栏，默认 260px 一列时文字列只剩 100px 出头，
                 中文标题与徽标互相挤成「功能包插 / 件」。480px 是这套三栏结构能读的最小宽度：
                 1440 视口落 3 列、抽屉 880px 落 1～2 列。 -->
                        <article
                            class="plugin-card grid grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-4 rounded-lg border border-solid border-line bg-fill p-4 max-md:grid-cols-[44px_minmax(0,1fr)]">
                            <div class="plugin-icon grid size-[52px] place-items-center rounded-[10px] bg-fill-strong text-[26px] text-primary max-md:size-[44px]"
                                aria-hidden="true">
                                {{ record.manifest.icon ?? "◇" }}
                            </div>
                            <div class="plugin-content min-w-0">
                                <div class="plugin-title-row flex flex-wrap items-center gap-x-[10px] gap-y-[6px]">
                                    <h2 class="m-0 text-[16px]">{{ record.manifest.name }}</h2>
                                    <!-- 「内置」= 开机接线，不可装卸；「默认启用」= 构建期就带上但能关掉。
                         两个徽标说的是不同的东西，不要合并成一个「内置」——
                         用户看到「内置」会以为点不动，而它其实正是可以关掉的那个。 -->
                                    <span v-if="record.manifest.builtIn"
                                        class="built-in flex-none whitespace-nowrap rounded bg-primary/18 px-1.5 py-0.5 text-[11px] text-primary">内置</span>
                                    <span v-else-if="record.manifest.defaultEnabled"
                                        class="default-enabled flex-none whitespace-nowrap rounded border border-dashed border-line px-1.5 py-0.5 text-[11px] text-muted">默认启用</span>
                                    <span v-else-if="record.manifest.pricing?.type === 'paid'"
                                        class="paid flex-none whitespace-nowrap rounded bg-warning/18 px-1.5 py-0.5 text-[11px] text-warning">付费</span>
                                    <span
                                        class="runtime-status flex-none whitespace-nowrap rounded border border-solid px-1.5 py-0.5 text-[11px]"
                                        :class="runtimeStateClasses[record.runtimeState]">
                                        {{ pluginRuntimeStateLabel(record.runtimeState) }}
                                    </span>
                                </div>
                                <p class="plugin-description m-0 mt-1.5 leading-[1.5] text-muted">
                                    {{ record.manifest.description }}
                                </p>
                                <div class="plugin-meta mt-2 flex flex-wrap items-center gap-3 text-[12px] text-placeholder">
                                    <span>{{ record.manifest.publisher ?? "平台插件" }}</span>
                                    <span v-if="record.manifest.version">{{
                                        record.manifest.version
                                        }}</span>
                                    <span v-if="record.manifest.downloads">下载 {{ record.manifest.downloads }}</span>
                                    <span v-if="record.manifest.rating !== undefined">评分 {{ record.manifest.rating }}</span>
                                    <span v-if="
                                        record.manifest.pricing?.type === 'paid' &&
                                        record.manifest.pricing.plan
                                    ">
                                        {{ record.manifest.pricing.plan }}
                                    </span>
                                </div>
                                <p v-if="record.state === 'locked'" class="plugin-license m-0 mt-1.5 text-[12px] text-warning">
                                    {{
                                        record.licenseStatus === "expired"
                                            ? "授权已过期"
                                            : "需要购买或升级授权"
                                    }}
                                </p>
                                <p v-if="record.state === 'checking'" class="plugin-license m-0 mt-1.5 text-[12px] text-warning">
                                    正在检查授权
                                </p>
                                <p v-if="record.error" class="plugin-error m-0 mt-1.5 text-[12px] text-danger">{{ record.error }}</p>
                            </div>
                            <div
                                class="plugin-actions flex flex-wrap items-center justify-end gap-2 max-md:col-start-2 max-md:justify-start">
                                <button v-if="
                                    record.state === 'locked' &&
                                    record.manifest.pricing?.type === 'paid'
                                "
                                    class="install-button min-w-[76px] cursor-pointer rounded-md border border-solid border-line bg-primary px-3 py-2 font-inherit text-white"
                                    :class="{ 'cursor-wait opacity-[0.65]': busy === record.manifest.id }"
                                    type="button" :disabled="busy === record.manifest.id"
                                    @click="purchase(record.manifest.id)">
                                    购买/升级
                                </button>
                                <button v-if="
                                    record.state === 'locked' &&
                                    record.manifest.pricing?.type === 'paid'
                                "
                                    class="refresh-license-button cursor-pointer rounded-md border border-solid border-line bg-transparent px-2.5 py-2 text-muted"
                                    :class="{ 'cursor-wait opacity-[0.65]': busy === record.manifest.id }"
                                    type="button" title="重新检查授权" :disabled="busy === record.manifest.id"
                                    @click="checkLicense(record.manifest.id)">
                                    重新检查
                                </button>
                                <!-- 四个动作各是一个独立按钮，不做「一个按钮换文案」的那种省略：
                                     用户看的是「点下去会发生什么」，而「已安装」三个字既不说明
                                     能点，也不说明会卸载。红色也只留给**真的会移除功能**的那一个。 -->
                                <button v-else-if="pluginActionOf(record, busy) === 'locked'"
                                    class="install-button locked min-w-[76px] cursor-not-allowed rounded-md border border-dashed border-line bg-transparent px-3 py-2 font-inherit text-placeholder"
                                    type="button" disabled>
                                    {{ record.state === "installed" ? "内置" : "内置（不可装卸）" }}
                                </button>
                                <button v-else-if="pluginActionOf(record, busy) === 'busy'"
                                    class="install-button min-w-[76px] cursor-wait rounded-md border border-solid border-line bg-primary px-3 py-2 font-inherit text-white opacity-[0.65]"
                                    type="button" disabled>
                                    {{ record.state === "checking" ? "检查授权" : "处理中" }}
                                </button>
                                <button v-else-if="pluginActionOf(record, busy) === 'uninstall'"
                                    class="uninstall-button min-w-[76px] cursor-pointer rounded-md border border-solid border-danger bg-transparent px-3 py-2 font-inherit text-danger hover:bg-danger/14 focus-visible:bg-danger/14"
                                    type="button" @click="uninstall(record.manifest.id)">
                                    卸载
                                </button>
                                <button v-else
                                    class="install-button min-w-[76px] cursor-pointer rounded-md border border-solid border-line bg-primary px-3 py-2 font-inherit text-white"
                                    type="button" @click="install(record.manifest.id)">
                                    {{ record.state === "error" ? "重试" : "安装" }}
                                </button>
                            </div>
                        </article>
                    </template>
                </CardMatrix>
            </template>
        </SectionList>
        <!-- 空态要分清两件事：被内核规则筛没了（只需打开开关），和搜索真的没命中。 -->
        <p v-else-if="!showBuiltIn && hiddenBuiltInCount > 0" class="empty-state m-0 py-12 text-center text-muted">
            这里的 {{ hiddenBuiltInCount }} 项都是宿主内核装配项，不可装卸。
            <button
                class="empty-state-action ml-1.5 cursor-pointer border-0 bg-transparent p-0 font-inherit text-primary underline"
                type="button" @click="showBuiltIn = true">
                显示内核条目
            </button>
        </p>
        <p v-else class="empty-state m-0 py-12 text-center text-muted">没有匹配的插件</p>
    </section>
</template>
