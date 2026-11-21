<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
  analyzeAssetGraph,
  analyzeAssetReferences,
  traceAssetReferences,
  type ScadaResource
} from '@zjarlin/scada-evaluator/assets.mjs'
import { assetQuery } from './asset-navigation'

const props = defineProps<{ assets: ScadaResource[]; assetId: string; disabled?: boolean }>()
const { t } = useI18n({ useScope: 'global' })
const route = useRoute()
const analysis = computed(() => analyzeAssetReferences(props.assets))
// 保存守卫用同一份分析：这里提前把悬空引用与循环依赖显示出来，避免提交后才被拒绝。
const graph = computed(() => analyzeAssetGraph(props.assets))
const impact = computed(() => traceAssetReferences(analysis.value, props.assetId))
const index = computed(() => new Map(props.assets.map((asset) => [asset.id, asset])))
const groups = computed(() =>
  (['dependencies', 'dependents', 'indirectDependents'] as const).map((key) => ({
    key,
    entries: impact.value[key].flatMap((id) => {
      const asset = index.value.get(id)
      return asset ? [asset] : []
    })
  }))
)
</script>

<template>
  <section class="asset-references" :aria-label="t('scada.assetReferences')">
    <p class="reference-hint">{{ t('scada.savedReferencesHint') }}</p>
    <div class="reference-groups">
      <section v-for="group in groups" :key="group.key" :aria-label="t('scada.' + group.key)">
        <h3
          >{{ t('scada.' + group.key) }} <small>{{ group.entries.length }}</small></h3
        >
        <ul v-if="group.entries.length">
          <li v-for="asset in group.entries" :key="asset.id">
            <span class="reference-kind">{{ t('scada.assetKind' + asset.kind) }}</span>
            <span v-if="disabled">{{ asset.name }} · {{ asset.code }}</span>
            <RouterLink v-else :to="{ query: assetQuery(route.query, asset), hash: route.hash }">
              {{ asset.name }} <code>{{ asset.code }}</code>
            </RouterLink>
          </li>
        </ul>
        <p v-else class="reference-empty">{{ t('scada.noAssetReferences') }}</p>
      </section>
    </div>
    <div
      v-if="graph.missing.length || graph.cycles.length"
      class="reference-issues"
      role="status"
    >
      <p>{{ t('scada.blockedReferences') }}</p>
      <ul>
        <li v-for="(item, position) in graph.missing" :key="'m' + position">
          <span>{{ item.name }} <code>{{ item.code }}</code></span> · {{ item.message }}
        </li>
        <li v-for="(ring, position) in graph.cycles" :key="'c' + position">
          {{ t('scada.referenceCycle') }}：{{ ring.join(' → ') }}
        </li>
      </ul>
    </div>
    <div v-if="analysis.issues.length" class="reference-issues" role="status">
      <p>{{ t('scada.incompleteReferences') }}</p>
      <ul>
        <li v-for="(issue, position) in analysis.issues" :key="position">
          <RouterLink
            v-if="!disabled && index.has(issue.assetId)"
            :to="{ query: assetQuery(route.query, index.get(issue.assetId)!), hash: route.hash }"
            >{{ index.get(issue.assetId)?.name }}</RouterLink
          >
          <span v-else>{{ index.get(issue.assetId)?.name ?? issue.assetId }}</span>
          · {{ issue.message }}
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.asset-references {
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px solid var(--el-border-color);
  font-size: 13px;
}
.reference-groups {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 16px;
}
h3 {
  margin: 0 0 8px;
  font-size: 13px;
}
.reference-hint,
.reference-empty,
small,
.reference-kind {
  color: var(--el-text-color-secondary);
}
.reference-hint {
  margin: 0 0 12px;
}
.reference-kind {
  flex-shrink: 0;
  font-size: 12px;
}
ul {
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: 220px;
  overflow: auto;
}
li {
  display: flex;
  gap: 8px;
  margin-bottom: 8px;
  overflow-wrap: anywhere;
}
a {
  color: var(--el-color-primary);
  text-decoration: underline;
  text-underline-offset: 3px;
}
a:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 2px;
}
code {
  margin-left: 4px;
}
.reference-issues {
  margin-top: 12px;
  color: var(--el-color-warning-dark-2);
}
.reference-issues li {
  display: block;
}
</style>
