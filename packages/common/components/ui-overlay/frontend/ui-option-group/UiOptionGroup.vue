<script setup lang="ts">
import { useUiSkinComponent } from '../ui-skin'

defineOptions({ name: 'UiOptionGroup', inheritAttrs: false })
const props = defineProps<{ label?: string | number; disabled?: boolean }>()
const { component, surface, exposed } = useUiSkinComponent('OptionGroup')
defineExpose(exposed)
</script>

<template>
  <component :is="component" ref="surface" v-bind="{ ...$attrs, ...props }">
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </component>
</template>
