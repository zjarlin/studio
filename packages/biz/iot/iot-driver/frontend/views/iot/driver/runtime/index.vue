<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { usePermission } from '@zjarlin/ui-ports/host'
import { RuntimeDriverService, type RuntimeDriverVO } from '../../../../../shared/index.ts'
import DriverSourceDrawer from './DriverSourceDrawer.vue'
import DriverIcon from './DriverIcon.vue'
import DriverTile from './DriverTile.vue'
import { familyCountsOf, type DriverFamilyKey } from './driver-icons.ts'
import {
  canDeleteDriver,
  canEnableDriver,
  distributeRuntimeDrivers,
  filterRuntimeDrivers,
  sortRuntimeDrivers,
  summarizeRuntimeDrivers,
  type DriverRuntimeFilters
} from './driver-runtime-view.ts'

defineOptions({ name: 'IotDriverRuntime' })

/**
 * 驱动运行时 —— 瀑布阵列。
 *
 * 卡片来自后端把内置注册表与持久化声明合并后的结果，页面不 import 协议表，
 * 也不缓存第二份运行期状态。卡片只描述**声明与装载状态**，不显示连接健康：
 * VO 里没有心跳字段，用「已启用」冒充在线会让现场误判。
 *
 * 布局是瀑布式多列：卡片高度随内容（是否声明异常、是否带源码版本）自然不等，
 * 列与列之间错落，比等高表格更容易扫到「哪一族、哪一条」。族由协议名前缀推导，
 * 图标与筛选条共用同一份映射，见 `driver-icons.ts`。
 */
const service = useService(RuntimeDriverService)
const message = useMessage()
const { hasPermi } = usePermission()
const canManage = hasPermi(['iot:driver:manage'])

const loading = ref(false)
const loadError = ref('')
const rows = ref<RuntimeDriverVO[]>([])
const filters = reactive<Required<DriverRuntimeFilters>>({
  keyword: '',
  origin: 'all',
  status: 'all',
  family: 'all'
})

const visibleRows = computed(() => sortRuntimeDrivers(filterRuntimeDrivers(rows.value, filters)))
const summary = computed(() => summarizeRuntimeDrivers(rows.value))
const families = computed(() => familyCountsOf(rows.value.map((row) => row.protocol)))

/**
 * 瀑布列数：与 CSS 断点一一对应，但列数的真源在这里 —— 卡片要按列分桶，
 * 只写 CSS `column-count` 的话，分桶无从得知，列与列的阶梯也就落不下来。
 */
const COLUMN_BREAKPOINTS = [
  { query: '(min-width: 1440px)', columns: 4 },
  { query: '(min-width: 1120px)', columns: 3 },
  { query: '(min-width: 720px)', columns: 2 }
] as const

const columnCount = ref(1)
const mediaQueries: MediaQueryList[] = []

function syncColumns() {
  columnCount.value =
    COLUMN_BREAKPOINTS.find((entry) => window.matchMedia(entry.query).matches)?.columns ?? 1
}

const columns = computed(() => distributeRuntimeDrivers(visibleRows.value, columnCount.value))
const drawerRef = ref<{ open: (mode: 'create' | 'update', row?: RuntimeDriverVO) => Promise<void> }>()
const busyId = ref('')

function errorMessageOf(error: unknown): string {
  return error instanceof Error && error.message.trim() !== '' ? error.message : '请求失败，请稍后重试'
}

function isInvalid(row: RuntimeDriverVO): boolean {
  return row.validationError !== undefined && row.validationError !== ''
}

/** 再点一次当前族就回到全部：筛选条不需要单独的「清空族」按钮。 */
function toggleFamily(key: DriverFamilyKey) {
  filters.family = filters.family === key ? 'all' : key
}

async function load() {
  loading.value = true
  loadError.value = ''
  try {
    rows.value = await service.list()
  } catch (error) {
    loadError.value = errorMessageOf(error)
  } finally {
    loading.value = false
  }
}

function resetFilters() {
  filters.keyword = ''
  filters.origin = 'all'
  filters.status = 'all'
  filters.family = 'all'
}

