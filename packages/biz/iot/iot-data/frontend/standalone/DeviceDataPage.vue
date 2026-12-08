<template>
  <section class="iot-data-page" :aria-busy="loading">
    <header class="iot-data-page__header">
      <div>
        <h2 class="iot-data-page__title">{{ title }}</h2>
        <p class="iot-data-page__subtitle">
          <span v-if="!props.service" class="iot-data-page__status iot-data-page__status--off">
            {{ texts.statusDisabled }}
          </span>
          <span v-else-if="live" class="iot-data-page__status iot-data-page__status--live">
            {{ texts.statusLive }}
          </span>
          <span v-else class="iot-data-page__status">{{ texts.statusHistory }}</span>
          <span class="iot-data-page__count">{{ texts.total(total) }}</span>
          <span v-if="workerState" class="iot-data-page__worker" :data-state="workerState">
            {{ texts.worker(workerLabel) }}
          </span>
        </p>
      </div>
      <div class="iot-data-page__actions">
        <button
          type="button"
          class="iot-data-page__button"
          :disabled="!props.service || loading"
          @click="load"
        >
          {{ loading ? texts.refreshing : texts.refresh }}
        </button>
      </div>
    </header>

    <div class="iot-data-page__panel">
      <form class="iot-data-page__form" @submit.prevent="handleQuery">
        <label class="iot-data-page__field">
          <span class="iot-data-page__label">{{ texts.deviceId }}</span>
          <input
            v-model="query.deviceId"
            type="search"
            class="iot-data-page__input"
            :placeholder="texts.deviceIdPlaceholder"
            @keyup.enter="handleQuery"
          />
        </label>
        <label class="iot-data-page__field">
          <span class="iot-data-page__label">{{ texts.attributeKey }}</span>
          <input
            v-model="query.attributeKey"
            type="search"
            class="iot-data-page__input"
            :placeholder="texts.attributeKeyPlaceholder"
            @keyup.enter="handleQuery"
          />
        </label>
        <div class="iot-data-page__field iot-data-page__field--actions">
          <button type="submit" class="iot-data-page__button iot-data-page__button--primary" :disabled="!props.service">
            {{ texts.search }}
          </button>
          <button type="button" class="iot-data-page__button" :disabled="!props.service" @click="resetQuery">
            {{ texts.reset }}
          </button>
        </div>
      </form>

      <p v-if="error" class="iot-data-page__alert" role="alert">
        <span class="iot-data-page__alert-icon" aria-hidden="true">!</span>{{ error }}
      </p>

      <div class="iot-data-page__table-wrap">
        <table class="iot-data-page__table">
          <thead>
            <tr>
              <th class="is-index" scope="col">{{ texts.rowNo }}</th>
              <th scope="col">{{ texts.deviceId }}</th>
              <th scope="col">{{ texts.attributeKey }}</th>
              <th scope="col">{{ texts.value }}</th>
              <th scope="col">{{ texts.description }}</th>
              <th class="is-time" scope="col">{{ texts.collectedAt }}</th>
              <th class="is-action" scope="col">{{ texts.actions }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(row, index) in rows" :key="rowKey(row, index)">
              <td class="is-index">{{ rowIndex(index) }}</td>
              <td :title="text(row.deviceId) || '-'">{{ text(row.deviceId) || '-' }}</td>
              <td :title="row.attributeKey">{{ row.attributeKey }}</td>
              <td :title="row.attributeValue">{{ row.attributeValue }}</td>
              <td :title="row.description || '-'">{{ row.description || '-' }}</td>
              <td class="is-time">{{ formatDateTime(row.uploadTime) }}</td>
              <td class="is-action">
                <button type="button" class="iot-data-page__link" @click="openDetail(row)">{{ texts.view }}</button>
              </td>
            </tr>
          </tbody>
        </table>

        <div v-if="loading" class="iot-data-page__loading" role="status" aria-live="polite">
          <span class="iot-data-page__spinner" aria-hidden="true"></span>{{ texts.loading }}
        </div>

        <div v-if="showEmpty" class="iot-data-page__empty">
          <p class="iot-data-page__empty-title">{{ emptyDescription }}</p>
          <button v-if="hasFilter" type="button" class="iot-data-page__button" @click="resetQuery">
            {{ texts.clearFilter }}
          </button>
        </div>
      </div>

      <div v-if="total > 0" class="iot-data-page__pagination">
        <span class="iot-data-page__total">{{ texts.total(total) }}</span>
        <label class="iot-data-page__sizes">
          <select v-model.number="query.pageSize" class="iot-data-page__select" @change="handleSizeChange">
            <option v-for="size in pageSizes" :key="size" :value="size">{{ texts.pageSizeText(size) }}</option>
          </select>
        </label>
        <button
          type="button"
          class="iot-data-page__pager"
          :disabled="query.pageNo <= 1"
          :aria-label="texts.previous"
          @click="goTo(query.pageNo - 1)"
        >
          ‹
        </button>
        <button
          v-for="page in pagerItems"
          :key="page"
          type="button"
          class="iot-data-page__pager"
          :class="{ 'is-active': page === query.pageNo }"
          :aria-current="page === query.pageNo ? 'page' : undefined"
          @click="goTo(page)"
        >
          {{ page }}
        </button>
        <button
          type="button"
          class="iot-data-page__pager"
          :disabled="query.pageNo >= pageCount"
          :aria-label="texts.next"
          @click="goTo(query.pageNo + 1)"
        >
          ›
        </button>
      </div>
    </div>

    <Teleport to="body">
      <div v-if="detailVisible" class="iot-data-dialog" role="dialog" aria-modal="true" :aria-label="texts.dialogAriaLabel">
        <div class="iot-data-dialog__mask" @click="closeDetail"></div>
        <div class="iot-data-dialog__panel" role="document">
          <header class="iot-data-dialog__header">
            <h3 class="iot-data-dialog__title">{{ texts.dialogTitle }}</h3>
            <button type="button" class="iot-data-dialog__close" :aria-label="texts.close" @click="closeDetail">×</button>
          </header>
          <dl v-if="detail" class="iot-data-dialog__grid">
            <div>
              <dt>{{ texts.deviceId }}</dt>
              <dd>{{ text(detail.deviceId) || '-' }}</dd>
            </div>
            <div>
              <dt>{{ texts.attributeKey }}</dt>
              <dd>{{ detail.attributeKey || '-' }}</dd>
            </div>
            <div>
              <dt>{{ texts.value }}</dt>
              <dd>{{ detail.attributeValue || '-' }}</dd>
            </div>
            <div>
              <dt>{{ texts.collectedAt }}</dt>
              <dd>{{ formatDateTime(detail.uploadTime) }}</dd>
            </div>
            <div class="is-wide">
              <dt>{{ texts.description }}</dt>
              <dd>{{ detail.description || '-' }}</dd>
            </div>
            <div class="is-wide">
              <dt>{{ texts.recordId }}</dt>
              <dd>{{ detail.id }}</dd>
            </div>
          </dl>
          <footer class="iot-data-dialog__footer">
            <button type="button" class="iot-data-page__button" @click="closeDetail">{{ texts.close }}</button>
          </footer>
        </div>
      </div>
    </Teleport>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import type {
  DeviceCollectionMode,
  IotDeviceDataRecord,
  IotDeviceDataService
} from '../../shared/index.ts'
import { formatDateTime } from './format.ts'
import { resolveIotDataTexts, type IotDataTexts } from './texts.ts'

defineOptions({ name: 'IotDeviceDataPage' })

const props = withDefaults(
  defineProps<{
    /** 数据服务；缺省时页面显示「遥测服务未启用」，不会偷偷打 HTTP。 */
    service?: IotDeviceDataService
    title?: string
    pageSize?: number
    /**
     * 文案覆盖：只传想改的键，其余走中文默认值（见 `texts.ts`）。
     *
     * 不引入 `vue-i18n`：本库要能被任意 Vue 项目直接使用，不能要求它先装 i18n。
     */
    texts?: Partial<IotDataTexts>
    /** 采集器状态，供页面展示「连接中 / 重试中 / 已停止」；接受响应式 ref。 */
    workerStatus?:
      | DeviceCollectionMode
      | 'connecting'
      | 'retrying'
      | 'stopped'
      | 'failed'
      | Readonly<{ value: DeviceCollectionMode | 'connecting' | 'retrying' | 'stopped' | 'failed' }>
      | undefined
  }>(),
  {
    pageSize: 10
  }
)

const texts = computed(() => resolveIotDataTexts(props.texts))
/** 显式 `title` 优先，其次文案字典，最后默认文案。 */
const title = computed(() => props.title ?? texts.value.title)

const pageSizes = [10, 20, 50, 100]

const query = reactive({
  pageNo: 1,
  pageSize: props.pageSize,
  deviceId: '',
  attributeKey: ''
})
const rows = ref<IotDeviceDataRecord[]>([])
const total = ref(0)
const loading = ref(false)
const error = ref('')
const detail = ref<IotDeviceDataRecord>()
const detailVisible = ref(false)
const detailId = ref<string>('')

let requestToken = 0
let unsubscribe: (() => void) | undefined
let refreshTimer: ReturnType<typeof setTimeout> | undefined

const live = computed(() => typeof props.service?.subscribe === 'function')
const hasFilter = computed(() => Boolean(query.deviceId.trim() || query.attributeKey.trim()))
const showEmpty = computed(
  () => Boolean(props.service) && !loading.value && rows.value.length === 0 && !error.value
)
const emptyDescription = computed(() =>
  hasFilter.value ? texts.value.emptyFiltered : texts.value.empty
)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / Math.max(1, query.pageSize))))
const pagerItems = computed<number[]>(() => {
  const count = pageCount.value
  const current = Math.min(Math.max(1, query.pageNo), count)
  const window = 5
  const start = Math.max(1, Math.min(current - Math.floor(window / 2), count - window + 1))
  return Array.from({ length: Math.min(window, count) }, (_, index) => start + index)
})
const workerState = computed(() => {
  const value = props.workerStatus as unknown
  if (value && typeof value === 'object' && 'value' in (value as object)) {
    return (value as { value: DeviceCollectionMode | 'connecting' | 'retrying' | 'stopped' | 'failed' }).value
  }
  return value as DeviceCollectionMode | 'connecting' | 'retrying' | 'stopped' | 'failed' | undefined
})
const workerLabel = computed(() => {
  switch (workerState.value) {
    case 'connecting':
      return texts.value.workerConnecting
    case 'retrying':
      return texts.value.workerRetrying
    case 'stopped':
      return texts.value.workerStopped
    case 'failed':
      return texts.value.workerFailed
    case 'history':
      return texts.value.workerHistory
    case 'live':
      return texts.value.workerLive
    default:
      return ''
  }
})

