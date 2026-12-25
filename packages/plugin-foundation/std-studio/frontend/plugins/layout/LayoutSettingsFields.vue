<script setup lang="ts">
import { UiRadioGroup, UiRadioButton, UiSwitch } from '@zjarlin/ui-overlay'
import { computed } from 'vue'
import { MENU_MODES, type MenuMode } from './menuMode.ts'
import type { LayoutSettingsLabels } from './types.ts'

/**
 * 布局设置控件：菜单形态、导航显隐和页签行为。
 *
 * 只接收当前值和标签，不读取宿主设置对象；主应用与独立宿主各自保存偏好，
 * 但选项顺序、控件语义和布局规则都在这里只定义一次。
 */
const props = defineProps<{
  menuMode: MenuMode
  showLogo: boolean
  showBreadcrumb: boolean
  autoHideHeader?: boolean
  showTagsIcon: boolean
  uniqueOpened: boolean
  collapsed: boolean
  showTagsView: boolean
  compact?: boolean
  labels: LayoutSettingsLabels
}>()

const emit = defineEmits<{
  'update:menuMode': [value: MenuMode]
  'update:showLogo': [value: boolean]
  'update:showBreadcrumb': [value: boolean]
  'update:autoHideHeader': [value: boolean]
  'update:showTagsIcon': [value: boolean]
  'update:uniqueOpened': [value: boolean]
  'update:collapsed': [value: boolean]
  'update:showTagsView': [value: boolean]
  'update:compact': [value: boolean]
}>()

const updateMenuMode = (value: string | number | boolean | undefined) => {
  if (typeof value === 'string' && (MENU_MODES as readonly string[]).includes(value)) {
    emit('update:menuMode', value as MenuMode)
  }
}

const booleanRows = computed<{
  key: string
  label: string
  value: boolean
  update: (value: boolean) => void
}[]>(() => {
  const rows = [
    {
      key: 'showLogo',
      label: props.labels.showLogo,
      value: props.showLogo,
      update: (value: boolean) => emit('update:showLogo', value),
    },
    {
      key: 'showBreadcrumb',
      label: props.labels.showBreadcrumb,
      value: props.showBreadcrumb,
      update: (value: boolean) => emit('update:showBreadcrumb', value),
    },
    ...(props.autoHideHeader !== undefined && props.labels.autoHideHeader
      ? [{
          key: 'autoHideHeader',
          label: props.labels.autoHideHeader,
          value: props.autoHideHeader,
          update: (value: boolean) => emit('update:autoHideHeader', value),
        }]
      : []),
    {
      key: 'showTagsIcon',
      label: props.labels.showTagsIcon,
      value: props.showTagsIcon,
      update: (value: boolean) => emit('update:showTagsIcon', value),
    },
    {
      key: 'uniqueOpened',
      label: props.labels.uniqueOpened,
      value: props.uniqueOpened,
      update: (value: boolean) => emit('update:uniqueOpened', value),
    },
    {
      key: 'collapsed',
      label: props.labels.collapsed,
      value: props.collapsed,
      update: (value: boolean) => emit('update:collapsed', value),
    },
    {
      key: 'showTagsView',
      label: props.labels.showTagsView,
      value: props.showTagsView,
      update: (value: boolean) => emit('update:showTagsView', value),
    },
  ]
  if (props.compact !== undefined && props.labels.compact) {
    rows.push({
      key: 'compact',
      label: props.labels.compact,
      value: props.compact,
      update: (value: boolean) => emit('update:compact', value),
    })
  }
  return rows
})
</script>

<template>
  <section class="layout-settings-fields">
    <h3>{{ props.labels.section }}</h3>
    <div class="layout-settings-mode">
      <div class="layout-settings-mode__label">
        <slot name="menu-mode-label">{{ props.labels.menuMode }}</slot>
      </div>
      <UiRadioGroup
        :model-value="props.menuMode"
        class="settings-menu-mode"
        :aria-label="props.labels.menuMode"
        @update:model-value="updateMenuMode"
      >
        <UiRadioButton v-for="mode in MENU_MODES" :key="mode" :value="mode">
          {{ props.labels.menuModes[mode] }}
        </UiRadioButton>
      </UiRadioGroup>
    </div>
    <label v-for="row in booleanRows" :key="row.key" class="settings-row">
      <span>{{ row.label }}</span>
      <UiSwitch
        :model-value="row.value"
        :aria-label="row.label"
        @update:model-value="row.update(Boolean($event))"
      />
    </label>
  </section>
</template>