async function toggleEnabled(row: RuntimeDriverVO) {
  if (busyId.value !== '' || row.origin !== 'runtime') {
    return
  }
  if (!row.enabled && !canEnableDriver(row)) {
    message.error('声明异常或已被停用，不能启用')
    return
  }
  busyId.value = row.id
  try {
    if (row.enabled) {
      await service.disable(row.id)
      message.success(`${row.protocol} 已停用`)
    } else {
      await message.confirm(
        `启用后，${row.protocol} 的源码会在采集 worker 的主进程里执行，能访问宿主全局对象与网络。` +
          '请确认这份源码来自你信任的作者。',
        '启用运行期驱动'
      )
      await service.enable(row.id)
      message.success(`${row.protocol} 已启用；采集 worker 下次装载时生效`)
    }
    await load()
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') {
      message.error(errorMessageOf(error))
    }
  } finally {
    busyId.value = ''
  }
}

async function remove(row: RuntimeDriverVO) {
  if (busyId.value !== '' || !canDeleteDriver(row)) {
    return
  }
  busyId.value = row.id
  try {
    await message.delConfirm(
      `删除 ${row.protocol} 的草稿后无法恢复；已启用采集连接不受影响，但重新创建前无法再次启用。`,
      '删除运行期驱动'
    )
    await service.remove(row.id)
    message.success(`${row.protocol} 已删除`)
    await load()
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') {
      message.error(errorMessageOf(error))
    }
  } finally {
    busyId.value = ''
  }
}

onMounted(() => {
  syncColumns()
  for (const entry of COLUMN_BREAKPOINTS) {
    const media = window.matchMedia(entry.query)
    media.addEventListener('change', syncColumns)
    mediaQueries.push(media)
  }
  void load()
})

onBeforeUnmount(() => {
  for (const media of mediaQueries) {
    media.removeEventListener('change', syncColumns)
  }
  mediaQueries.length = 0
})
</script>