const text = (value: unknown): string => (value === undefined || value === null ? '' : String(value))
const rowKey = (row: IotDeviceDataRecord, index: number): string => `${text(row.id) || 'row'}-${index}`
const rowIndex = (index: number): number => (query.pageNo - 1) * query.pageSize + index + 1

async function load(): Promise<void> {
  const service = props.service
  if (!service) {
    rows.value = []
    total.value = 0
    error.value = ''
    loading.value = false
    return
  }
  const token = ++requestToken
  loading.value = true
  error.value = ''
  try {
    const data = await service.getIotDeviceDataPage({
      pageNo: query.pageNo,
      pageSize: query.pageSize,
      deviceId: query.deviceId.trim() || undefined,
      attributeKey: query.attributeKey.trim() || undefined
    })
    if (token !== requestToken) return
    rows.value = data.list
    total.value = Number(data.total) || 0
    if (rows.value.length === 0 && query.pageNo > 1) {
      query.pageNo = Math.max(1, Math.ceil(total.value / query.pageSize))
      void load()
    }
  } catch (cause) {
    if (token !== requestToken) return
    rows.value = []
    total.value = 0
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    if (token === requestToken) loading.value = false
  }
}

function handleQuery(): void {
  query.pageNo = 1
  void load()
}

function handleSizeChange(): void {
  query.pageNo = 1
  void load()
}

