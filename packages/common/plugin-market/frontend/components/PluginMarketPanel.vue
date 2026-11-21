<script setup lang="ts">
import { computed, inject, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { CardMatrix } from "@zjarlin/ui-kit/components/CardMatrix";
import {
  PLUGIN_CATEGORY_LABELS,
  PLUGIN_MARKET_KEY,
  pluginRuntimeStateLabel,
  type PluginCategory,
} from "../index.ts";

const injectedMarket = inject(PLUGIN_MARKET_KEY);
if (!injectedMarket)
  throw new Error("插件市场未安装：请先装载 pluginMarketRuntime");
const market = injectedMarket;

const route = useRoute();
const router = useRouter();
const keyword = ref(typeof route.query.q === "string" ? route.query.q : "");
const showInstalled = ref(route.query.installed === "1");
const categoryFilter = ref<PluginCategory | "all">(
  typeof route.query.category === "string" &&
    route.query.category in PLUGIN_CATEGORY_LABELS
    ? (route.query.category as PluginCategory)
    : "all",
);
const busy = ref<string | null>(null);

watch(
  [keyword, showInstalled],
  ([nextKeyword, nextShowInstalled]) => {
    const query = { ...route.query };
    if (nextKeyword.trim()) query.q = nextKeyword.trim();
    else delete query.q;
    if (nextShowInstalled) query.installed = "1";
    else delete query.installed;
    void router.replace({ query });
  },
  { flush: "post" },
);

watch(
  categoryFilter,
  (nextCategory) => {
    const query = { ...route.query };
    if (nextCategory === "all") delete query.category;
    else query.category = nextCategory;
    void router.replace({ query });
  },
  { flush: "post" },
);

watch(
  () => route.query,
  (query) => {
    const nextKeyword = typeof query.q === "string" ? query.q : "";
    const nextShowInstalled = query.installed === "1";
    const nextCategory =
      typeof query.category === "string" &&
      query.category in PLUGIN_CATEGORY_LABELS
        ? (query.category as PluginCategory)
        : "all";
    if (nextKeyword !== keyword.value) keyword.value = nextKeyword;
    if (nextShowInstalled !== showInstalled.value)
      showInstalled.value = nextShowInstalled;
    if (nextCategory !== categoryFilter.value)
      categoryFilter.value = nextCategory;
  },
);

const records = computed(() => {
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

async function toggle(recordId: string, installed: boolean): Promise<void> {
  const record = market.records.value.find(
    (entry) => entry.manifest.id === recordId,
  );
  if (record?.manifest.builtIn) return;
  busy.value = recordId;
  try {
    if (installed) await market.uninstall(recordId);
    else await market.install(recordId);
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
  <section class="plugin-market" aria-labelledby="plugin-market-title">
    <header class="market-header">
      <div>
        <p class="eyebrow">扩展</p>
        <h1 id="plugin-market-title">插件市场</h1>
        <p class="market-summary">
          发现、安装并管理由 Cordis Fiber 托管的前端插件。
        </p>
      </div>
      <button
        class="refresh-button"
        type="button"
        title="刷新列表"
        @click="refresh"
      >
        刷新
      </button>
    </header>

    <div class="market-toolbar">
      <label class="search-box">
        <span class="sr-only">搜索插件</span>
        <input
          v-model="keyword"
          type="search"
          placeholder="搜索插件、功能或发布者"
        />
      </label>
      <button
        class="filter-button"
        :class="{ active: showInstalled }"
        type="button"
        @click="showInstalled = !showInstalled"
      >
        {{ showInstalled ? "全部插件" : "已安装" }}
      </button>
    </div>

    <nav class="category-tabs" aria-label="插件分类">
      <button
        class="category-tab"
        :class="{ active: categoryFilter === 'all' }"
        type="button"
        @click="categoryFilter = 'all'"
      >
        全部
      </button>
      <button
        v-for="(label, category) in PLUGIN_CATEGORY_LABELS"
        :key="category"
        class="category-tab"
        :class="{ active: categoryFilter === category }"
        type="button"
        @click="categoryFilter = category"
      >
        {{ label }}
      </button>
    </nav>

    <div v-if="records.length" class="plugin-groups">
      <section
        v-for="group in categoryGroups"
        :key="group.category"
        class="plugin-group"
      >
        <div class="group-heading">
          <h2>{{ group.label }}</h2>
          <span>{{ group.records.length }} 个插件</span>
        </div>
        <CardMatrix
          :items="group.records"
          :key-of="(item) => item.manifest.id"
          v-slot="{ item: record }"
        >
          <article class="plugin-card">
            <div class="plugin-icon" aria-hidden="true">
              {{ record.manifest.icon ?? "◇" }}
            </div>
            <div class="plugin-content">
              <div class="plugin-title-row">
                <h2>{{ record.manifest.name }}</h2>
                <span v-if="record.manifest.builtIn" class="built-in"
                  >内置</span
                >
                <span
                  v-else-if="record.manifest.pricing?.type === 'paid'"
                  class="paid"
                  >付费</span
                >
                <span
                  class="runtime-status"
                  :class="`runtime-${record.runtimeState}`"
                >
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
                <span v-if="record.manifest.downloads"
                  >下载 {{ record.manifest.downloads }}</span
                >
                <span v-if="record.manifest.rating !== undefined"
                  >评分 {{ record.manifest.rating }}</span
                >
                <span
                  v-if="
                    record.manifest.pricing?.type === 'paid' &&
                    record.manifest.pricing.plan
                  "
                >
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
              <button
                v-if="
                  record.state === 'locked' &&
                  record.manifest.pricing?.type === 'paid'
                "
                class="install-button"
                type="button"
                :disabled="busy === record.manifest.id"
                @click="purchase(record.manifest.id)"
              >
                购买/升级
              </button>
              <button
                v-if="
                  record.state === 'locked' &&
                  record.manifest.pricing?.type === 'paid'
                "
                class="refresh-license-button"
                type="button"
                title="重新检查授权"
                :disabled="busy === record.manifest.id"
                @click="checkLicense(record.manifest.id)"
              >
                重新检查
              </button>
              <button
                v-else
                class="install-button"
                :class="{ installed: record.state === 'installed' }"
                type="button"
                :disabled="
                  record.manifest.builtIn ||
                  record.state === 'installing' ||
                  record.state === 'checking' ||
                  busy === record.manifest.id
                "
                @click="
                  toggle(record.manifest.id, record.state === 'installed')
                "
              >
                {{
                  record.manifest.builtIn && record.state === "installed"
                    ? "内置"
                    : record.state === "checking"
                      ? "检查授权"
                      : record.state === "installing"
                        ? "安装中"
                        : record.state === "installed"
                          ? "已安装"
                          : record.state === "error"
                            ? "重试"
                            : "安装"
                }}
              </button>
            </div>
          </article>
        </CardMatrix>
      </section>
    </div>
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
.filter-button,
.install-button {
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
.plugin-title-row {
  gap: 10px;
}
.plugin-title-row h2 {
  font-size: 16px;
}
.built-in {
  padding: 2px 6px;
  border-radius: 4px;
  background: color-mix(
    in srgb,
    var(--el-color-primary, #409eff) 18%,
    transparent
  );
  color: var(--el-color-primary, #409eff);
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
}
.refresh-license-button {
  padding: 8px 10px;
  border: 1px solid var(--el-border-color, #3b4350);
  border-radius: 6px;
  background: transparent;
  color: var(--el-text-color-secondary, #9ca3af);
  cursor: pointer;
}
.install-button {
  min-width: 76px;
  padding: 8px 12px;
  background: var(--el-color-primary, #409eff);
  color: white;
}
.install-button.installed {
  border-color: var(--el-border-color, #3b4350);
  background: transparent;
  color: var(--el-text-color-secondary, #9ca3af);
}
.install-button:disabled,
.refresh-license-button:disabled {
  cursor: wait;
  opacity: 0.65;
}
.empty-state {
  padding: 48px 0;
  color: var(--el-text-color-secondary, #9ca3af);
  text-align: center;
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
  .install-button {
    grid-column: 2;
    justify-self: start;
  }
}
</style>
