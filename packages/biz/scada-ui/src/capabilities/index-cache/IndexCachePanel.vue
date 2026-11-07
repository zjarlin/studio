<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '../../host/i18n'
import { createReadCache, createQueryCache, createWriteCache } from './index-cache.mjs'

const { t } = useI18n()

const readCache = createReadCache({ capacity: 8 })
const writeCache = createWriteCache({ flushThreshold: 4 })
const queryCache = createQueryCache({ capacity: 8 })

const key = ref('point:9:temp')
const value = ref('25')
const readLog = ref<string[]>([])
const flushLog = ref<string[]>([])
const queryLog = ref<string[]>([])
const tick = ref(0)

const readStats = ref(readCache.stats())
const writeStats = ref(writeCache.stats())
const queryStats = ref(queryCache.stats())

const readEntries = ref<string[]>([])
const writeEntries = ref<string[]>([])
const queryEntries = ref<string[]>([])

function refresh() {
  readStats.value = readCache.stats()
  writeStats.value = writeCache.stats()
  queryStats.value = queryCache.stats()
  readEntries.value = readCache.keys()
  writeEntries.value = writeCache.snapshot().map(([k, v]) => `${k} = ${JSON.stringify(v)}`)
  queryEntries.value = queryCache.stats().size ? ['已缓存查询结果'] : []
}

// 读缓存：查询命中即返回，未命中回源写入。
function read() {
  tick.value += 1
  const result = readCache.get(key.value, tick.value)
  if (result.hit) {
    readLog.value.unshift(`${t('scada.cacheHit')} ${key.value} = ${JSON.stringify(result.value)}`)
  } else {
    readLog.value.unshift(`${t('scada.cacheMiss')} ${key.value}，回源并置入缓存`)
    readCache.put(key.value, value.value, tick.value)
  }
  refresh()
}

function invalidate() {
  readCache.invalidate(key.value)
  refresh()
}

// 写缓存：只入缓存，达到阈值即提示落库。
function write() {
  tick.value += 1
  writeCache.write(key.value, value.value, tick.value)
  flushLog.value.unshift(`${t('scada.cacheStaged')} ${key.value} = ${value.value}`)
  refresh()
}

function flush() {
  if (!writeCache.shouldFlush(tick.value)) {
    flushLog.value.unshift(`${t('scada.cacheFlushWait')}`)
  } else {
    const batch = writeCache.flush()
    flushLog.value.unshift(`${t('scada.cacheFlushed')} ${batch.length} ${t('scada.cacheItems')}`)
  }
  refresh()
}

// 检索缓存：相同查询直接返回结果集。
function queryA() {
  const hit = queryCache.get({ device: 9, metric: 'temp' })
  if (hit.hit) {
    queryLog.value.unshift(`${t('scada.cacheHit')} device=9`)
  } else {
    queryCache.put({ device: 9, metric: 'temp' }, ['row'])
    queryLog.value.unshift(`${t('scada.cacheMiss')} device=9，回源并缓存结果集`)
  }
  refresh()
}

function runScenario() {
  // 读缓存两次命中；写缓存累计到阈值落库；检索缓存命中。
  readCache.put('a', 1, (tick.value += 1))
  readCache.get('a', (tick.value += 1))
  readCache.get('a', (tick.value += 1))
  for (const item of ['a', 'b', 'c', 'd']) writeCache.write(item, item, (tick.value += 1))
  if (writeCache.shouldFlush(tick.value)) writeCache.flush()
  queryCache.put({ device: 9 }, ['row'])
  queryCache.get({ device: 9 })
  readLog.value.unshift(`${t('scada.cacheScenario')}：读命中 ${readCache.stats().hits}，写落库，检索命中 ${queryCache.stats().hits}`)
  refresh()
}

const ready = computed(() => writeStats.value.pending >= writeStats.value.flushThreshold)
</script>

<template>
  <div class="index-cache">
    <div class="panel">
      <div class="panel-head">{{ t('scada.cacheRead') }}</div>
      <div class="field"><span>{{ t('scada.cacheKey') }}</span><el-input v-model="key" size="small" class="mono" /></div>
      <div class="field"><span>{{ t('scada.cacheValue') }}</span><el-input v-model="value" size="small" class="mono" /></div>
      <div class="row">
        <el-button size="small" type="primary" @click="read">{{ t('scada.cacheQuery') }}</el-button>
        <el-button size="small" @click="invalidate">{{ t('scada.cacheInvalidate') }}</el-button>
      </div>
      <div class="stat">
        <span>size {{ readStats.size }}/{{ readStats.capacity }}</span>
        <span>hit {{ readStats.hits }}</span>
        <span>miss {{ readStats.misses }}</span>
        <span>{{ t('scada.cacheHitRate') }} {{ (readStats.hitRate * 100).toFixed(0) }}%</span>
      </div>
      <div class="list mono">
        <div v-for="(item, index) in readLog" :key="index">{{ item }}</div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.cacheWrite') }}</div>
      <div class="row">
        <el-button size="small" @click="write">{{ t('scada.cacheStage') }}</el-button>
        <el-button size="small" :type="ready ? 'success' : 'default'" @click="flush">{{ t('scada.cacheFlush') }}</el-button>
        <el-button size="small" @click="runScenario">{{ t('scada.cacheScenarioRun') }}</el-button>
      </div>
      <div class="stat">
        <span>{{ t('scada.cachePending') }} {{ writeStats.pending }}/{{ writeStats.flushThreshold }}</span>
        <span>{{ t('scada.cacheShouldFlush') }}：{{ ready ? t('scada.addressYes') : t('scada.addressNo') }}</span>
      </div>
      <div class="subhead">{{ t('scada.cachePendingItems') }}</div>
      <div class="list mono">
        <div v-for="(item, index) in writeEntries" :key="index">{{ item }}</div>
      </div>
      <div class="list mono">
        <div v-for="(item, index) in flushLog" :key="index">{{ item }}</div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.cacheQueryResult') }}</div>
      <div class="row">
        <el-button size="small" @click="queryA">{{ t('scada.cacheRunQuery') }}</el-button>
      </div>
      <div class="stat">
        <span>hit {{ queryStats.hits }}</span>
        <span>miss {{ queryStats.misses }}</span>
        <span>size {{ queryStats.size }}</span>
      </div>
      <div class="list mono">
        <div v-for="(item, index) in queryLog" :key="index">{{ item }}</div>
        <div v-for="(item, index) in queryEntries" :key="'q' + index">{{ item }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.index-cache {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 16px;
}
.panel {
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  padding: 12px;
}
.panel-head {
  font-weight: 600;
  margin-bottom: 8px;
}
.field {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.field > span {
  min-width: 40px;
  color: var(--el-text-color-secondary);
}
.row {
  display: flex;
  gap: 8px;
  margin: 8px 0;
  flex-wrap: wrap;
}
.stat {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  margin-bottom: 6px;
}
.subhead {
  margin: 8px 0 4px;
  font-weight: 500;
}
.list {
  max-height: 160px;
  overflow: auto;
  font-size: 12px;
}
.mono {
  font-family: monospace;
}
</style>