function goTo(page: number): void {
  const next = Math.min(Math.max(1, page), pageCount.value)
  if (next === query.pageNo) return
  query.pageNo = next
  void load()
}

function resetQuery(): void {
  query.deviceId = ''
  query.attributeKey = ''
  query.pageNo = 1
  void load()
}

function openDetail(row: IotDeviceDataRecord): void {
  detail.value = row
  detailId.value = String(row.id)
  detailVisible.value = true
  const service = props.service
  if (!service) return
  service
    .getIotDeviceData(row.id)
    .then((record) => {
      if (detailVisible.value && detailId.value === String(record.id)) detail.value = record
    })
    .catch(() => {
      // 详情读不到时保留列表里那一条，不把已打开的弹窗卡在半空。
    })
}

function closeDetail(): void {
  detailVisible.value = false
  detailId.value = ''
}

/** 采集回调可能短时间连发多批：合并成一次刷新，避免翻页请求互相覆盖。 */
function scheduleRefresh(): void {
  if (refreshTimer) return
  refreshTimer = setTimeout(() => {
    refreshTimer = undefined
    void load()
  }, 200)
}

function resubscribe(): void {
  unsubscribe?.()
  unsubscribe = props.service?.subscribe?.(scheduleRefresh)
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && detailVisible.value) closeDetail()
}

watch(
  () => props.service,
  () => {
    query.pageNo = 1
    void load()
    resubscribe()
  }
)

onMounted(() => {
  void load()
  resubscribe()
  window.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  unsubscribe?.()
  unsubscribe = undefined
  if (refreshTimer) {
    clearTimeout(refreshTimer)
    refreshTimer = undefined
  }
  window.removeEventListener('keydown', onKeydown)
})
</script>