<template>
  <ContentWrap v-meta="{ parentName: '物联网', name: '驱动运行时' }">
    <div class="mb-12px flex flex-wrap items-start justify-between gap-12px">
      <div>
        <div class="text-16px font-500">驱动运行时</div>
        <div class="mt-4px max-w-860px text-12px leading-20px text-[var(--el-text-color-secondary)]">
          内置驱动来自已注册的 TS 实现；运行期驱动来自持久化声明。卡片只描述声明与装载状态，
          不表示设备当前在线。运行期源码在采集 worker 的主进程里执行，只启用你信任的源码。
        </div>
      </div>
      <ElButton
        v-if="canManage"
        v-meta="{ permission: 'iot:driver:manage' }"
        type="primary"
        :disabled="loading"
        @click="drawerRef?.open('create')"
      >
        <Icon class="mr-5px" icon="ep:plus" />新建运行期驱动
      </ElButton>
    </div>

    <div class="mb-12px flex flex-wrap items-center gap-12px text-12px">
      <ElTag effect="plain">内置 {{ summary.builtin }}</ElTag>
      <ElTag effect="plain">运行期 {{ summary.runtime }}</ElTag>
      <ElTag type="success" effect="plain">已启用 {{ summary.enabled }}</ElTag>
      <ElTag :type="summary.invalid > 0 ? 'danger' : 'info'" effect="plain">
        声明异常 {{ summary.invalid }}
      </ElTag>
    </div>

    <ElAlert
      v-if="!canManage"
      type="info"
      :closable="false"
      show-icon
      class="mb-12px"
      title="当前账号只有只读权限。创建、校验、启停与删除需要 iot:driver:manage。"
    />

    <ElAlert
      v-if="loadError"
      type="error"
      :closable="false"
      show-icon
      class="mb-12px"
      :title="loadError"
    >
      <template #default>
        <ElButton link type="primary" @click="load">重新加载</ElButton>
      </template>
    </ElAlert>

    <div class="flex flex-wrap items-end gap-12px">
      <ElInput
        v-model="filters.keyword"
        class="!w-260px"
        clearable
        placeholder="按协议或名称筛选"
      />
      <ElSelect v-model="filters.origin" class="!w-150px" placeholder="来源">
        <ElOption label="全部来源" value="all" />
        <ElOption label="内置" value="builtin" />
        <ElOption label="运行期" value="runtime" />
      </ElSelect>
      <ElSelect v-model="filters.status" class="!w-150px" placeholder="状态">
        <ElOption label="全部状态" value="all" />
        <ElOption label="已启用" value="enabled" />
        <ElOption label="已停用" value="disabled" />
        <ElOption label="声明异常" value="invalid" />
      </ElSelect>
      <ElButton @click="resetFilters">重置筛选</ElButton>
      <ElButton :loading="loading" @click="load">刷新</ElButton>
    </div>

    <div class="mt-10px flex flex-wrap items-center gap-6px" role="group" aria-label="按驱动族筛选">
      <button
        type="button"
        class="driver-family-chip"
        :class="{ 'driver-family-chip--active': filters.family === 'all' }"
        :aria-pressed="filters.family === 'all'"
        @click="filters.family = 'all'"
      >
        <Icon icon="ep:collection" :size="14" />
        <span>全部</span>
        <span class="driver-family-chip__count">{{ rows.length }}</span>
      </button>
      <button
        v-for="entry in families"
        :key="entry.family.key"
        type="button"
        class="driver-family-chip"
        :class="{ 'driver-family-chip--active': filters.family === entry.family.key }"
        :aria-pressed="filters.family === entry.family.key"
        :title="`只看 ${entry.family.label}`"
        @click="toggleFamily(entry.family.key)"
      >
        <DriverIcon :family="entry.family" :size="20" />
        <span>{{ entry.family.label }}</span>
        <span class="driver-family-chip__count">{{ entry.count }}</span>
      </button>
    </div>
  </ContentWrap>

  <ContentWrap>
    <div v-loading="loading" class="min-h-180px">
      <ElEmpty
        v-if="!loading && visibleRows.length === 0"
        description="没有匹配的驱动声明"
        :image-size="48"
      />
      <div v-else class="driver-wall">
        <div
          v-for="(column, columnIndex) in columns"
          :key="columnIndex"
          class="driver-wall__column"
          :style="{ '--cascade': `${columnIndex * 16}px` }"
        >
          <DriverTile
            v-for="row in column"
            :key="row.id"
            :row="row"
            :invalid="isInvalid(row)"
          >
            <template #actions>
              <ElButton
                v-if="canManage"
                v-meta="{ permission: 'iot:driver:manage' }"
                link
                type="primary"
                :disabled="busyId !== ''"
                @click="drawerRef?.open('update', row)"
              >
                编辑
              </ElButton>
              <ElButton
                v-if="canManage && row.enabled"
                v-meta="{ permission: 'iot:driver:manage' }"
                link
                type="warning"
                :loading="busyId === row.id"
                :disabled="busyId !== '' && busyId !== row.id"
                @click="toggleEnabled(row)"
              >
                停用
              </ElButton>
              <ElButton
                v-else-if="canManage"
                v-meta="{ permission: 'iot:driver:manage' }"
                link
                type="success"
                :loading="busyId === row.id"
                :disabled="!canEnableDriver(row) || (busyId !== '' && busyId !== row.id)"
                :title="row.validationError ? '声明异常，修复后才能启用' : undefined"
                @click="toggleEnabled(row)"
              >
                启用
              </ElButton>
              <ElButton
                v-if="canManage"
                v-meta="{ permission: 'iot:driver:manage' }"
                link
                type="danger"
                :loading="busyId === row.id"
                :disabled="!canDeleteDriver(row) || (busyId !== '' && busyId !== row.id)"
                :title="row.enabled ? '先停用才能删除' : undefined"
                @click="remove(row)"
              >
                删除
              </ElButton>
            </template>
          </DriverTile>
        </div>
      </div>
    </div>
  </ContentWrap>

  <DriverSourceDrawer ref="drawerRef" :can-manage="canManage" @success="load" />
</template>

<style scoped>
/**
 * 瀑布阵列：每一列是一条独立的竖向流，列与列之间按 `--cascade` 阶梯错落。
 *
 * 不用 CSS `column-count`：它没法让某一列整体下沉，也拿不到「这一张属于第几列」；
 * 用 flex 列 + 轮流分桶后，列数、阶梯与列内间距都在一处控制，卡片高度不等时
 * 列的底边自然参差 —— 这才是「瀑布」而不是等高网格。
 */
.driver-wall {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.driver-wall__column {
  display: flex;
  flex: 1 1 0;
  min-width: 0;
  flex-direction: column;
  gap: 12px;
  padding-top: var(--cascade, 0);
}

.driver-family-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border: 1px solid var(--el-border-color);
  border-radius: 999px;
  background: var(--el-bg-color);
  color: var(--el-text-color-regular);
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
  transition: border-color 0.15s ease, color 0.15s ease, background-color 0.15s ease;
}

.driver-family-chip:hover {
  border-color: var(--el-color-primary-light-5);
  color: var(--el-color-primary);
}

.driver-family-chip--active {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
}

.driver-family-chip__count {
  font-size: 11px;
  opacity: 0.7;
  font-variant-numeric: tabular-nums;
}
</style>
