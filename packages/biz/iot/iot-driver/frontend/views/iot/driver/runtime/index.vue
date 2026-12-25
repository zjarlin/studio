<script setup lang="ts">
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { UiButton, UiTag, UiAlert, UiInput, UiSelect, UiOption, UiEmpty } from '@zjarlin/ui-overlay'
import { computed, onMounted, reactive, ref } from 'vue'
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
  filterRuntimeDrivers,
  sortRuntimeDrivers,
  summarizeRuntimeDrivers,
  type DriverRuntimeFilters
} from './driver-runtime-view.ts'
defineOptions({ name: 'IotDriverRuntime' })
/**
 * 驱动运行时 —— 对齐网格。
 *
 * 卡片来自后端把内置注册表与持久化声明合并后的结果，页面不 import 协议表，
 * 也不缓存第二份运行期状态。卡片只描述**声明与装载状态**，不显示连接健康：
 * VO 里没有心跳字段，用「已启用」冒充在线会让现场误判。
 *
 * 布局曾是「瀑布」：每列整体下沉 16px 阶梯、卡片各自等高。现场看到的是
 * 「同一行几个块没对齐」—— 阶梯是**列**的偏移，不是卡片的，读起来像没排版。
 * 现在改成等高网格：同一行的卡片上沿、下沿都对齐，卡片内底部操作条由
 * `DriverTile` 的 `mt-auto` 顶到卡片底边，行与行之间仍是整齐的 12px。
 * 族由协议名前缀推导，图标与筛选条共用同一份映射，见 `driver-icons.ts`。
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
  void load()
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
      <UiButton
        v-if="canManage"
        v-meta="{ permission: 'iot:driver:manage' }"
        type="primary"
        :disabled="loading"
        @click="drawerRef?.open('create')"
      >
        <Icon class="mr-5px" icon="ep:plus" />新建运行期驱动
      </UiButton>
    </div>
    <div class="mb-12px flex flex-wrap items-center gap-12px text-12px">
      <UiTag effect="plain">内置 {{ summary.builtin }}</UiTag>
      <UiTag effect="plain">运行期 {{ summary.runtime }}</UiTag>
      <UiTag type="success" effect="plain">已启用 {{ summary.enabled }}</UiTag>
      <UiTag :type="summary.invalid > 0 ? 'danger' : 'info'" effect="plain">
        声明异常 {{ summary.invalid }}
      </UiTag>
    </div>
    <UiAlert
      v-if="!canManage"
      type="info"
      :closable="false"
      show-icon
      class="mb-12px"
      title="当前账号只有只读权限。创建、校验、启停与删除需要 iot:driver:manage。"
    />
    <UiAlert
      v-if="loadError"
      type="error"
      :closable="false"
      show-icon
      class="mb-12px"
      :title="loadError"
    >
      <template #default>
        <UiButton link type="primary" @click="load">重新加载</UiButton>
      </template>
    </UiAlert>
    <div class="flex flex-wrap items-end gap-12px">
      <UiInput
        v-model="filters.keyword"
        class="!w-260px"
        clearable
        placeholder="按协议或名称筛选"
      />
      <UiSelect v-model="filters.origin" class="!w-150px" placeholder="来源">
        <UiOption label="全部来源" value="all" />
        <UiOption label="内置" value="builtin" />
        <UiOption label="运行期" value="runtime" />
      </UiSelect>
      <UiSelect v-model="filters.status" class="!w-150px" placeholder="状态">
        <UiOption label="全部状态" value="all" />
        <UiOption label="已启用" value="enabled" />
        <UiOption label="已停用" value="disabled" />
        <UiOption label="声明异常" value="invalid" />
      </UiSelect>
      <UiButton @click="resetFilters">重置筛选</UiButton>
      <UiButton :loading="loading" @click="load">刷新</UiButton>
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
      <UiEmpty
        v-if="!loading && visibleRows.length === 0"
        description="没有匹配的驱动声明"
        :image-size="48"
      />
      <div v-else class="driver-wall">
        <DriverTile
          v-for="row in visibleRows"
          :key="row.id"
          :row="row"
          :invalid="isInvalid(row)"
        >
            <template #actions>
              <UiButton
                v-if="canManage"
                v-meta="{ permission: 'iot:driver:manage' }"
                link
                type="primary"
                :disabled="busyId !== ''"
                @click="drawerRef?.open('update', row)"
              >
                编辑
              </UiButton>
              <UiButton
                v-if="canManage && row.enabled"
                v-meta="{ permission: 'iot:driver:manage' }"
                link
                type="warning"
                :loading="busyId === row.id"
                :disabled="busyId !== '' && busyId !== row.id"
                @click="toggleEnabled(row)"
              >
                停用
              </UiButton>
              <UiButton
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
              </UiButton>
              <UiButton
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
              </UiButton>
            </template>
        </DriverTile>
      </div>
    </div>
  </ContentWrap>
  <DriverSourceDrawer ref="drawerRef" :can-manage="canManage" @success="load" />
</template>
<style scoped>
/**
 * 等高网格：一行几张卡片上沿对齐、下沿对齐。
 *
 * `auto-fill` + `minmax(360px, 1fr)` 自己算列数，窗口宽度变化时不再需要
 * JS 维护断点表；`align-items: stretch` 让同一行的卡片等高，卡片内部
 * 靠 `DriverTile` 的 `mt-auto` 把底部操作条压到同一条线上。
 * 列宽下限与 README §8.11 记录的一致，改这里要同步那条说明。
 */
.driver-wall {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
  align-items: stretch;
  gap: 12px;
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
