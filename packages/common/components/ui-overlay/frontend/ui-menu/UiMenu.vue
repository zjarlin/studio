<script setup lang="ts">
import { useUiSkinComponent } from '../ui-skin'

defineOptions({ name: 'UiMenu', inheritAttrs: false })
const props = defineProps<{
  mode?: 'horizontal' | 'vertical'
  defaultActive?: string
  defaultOpeneds?: string[]
  uniqueOpened?: boolean
  router?: boolean
  collapse?: boolean
  backgroundColor?: string
  textColor?: string
  activeTextColor?: string
  ellipsis?: boolean
  popperClass?: string
  popperOffset?: number
  closeOnClickOutside?: boolean
  collapseTransition?: boolean
  showTimeout?: number
  hideTimeout?: number
  onSelect?: (index: string) => void
}>()
const { component, surface, exposed } = useUiSkinComponent('Menu')
defineExpose(exposed)
</script>

<template>
  <component :is="component" ref="surface" v-bind="{ ...$attrs, ...props }">
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </component>
</template>
