<script setup lang="ts">
import { useService } from "@zjarlin/cordis-ext/frontend/vue";
import CardMatrix from "@zjarlin/ui-kit/components/high-level/card-matrix";
import { computed, ref, watch } from "vue";
import { useRoute, useRouter, type LocationQueryRaw } from "vue-router";
import {
    isKernelPluginCategory,
    PLUGIN_CATEGORY_LABELS,
    PluginMarket,
    pluginRuntimeStateLabel,
    type PluginCardAction,
    type PluginCategory,
} from "../index.ts";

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

/** URL 写回：页面形态保留可分享的筛选状态，抽屉形态直接跳过。 */
function writeQuery(patch: (query: LocationQueryRaw) => void): void {
    if (!urlState.value) return;
    const query: LocationQueryRaw = { ...route.query };
    patch(query);
    void router.replace({ query });
}

watch(
    [keyword, showInstalled, showBuiltIn],
    ([nextKeyword, nextShowInstalled, nextShowBuiltIn]) => {
        writeQuery((query) => {
            if (nextKeyword.trim()) query.q = nextKeyword.trim();
            else delete query.q;
            if (nextShowInstalled) query.installed = "1";
            else delete query.installed;
            if (nextShowBuiltIn) query.builtin = "1";
            else delete query.builtin;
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
        if (nextKeyword !== keyword.value) keyword.value = nextKeyword;
        if (nextShowInstalled !== showInstalled.value)
            showInstalled.value = nextShowInstalled;
        if (nextShowBuiltIn !== showBuiltIn.value)
            showBuiltIn.value = nextShowBuiltIn;
        if (nextCategory !== categoryFilter.value)
            categoryFilter.value = nextCategory;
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

/**
 * 这个条目能不能装卸。
 *
 * 只有 `builtIn` 锁死：它们是宿主开机接线（Vue、路由、端口绑定、布局扩展点），
 * 卸掉之后页面还在但取不到服务，属于坏状态而不是「功能被关掉」。
 * `defaultEnabled` 的业务功能是**开着默认值**，不是锁 —— 它必须能关。
 */
function isLockedRecord(record: { manifest: { builtIn?: boolean } }): boolean {
    return record.manifest.builtIn === true;
}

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
 * 这层 UI 只决定画哪个按钮；「能不能卸」仍然只有 `isLockedRecord()` 一处判据。
 */
async function uninstall(recordId: string): Promise<void> {
    const record = market.records.value.find(
        (entry) => entry.manifest.id === recordId,
    );
    if (!record || isLockedRecord(record)) return;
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

/** 卡片右侧该画哪一种动作；判据集中在这里，模板只做四选一。 */
function actionOf(record: {
    manifest: { id: string; builtIn?: boolean };
    state: string;
}): PluginCardAction {
    if (isLockedRecord(record)) return "locked";
    if (
        record.state === "installing" ||
        record.state === "checking" ||
        busy.value === record.manifest.id
    )
        return "busy";
    return record.state === "installed" ? "uninstall" : "install";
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
    <section class="plugin-market" :class="{ 'is-embedded': props.embedded }"
        :aria-labelledby="props.embedded ? undefined : 'plugin-market-title'"
        :aria-label="props.embedded ? '插件市场' : undefined">
        <!-- 抽屉形态的标题由启动器画在抽屉头上，面板不再重复一遍「扩展 / 插件市场」。 -->
        <header v-if="!props.embedded" class="market-header">
            <div>
                <p class="eyebrow">扩展</p>
                <h1 id="plugin-market-title">插件市场</h1>
                <p class="market-summary">
                    发现、安装并管理由 Cordis Fiber 托管的前端插件。
                </p>
            </div>
            <button class="refresh-button" type="button" title="刷新列表" @click="refresh">
                刷新
            </button>
        </header>

        <div class="market-toolbar">
            <label class="search-box">
                <span class="sr-only">搜索插件</span>
                <input v-model="keyword" type="search" placeholder="搜索插件、功能或发布者" />
            </label>
            <button class="filter-button" :class="{ active: showInstalled }" type="button"
                @click="showInstalled = !showInstalled">
                {{ showInstalled ? "全部插件" : "已安装" }}
            </button>
            <!-- 内核装配条目默认隐藏：平台/布局/开发工具是宿主开机接线，既不能装卸也不能
           授权，摆在这里只会把真正可安装的功能挤到后面。业务功能（含内置的业务包）
           默认就在列表里，不需要先打开这个开关。 -->
            <button class="filter-button built-in-toggle" :class="{ active: showBuiltIn }" type="button"
                :aria-pressed="showBuiltIn" :title="showBuiltIn
                        ? '隐藏宿主内核条目（平台 / 布局 / 开发工具）'
                        : '显示宿主内核条目（平台 / 布局 / 开发工具，不可装卸）'
                    " @click="showBuiltIn = !showBuiltIn">
                {{ showBuiltIn ? "隐藏内核条目" : "显示内核条目" }}
            </button>
            <!-- 抽屉形态没有页面标题栏，刷新按钮跟着筛选条走；页面形态仍留在标题行右侧。 -->
            <button v-if="props.embedded" class="refresh-button" type="button" title="刷新列表" @click="refresh">
                刷新
            </button>
        </div>

        <nav class="category-tabs" aria-label="插件分类">
            <button class="category-tab" :class="{ active: categoryFilter === 'all' }" type="button"
                @click="categoryFilter = 'all'">
                全部
            </button>
            <button v-for="(label, category) in PLUGIN_CATEGORY_LABELS" :key="category" class="category-tab"
                :class="{ active: categoryFilter === category }" type="button" @click="categoryFilter = category">
                {{ label }}
            </button>
        </nav>

        <div v-if="records.length" class="plugin-groups">
            <section v-for="group in categoryGroups" :key="group.category" class="plugin-group">
                <div class="group-heading">
                    <h2>{{ group.label }}</h2>
                    <span>{{ group.records.length }} 个插件</span>
                </div>
                <!-- 卡片是「图标 + 文字列 + 操作」三栏，默认 260px 一列时文字列只剩 100px 出头，
             中文标题与徽标互相挤成「功能包插 / 件」。480px 是这套三栏结构能读的最小宽度：
             1440 视口落 3 列、抽屉 880px 落 1～2 列。 -->
                <CardMatrix :items="group.records" :key-of="(item) => item.manifest.id" min-column-width="480px"
                    v-slot="{ item: record }">
                    <article class="plugin-card">
                        <div class="plugin-icon" aria-hidden="true">
                            {{ record.manifest.icon ?? "◇" }}
                        </div>
                        <div class="plugin-content">
                            <div class="plugin-title-row">
                                <h2>{{ record.manifest.name }}</h2>
                                <!-- 「内置」= 开机接线，不可装卸；「默认启用」= 构建期就带上但能关掉。
                     两个徽标说的是不同的东西，不要合并成一个「内置」——
                     用户看到「内置」会以为点不动，而它其实正是可以关掉的那个。 -->
                                <span v-if="record.manifest.builtIn" class="built-in">内置</span>
                                <span v-else-if="record.manifest.defaultEnabled" class="default-enabled">默认启用</span>
                                <span v-else-if="record.manifest.pricing?.type === 'paid'" class="paid">付费</span>
                                <span class="runtime-status" :class="`runtime-${record.runtimeState}`">
                                    {{ pluginRuntimeStateLabel(record.runtimeState) }}
                                </span>
                            </div>
                            <p class="plugin-description">
                                {{ record.manifest.description }}
                            </p>
                            <div class="plugin-meta">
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
                            <p v-if="record.state === 'locked'" class="plugin-license">
                                {{
                                    record.licenseStatus === "expired"
                                        ? "授权已过期"
                                : "需要购买或升级授权"
                                }}
                            </p>
                            <p v-if="record.state === 'checking'" class="plugin-license">
                                正在检查授权
                            </p>
                            <p v-if="record.error" class="plugin-error">{{ record.error }}</p>
                        </div>
                        <div class="plugin-actions">
                            <button v-if="
                                record.state === 'locked' &&
                                record.manifest.pricing?.type === 'paid'
                            " class="install-button" type="button" :disabled="busy === record.manifest.id"
                                @click="purchase(record.manifest.id)">
                                购买/升级
                            </button>
                            <button v-if="
                                record.state === 'locked' &&
                                record.manifest.pricing?.type === 'paid'
                            " class="refresh-license-button" type="button" title="重新检查授权" :disabled="busy === record.manifest.id"
                                @click="checkLicense(record.manifest.id)">
                                重新检查
                            </button>
                            <!-- 四个动作各是一个独立按钮，不做「一个按钮换文案」的那种省略：
                                 用户看的是「点下去会发生什么」，而「已安装」三个字既不说明
                                 能点，也不说明会卸载。红色也只留给**真的会移除功能**的那一个。 -->
                            <button v-else-if="actionOf(record) === 'locked'" class="install-button locked"
                                type="button" disabled>
                                {{ record.state === "installed" ? "内置" : "内置（不可装卸）" }}
                            </button>
                            <button v-else-if="actionOf(record) === 'busy'" class="install-button" type="button"
                                disabled>
                                {{ record.state === "checking" ? "检查授权" : "处理中" }}
                            </button>
                            <button v-else-if="actionOf(record) === 'uninstall'" class="uninstall-button"
                                type="button" @click="uninstall(record.manifest.id)">
                                卸载
                            </button>
                            <button v-else class="install-button" type="button"
                                @click="install(record.manifest.id)">
                                {{ record.state === "error" ? "重试" : "安装" }}
                            </button>
                        </div>
                    </article>
                </CardMatrix>
            </section>
        </div>
        <!-- 空态要分清两件事：被内核规则筛没了（只需打开开关），和搜索真的没命中。 -->
        <p v-else-if="!showBuiltIn && hiddenBuiltInCount > 0" class="empty-state">
            这里的 {{ hiddenBuiltInCount }} 项都是宿主内核装配项，不可装卸。
            <button class="empty-state-action" type="button" @click="showBuiltIn = true">
                显示内核条目
            </button>
        </p>
        <p v-else class="empty-state">没有匹配的插件</p>
    </section>
</template>

<style scoped>
.plugin-market {
    min-height: 100%;
    padding: 28px 32px 48px;
    color: var(--el-text-color-primary, #e5e7eb);
    background: var(--el-bg-color, #1f232b);
}

/* 嵌在抽屉里时外壳已经有边框与底色：面板不再重复画整页背景，也不留页脚空白。 */
.plugin-market.is-embedded {
    min-height: 0;
    padding: 20px 20px 24px;
}

.market-header,
.market-toolbar,
.category-tabs,
.plugin-title-row,
.plugin-meta {
    display: flex;
    align-items: center;
}

.market-header {
    justify-content: space-between;
    gap: 24px;
    margin-bottom: 24px;
}

.eyebrow {
    margin: 0 0 4px;
    color: var(--el-color-primary, #409eff);
    font-size: 12px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
}

h1,
h2,
p {
    margin: 0;
}

h1 {
    font-size: 26px;
    line-height: 1.2;
}

.market-summary {
    margin-top: 8px;
    color: var(--el-text-color-secondary, #9ca3af);
}

.refresh-button,
.filter-button {
    border: 1px solid var(--el-border-color, #3b4350);
    border-radius: 6px;
    background: transparent;
    color: inherit;
    cursor: pointer;
}

.refresh-button,
.filter-button {
    padding: 8px 12px;
}

.market-toolbar {
    gap: 12px;
    margin-bottom: 16px;
}

.category-tabs {
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 24px;
}

.category-tab {
    padding: 7px 11px;
    border: 1px solid var(--el-border-color, #3b4350);
    border-radius: 6px;
    background: transparent;
    color: var(--el-text-color-secondary, #9ca3af);
    cursor: pointer;
}

.category-tab.active {
    border-color: var(--el-color-primary, #409eff);
    color: var(--el-color-primary, #409eff);
}

.search-box {
    flex: 1;
}

.search-box input {
    box-sizing: border-box;
    width: 100%;
    padding: 10px 12px;
    border: 1px solid var(--el-border-color, #3b4350);
    border-radius: 6px;
    background: var(--el-fill-color-blank, #181b21);
    color: inherit;
    outline: none;
}

.search-box input:focus {
    border-color: var(--el-color-primary, #409eff);
}

.filter-button.active {
    border-color: var(--el-color-primary, #409eff);
    color: var(--el-color-primary, #409eff);
}

/* 内核条目开关默认关：关闭态用虚线边框说明「这是可选的额外范围」，
   与「已安装」那种实际生效的筛选条件区分开。 */
.filter-button.built-in-toggle:not(.active) {
    border-style: dashed;
    color: var(--el-text-color-placeholder, #7f8998);
}

.plugin-groups {
    display: grid;
    gap: 28px;
}

.plugin-group {
    min-width: 0;
}

.group-heading {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 12px;
}

.group-heading h2 {
    font-size: 18px;
}

.group-heading span {
    color: var(--el-text-color-placeholder, #7f8998);
    font-size: 12px;
}

.plugin-card {
    display: grid;
    grid-template-columns: 52px minmax(0, 1fr) auto;
    align-items: center;
    gap: 16px;
    padding: 16px;
    border: 1px solid var(--el-border-color-light, #303640);
    border-radius: 8px;
    background: var(--el-fill-color-light, #252a33);
}

.plugin-icon {
    display: grid;
    place-items: center;
    width: 52px;
    height: 52px;
    border-radius: 10px;
    background: var(--el-fill-color, #303640);
    color: var(--el-color-primary, #409eff);
    font-size: 26px;
}

/* 标题行允许换行：卡片最窄时（抽屉两列）标题 + 两枚徽标挤在一行，
   中文会在任意字处折断成「功能包插 / 件」。让徽标整体换行，标题保持整词。 */
.plugin-title-row {
    flex-wrap: wrap;
    gap: 6px 10px;
}

.plugin-title-row h2 {
    font-size: 16px;
}

/* 徽标是固定词条，折行只会变成「运行 / 中」，一律不参与收缩。 */
.plugin-title-row .built-in,
.plugin-title-row .default-enabled,
.plugin-title-row .paid,
.plugin-title-row .runtime-status {
    flex: 0 0 auto;
    white-space: nowrap;
}

.built-in {
    padding: 2px 6px;
    border-radius: 4px;
    background: color-mix(in srgb,
            var(--el-color-primary, #409eff) 18%,
            transparent);
    color: var(--el-color-primary, #409eff);
    font-size: 11px;
}

/* 「默认启用」用中性色：它不是付费也不是内核，只是一句「构建期就开着了」，
   用主色会让人误以为和「内置」同义、点不动。 */
.default-enabled {
    padding: 2px 6px;
    border: 1px dashed var(--el-border-color, #3b4350);
    border-radius: 4px;
    color: var(--el-text-color-secondary, #9ca3af);
    font-size: 11px;
}

.paid {
    padding: 2px 6px;
    border-radius: 4px;
    background: color-mix(in srgb, #e6a23c 18%, transparent);
    color: #e6a23c;
    font-size: 11px;
}

.runtime-status {
    padding: 2px 6px;
    border: 1px solid var(--el-border-color, #3b4350);
    border-radius: 4px;
    color: var(--el-text-color-secondary, #9ca3af);
    font-size: 11px;
}

.runtime-pending {
    border-color: #e6a23c;
    color: #e6a23c;
}

.runtime-loading,
.runtime-unloading {
    border-color: #409eff;
    color: #409eff;
}

.runtime-active {
    border-color: #67c23a;
    color: #67c23a;
}

.runtime-failed {
    border-color: #f56c6c;
    color: #f56c6c;
}

.runtime-disposed {
    color: var(--el-text-color-placeholder, #7f8998);
}

.plugin-description {
    margin-top: 6px;
    color: var(--el-text-color-secondary, #9ca3af);
    line-height: 1.5;
}

.plugin-meta {
    flex-wrap: wrap;
    gap: 12px;
    margin-top: 8px;
    color: var(--el-text-color-placeholder, #7f8998);
    font-size: 12px;
}

.plugin-error {
    margin-top: 6px;
    color: var(--el-color-danger, #f56c6c);
    font-size: 12px;
}

.plugin-license {
    margin-top: 6px;
    color: #e6a23c;
    font-size: 12px;
}

.plugin-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    /* 付费条目的「购买/升级 + 重新检查」是并排两个按钮：允许换行，
       否则窄卡片里那一列 `auto` 会把两个按钮挤成两行文字（中文会在任意字处折断）。 */
    flex-wrap: wrap;
    justify-content: flex-end;
}

.refresh-license-button {
    padding: 8px 10px;
    border: 1px solid var(--el-border-color, #3b4350);
    border-radius: 6px;
    background: transparent;
    color: var(--el-text-color-secondary, #9ca3af);
    cursor: pointer;
}

/* 三个动作按钮共用同一外框与尺寸：卡片右侧那一列不会因为文案长短跳动。 */
.install-button,
.uninstall-button {
    border: 1px solid var(--el-border-color, #3b4350);
    border-radius: 6px;
    min-width: 76px;
    padding: 8px 12px;
    cursor: pointer;
    font: inherit;
}

.install-button {
    background: var(--el-color-primary, #409eff);
    color: white;
}

/* 红色只给「卸载」：它是这一屏唯一会**移除功能**的动作，配色必须与「安装」区分开，
   否则用户会按习惯连续点同一个位置的按钮（原本那里写的是「已安装」）。 */
.uninstall-button {
    border-color: var(--el-color-danger, #f56c6c);
    background: transparent;
    color: var(--el-color-danger, #f56c6c);
}

.uninstall-button:hover,
.uninstall-button:focus-visible {
    background: color-mix(in srgb, var(--el-color-danger, #f56c6c) 14%, transparent);
}

/* 内置：真禁用，不是「等一等」。用虚线边把它与可用按钮区分开。 */
.install-button.locked {
    border-style: dashed;
    border-color: var(--el-border-color, #3b4350);
    background: transparent;
    color: var(--el-text-color-placeholder, #7f8998);
    cursor: not-allowed;
}

.install-button:disabled,
.refresh-license-button:disabled,
.uninstall-button:disabled {
    cursor: wait;
    opacity: 0.65;
}

/* 内置按钮是真禁用且不是「忙碌」：不要跟着压暗，光标也不该是「等一等」的沙漏 ——
   它点不动的理由是权限，不是进度。两条都要在这里覆盖掉上面那条共享规则。 */
.install-button.locked:disabled {
    opacity: 1;
    cursor: not-allowed;
}

.empty-state {
    padding: 48px 0;
    color: var(--el-text-color-secondary, #9ca3af);
    text-align: center;
}

/* 空态里的出口按钮：跟着正文走，不做成大按钮——它只是一个补充说明里的链接式动作。 */
.empty-state-action {
    margin-left: 6px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--el-color-primary, #409eff);
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
}

.sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
}

@media (max-width: 720px) {
    .plugin-market {
        padding: 20px 16px 32px;
    }

    .market-header {
        align-items: flex-start;
    }

    .plugin-card {
        grid-template-columns: 44px minmax(0, 1fr);
    }

    .plugin-icon {
        width: 44px;
        height: 44px;
    }

    /* 窄屏换成两列之后动作列自动落到第二行第一列（图标下面），看起来像「属于图标」。
       整列挪到文字下面并靠左，与桌面端的「右侧一列」保持同一个阅读顺序。 */
    .plugin-actions {
        grid-column: 2;
        justify-content: flex-start;
    }
}
</style>
