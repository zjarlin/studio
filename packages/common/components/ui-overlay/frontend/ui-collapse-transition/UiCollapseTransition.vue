<script setup lang="ts">
import { useUiSkinComponent } from '../ui-skin'

defineOptions({ name: 'UiCollapseTransition', inheritAttrs: false })
const { component, surface, exposed } = useUiSkinComponent('CollapseTransition')
defineExpose(exposed)
</script>

<template>
  <component :is="component" ref="surface" v-bind="$attrs">
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps || {}" />
    </template>
  </component>
</template>
