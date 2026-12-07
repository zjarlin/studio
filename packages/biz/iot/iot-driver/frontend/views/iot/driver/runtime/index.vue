<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { usePermission } from '@ui-kit/host'
import { formatTime } from '@zjarlin/ui-foundation/time/format-time'
import {
  RuntimeDriverService,
  type RuntimeDriverVO
} from '../../../../../shared/index.ts'
import DriverSourceDrawer from './DriverSourceDrawer.vue'
import {
  capabilitiesOf,
  canDeleteDriver,
  canEnableDriver,
  driverStatusOf,
  filterRuntimeDrivers,
  originLabelOf,
  parameterCountOf,
  shortHashOf,
  summarizeRuntimeDrivers,
  transportLabelOf,
  versionLabelOf,
  type DriverRuntimeFilters
} from './driver-runtime-view.ts'

defineOptions({ name: 'IotDriverRuntime' })

/**
 * 驱动运行时矩阵。
 *
 * 这一页是**声明与装载状态**的作者面：行来自后端把内置注册表与持久化声明
 * 合并后的结果，页面不 import 协议表，也不缓存第二份状态。矩阵不显示
 * 连接健康或采集心跳 —— 那些字段不在 VO 里，用启用状态冒充在线会让现场误判。
 */
const service = useService(RuntimeDriverService)
const message = useMessage()
const { hasPermi } = usePermission()
const canManage = hasPermi(['iot:driver:manage'])

const loading = ref(false)
const loadError = ref('')
const rows = ref<RuntimeDriverVO[]>([])
const filters = reactive<DriverRuntimeFilters>({
  keyword: '',
  origin: 'all',
  status: 'all'
})

const visibleRows = computed(() => filterRuntimeDrivers(rows.value, filters))
const summary = computed(() => summarizeRuntimeDrivers(rows.value))
const drawerRef = ref<{ open: (mode: 'create' | 'update', row?: RuntimeDriverVO) => Promise<void> }>()
const busyId = ref('')

function errorMessageOf(error: unknown): string {
  return error instanceof Error && error.message.trim() !== '' ? error.message : '请求失败，请稍后重试'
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

onMounted(load)
</script>

<template>
  <ContentWrap v-meta="{ parentName: '物联网', name: '驱动运行时' }">
    <div class="mb-12px flex flex-wrap items-start justify-between gap-12px">
      <div>
        <div class="text-16px font-500">驱动运行时</div>
        <div class="mt-4px max-w-860px text-12px leading-20px text-[var(--el-text-color-secondary)]">
          内置驱动来自已注册的 TS 实现；运行期驱动来自持久化声明。矩阵只描述声明与装载状态，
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

    <div class="mb-12px flex flex-wrap items-end gap-12px">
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
  </ContentWrap>

  <ContentWrap>
    <ElTable v-loading="loading" :data="visibleRows" row-key="id" stripe>
      <ElTableColumn label="协议" min-width="170">
        <template #default="{ row }">
          <div class="font-500">{{ row.protocol }}</div>
          <div class="mt-2px text-12px text-[var(--el-text-color-secondary)]">{{ row.name }}</div>
        </template>
      </ElTableColumn>
      <ElTableColumn label="来源" width="100">
        <template #default="{ row }">
          <ElTag :type="row.origin === 'builtin' ? 'info' : 'primary'" effect="plain">
            {{ originLabelOf(row.origin) }}
          </ElTag>
        </template>
      </ElTableColumn>
      <ElTableColumn label="传输" width="90">
        <template #default="{ row }">{{ transportLabelOf(row.transportKind) }}</template>
      </ElTableColumn>
      <ElTableColumn label="能力" min-width="150">
        <template #default="{ row }">
          <template v-if="row.capabilities">
            <ElTag
              v-for="label in capabilitiesOf(row)"
              :key="label"
              size="small"
              class="mr-4px mb-2px"
              effect="plain"
            >
              {{ label }}
            </ElTag>
            <div class="mt-2px text-12px text-[var(--el-text-color-secondary)]">
              单帧 {{ row.capabilities.maxBytesPerRequest }} 字节
            </div>
          </template>
          <span v-else class="text-[var(--el-text-color-secondary)]">—</span>
        </template>
      </ElTableColumn>
      <ElTableColumn label="连接声明" min-width="150">
        <template #default="{ row }">
          <template v-if="row.descriptor">
            <div>端口 {{ row.descriptor.defaultPort ?? '—' }} · 字节序 {{ row.descriptor.defaultDataFormat }}</div>
            <div class="mt-2px text-12px text-[var(--el-text-color-secondary)]">
              {{ parameterCountOf(row) }} 项参数
              <template v-if="row.descriptor.supportsAuth"> · 认证</template>
              <template v-if="row.descriptor.connectionHandshake"> · 握手</template>
            </div>
          </template>
          <span v-else class="text-[var(--el-text-color-secondary)]">声明未解析，修复源码后重新保存</span>
        </template>
      </ElTableColumn>
      <ElTableColumn label="版本" width="90">
        <template #default="{ row }">{{ versionLabelOf(row) }}</template>
      </ElTableColumn>
      <ElTableColumn label="哈希" width="110">
        <template #default="{ row }">
          <ElTooltip v-if="row.hash" :content="row.hash" placement="top">
            <span class="font-mono text-12px">{{ shortHashOf(row) }}</span>
          </ElTooltip>
          <span v-else>—</span>
        </template>
      </ElTableColumn>
      <ElTableColumn label="状态" width="110">
        <template #default="{ row }">
          <ElTooltip :content="driverStatusOf(row).detail" placement="top">
            <ElTag :type="driverStatusOf(row).type" effect="plain">{{ driverStatusOf(row).label }}</ElTag>
          </ElTooltip>
        </template>
      </ElTableColumn>
      <ElTableColumn label="更新时间" width="160">
        <template #default="{ row }">
          {{ row.updateTime ? formatTime(row.updateTime, 'yyyy-MM-dd HH:mm:ss') : '—' }}
        </template>
      </ElTableColumn>
      <ElTableColumn label="操作" width="280" fixed="right">
        <template #default="{ row }">
          <template v-if="row.origin === 'builtin'">
            <span class="text-12px text-[var(--el-text-color-secondary)]">只读</span>
          </template>
          <template v-else>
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
        </template>
      </ElTableColumn>
      <template #empty>
        <ElEmpty description="没有匹配的驱动声明" :image-size="48" />
      </template>
    </ElTable>
  </ContentWrap>

  <DriverSourceDrawer ref="drawerRef" :can-manage="canManage" @success="load" />
</template>
