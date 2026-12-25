<script setup lang="ts">
import { UiTooltip, UiTag } from '@zjarlin/ui-overlay'
import { computed } from 'vue'
import { formatTime } from '@zjarlin/ui-foundation/time/format-time'
import type { RuntimeDriverVO } from '../../../../../shared/index.ts'
import {
  capabilitiesOf,
  driverStatusOf,
  originLabelOf,
  parameterCountOf,
  shortHashOf,
  transportLabelOf,
  versionLabelOf
} from './driver-runtime-view.ts'
import { driverFamilyOf } from './driver-icons.ts'
import DriverIcon from './DriverIcon.vue'

/**
 * 瀑布阵列里的一张驱动卡。
 *
 * 卡片只描述**声明层**：来源、传输、能力、连接声明、版本与状态。
 * 没有「在线 / 离线」—— VO 里没有这个字段，用启用状态冒充在线会让现场误判。
 *
 * 操作按钮不在这里：`v-meta` 的按钮必须写在页面文件里，采集器才会把它们
 * 归到「驱动运行时」这一页（子组件里的按钮没有所属页面，会被当成组件内部实现丢弃）。
 * 所以卡片开一个 `#actions` 插槽，由页面按行传入按钮。
 */
const props = defineProps<{ row: RuntimeDriverVO; invalid: boolean }>()

const family = computed(() => driverFamilyOf(props.row.protocol))
const status = computed(() => driverStatusOf(props.row))
const capabilities = computed(() => capabilitiesOf(props.row))
const capabilitiesLabel = computed(() => capabilities.value.join('、'))

/** 连接声明摘要：端口 / 字节序是协议级默认值，参数与握手是这份声明的能力。 */
const connectionMetaOf = computed(() => {
  const descriptor = props.row.descriptor
  if (descriptor === undefined) {
    return ''
  }
  const parts = [`${parameterCountOf(props.row)} 项参数`]
  if (descriptor.supportsAuth) {
    parts.push('认证')
  }
  if (descriptor.connectionHandshake) {
    parts.push('握手')
  }
  return parts.join(' · ')
})

const updateLabel = computed(() =>
  props.row.updateTime === undefined ? '' : formatTime(props.row.updateTime, 'yyyy-MM-dd HH:mm')
)
</script>

<template>
  <article
    class="driver-tile flex h-full flex-col overflow-hidden rounded-10px border border-solid border-[var(--el-border-color-light)] bg-[var(--el-bg-color)]"
    :class="{ 'driver-tile--invalid': invalid }"
    :aria-label="`${row.protocol}（${originLabelOf(row.origin)}，${status.label}）`"
  >
    <header class="flex items-start gap-10px px-12px pt-12px">
      <DriverIcon :family="family" :size="44" />
      <div class="min-w-0 flex-1">
        <div class="truncate text-14px font-600 leading-20px" :title="row.protocol">
          {{ row.protocol }}
        </div>
        <div
          class="mt-1px truncate text-12px leading-18px text-[var(--el-text-color-secondary)]"
          :title="row.name"
        >
          {{ row.name }}
        </div>
        <div class="mt-5px flex flex-wrap items-center gap-4px">
          <UiTag size="small" effect="plain" :type="row.origin === 'builtin' ? 'info' : 'primary'">
            {{ originLabelOf(row.origin) }}
          </UiTag>
          <UiTag size="small" effect="plain">{{ transportLabelOf(row.transportKind) }}</UiTag>
          <span class="text-11px text-[var(--el-text-color-placeholder)]">{{ family.short }}</span>
        </div>
      </div>
      <UiTooltip :content="status.detail" placement="top">
        <UiTag size="small" :type="status.type" effect="plain" class="shrink-0">
          {{ status.label }}
        </UiTag>
      </UiTooltip>
    </header>

    <p
      v-if="invalid"
      class="mx-12px mt-8px mb-0 rounded-6px bg-[var(--el-color-danger-light-9)] px-8px py-6px text-12px leading-18px text-[var(--el-color-danger)]"
    >
      {{ row.validationError }}
    </p>

    <dl
      class="mx-12px mt-10px mb-0 grid flex-1 grid-cols-[40px_minmax(0,1fr)] content-start items-baseline gap-x-8px gap-y-5px border-t border-t-solid border-t-[var(--el-border-color-lighter)] pt-9px text-12px leading-18px"
    >
      <dt class="text-[var(--el-text-color-placeholder)]">能力</dt>
      <dd class="m-0 flex flex-wrap items-center gap-4px">
        <UiTag v-for="label in capabilities" :key="label" size="small" effect="plain">
          {{ label }}
        </UiTag>
        <span v-if="row.capabilities" class="text-[var(--el-text-color-secondary)]">
          单帧 {{ row.capabilities.maxBytesPerRequest }} 字节
        </span>
      </dd>

      <dt class="text-[var(--el-text-color-placeholder)]">连接</dt>
      <dd v-if="row.descriptor" class="m-0">
        <div class="truncate" :title="`端口 ${row.descriptor.defaultPort ?? '—'} · 字节序 ${row.descriptor.defaultDataFormat}`">
          端口 {{ row.descriptor.defaultPort ?? '—' }} · 字节序 {{ row.descriptor.defaultDataFormat }}
        </div>
        <div class="truncate text-[var(--el-text-color-secondary)]">{{ connectionMetaOf }}</div>
      </dd>
      <dd v-else class="m-0 text-[var(--el-color-danger)]">声明未解析，修复源码后重新保存</dd>

      <!-- 内置行不写「版本 = 内置」：来源标签已经说了这件事，再占一行只是把卡片撑高。 -->
      <template v-if="row.origin === 'runtime'">
        <dt class="text-[var(--el-text-color-placeholder)]">版本</dt>
        <dd class="m-0 flex min-w-0 items-center gap-6px">
          <span class="shrink-0">{{ versionLabelOf(row) }}</span>
          <UiTooltip v-if="row.hash" :content="row.hash" placement="top">
            <span class="shrink-0 cursor-help font-mono text-11px text-[var(--el-text-color-secondary)]">
              {{ shortHashOf(row) }}
            </span>
          </UiTooltip>
          <span v-if="updateLabel" class="truncate text-11px text-[var(--el-text-color-placeholder)]">
            {{ updateLabel }}
          </span>
        </dd>
      </template>
    </dl>

    <footer
      class="mx-12px mt-9px flex min-h-28px flex-wrap items-center justify-between gap-6px border-t border-t-solid border-t-[var(--el-border-color-lighter)] py-6px"
    >
      <span class="truncate text-11px text-[var(--el-text-color-placeholder)]">
        {{ row.origin === 'builtin' ? '内置实现，随驱动库升级' : '持久化声明，由采集 worker 装载' }}
      </span>
      <div class="flex items-center gap-2px">
        <span v-if="row.origin === 'builtin'" class="text-12px text-[var(--el-text-color-secondary)]">只读</span>
        <slot v-else name="actions" />
      </div>
    </footer>
  </article>
</template>

<style scoped>
.driver-tile {
  /* 瀑布阵列靠列高自然错落；卡片自身只负责「不被拆到两列」。 */
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}

.driver-tile:hover {
  border-color: var(--el-color-primary-light-5);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.06);
}

.driver-tile--invalid {
  border-color: var(--el-color-danger-light-5);
}
</style>
