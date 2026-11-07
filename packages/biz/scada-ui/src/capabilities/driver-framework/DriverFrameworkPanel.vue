<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '../../host/i18n'
import {
  CONNECTION_METHODS,
  DRIVER_CATEGORIES,
  createDriverRegistry,
  createDriverScheduler,
  defineDriver
} from './driver-framework.mjs'

const { t } = useI18n()

const registry = createDriverRegistry()
// 预置若干常见驱动，便于直观呈现「集中控制」。
registry.register({ code: 'MODBUS_TCP', category: 'MODBUS', methods: ['TCP'], parse: (frame: any) => [{ key: frame.tag, value: frame.value }] })
registry.register({ code: 'S7', category: 'PLC', methods: ['TCP', 'SERIAL'], parse: (frame: any) => [{ key: frame.tag, value: frame.value }] })
registry.register({ code: 'DLT645', category: 'SMART_METER', methods: ['SERIAL'], parse: (frame: any) => [{ key: frame.tag, value: frame.value }] })
registry.register({ code: 'IEC104', category: 'POWER', methods: ['TCP'], parse: (frame: any) => [{ key: frame.tag, value: frame.value }] })

const scheduler = createDriverScheduler({ retries: 2 })
const list = ref(registry.list())
const summary = ref(registry.summary())
const filterCategory = ref('')
const filterMethod = ref('')

// 新增自定义驱动表单。
const code = ref('VENDOR_X')
const category = ref('CUSTOM')
const methods = ref<string[]>(['TCP'])
const error = ref('')

const log = ref<string[]>([])

function refresh() {
  list.value = filterCategory.value
    ? registry.byCategory(filterCategory.value)
    : filterMethod.value
      ? registry.byMethod(filterMethod.value)
      : registry.list()
  summary.value = registry.summary()
}

function register() {
  try {
    error.value = ''
    registry.register({
      code: code.value,
      category: category.value,
      methods: methods.value,
      // 定制驱动的协议解析由用户在驱动开发包中实现；此处演示按位号取值。
      parse: (frame: any) => [{ key: frame.tag, value: frame.value }]
    })
    log.value.unshift(`${t('scada.driverRegistered')} ${code.value}`)
    refresh()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}

function unregister(target: string) {
  registry.unregister(target)
  log.value.unshift(`${t('scada.driverUnregistered')} ${target}`)
  refresh()
}

function collect(target: string) {
  const driver = registry.get(target)
  if (!driver) return
  const outcome = scheduler.collect(driver, () => ({ tag: `${target}.temp`, value: 25 + list.value.length }))
  log.value.unshift(outcome.ok ? `${t('scada.driverCollect')} ${target} → ${outcome.attempts} ${t('scada.driverAttempts')} · ${JSON.stringify(outcome.readings)}` : `${t('scada.driverCollectFailed')} ${target}：${outcome.error}`)
}

const categoryOptions = computed(() => DRIVER_CATEGORIES.map((item) => ({ value: item.code, label: item.label })))
const methodOptions = computed(() => CONNECTION_METHODS.map((item) => ({ value: item.code, label: item.label })))
</script>

<template>
  <div class="driver-framework">
    <div class="panel">
      <div class="panel-head">{{ t('scada.driverCatalog') }}</div>
      <div class="stat">
        <span>{{ t('scada.driverTotal') }}：<b>{{ summary.total }}</b></span>
        <span>{{ t('scada.driverCategories') }}：<b>{{ summary.categories }}</b></span>
      </div>
      <div class="row">
        <el-select v-model="filterCategory" size="small" clearable :placeholder="t('scada.driverFilterCategory')" @change="refresh">
          <el-option v-for="item in categoryOptions" :key="item.value" :value="item.value" :label="item.label" />
        </el-select>
        <el-select v-model="filterMethod" size="small" clearable :placeholder="t('scada.driverFilterMethod')" @change="refresh">
          <el-option v-for="item in methodOptions" :key="item.value" :value="item.value" :label="item.label" />
        </el-select>
      </div>
      <el-table :data="list" size="small" max-height="320">
        <el-table-column prop="code" :label="t('scada.driverCode')" width="130" />
        <el-table-column prop="category" :label="t('scada.driverCategory')" width="120" />
        <el-table-column :label="t('scada.driverMethods')">
          <template #default="{ row }">{{ row.methods.join('、') }}</template>
        </el-table-column>
        <el-table-column :label="t('scada.processActions')" width="140">
          <template #default="{ row }">
            <el-button size="small" text @click="collect(row.code)">{{ t('scada.driverCollectBtn') }}</el-button>
            <el-button size="small" text type="danger" @click="unregister(row.code)">{{ t('scada.graphicsRemove') }}</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.driverCustom') }}</div>
      <div class="field"><span>{{ t('scada.driverCode') }}</span><el-input v-model="code" size="small" class="mono" /></div>
      <div class="field"><span>{{ t('scada.driverCategory') }}</span>
        <el-select v-model="category" size="small">
          <el-option v-for="item in categoryOptions" :key="item.value" :value="item.value" :label="item.label" />
        </el-select>
      </div>
      <div class="field"><span>{{ t('scada.driverMethods') }}</span>
        <el-select v-model="methods" size="small" multiple>
          <el-option v-for="item in methodOptions" :key="item.value" :value="item.value" :label="item.label" />
        </el-select>
      </div>
      <el-button size="small" type="primary" @click="register">{{ t('scada.driverRegisterBtn') }}</el-button>
      <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon class="alert" />
      <div class="hint">{{ t('scada.driverCustomHint') }}</div>

      <div class="subhead">{{ t('scada.processEvents') }}</div>
      <div class="list mono">
        <div v-for="(item, index) in log" :key="index">{{ item }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.driver-framework {
  display: grid;
  grid-template-columns: 1.4fr 1fr;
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
.row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
.field {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.field > span {
  min-width: 72px;
  color: var(--el-text-color-secondary);
}
.stat {
  display: flex;
  gap: 14px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  margin-bottom: 8px;
}
.subhead {
  margin: 12px 0 6px;
  font-weight: 500;
}
.list {
  max-height: 200px;
  overflow: auto;
  font-size: 12px;
}
.alert {
  margin-top: 8px;
}
.hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  margin-top: 8px;
}
.mono {
  font-family: monospace;
}
</style>
