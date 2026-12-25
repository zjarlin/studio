<script setup lang="ts">
import { useDesign } from '@zjarlin/ui-foundation/style/design'
import UiBacktop from '../ui-backtop/UiBacktop.vue'

defineOptions({ name: 'Backtop' })

const { getPrefixCls, variables } = useDesign()
const prefixCls = getPrefixCls('backtop')
</script>

<template>
  <UiBacktop
    :class="`${prefixCls}-backtop`"
    :target="`.${variables.namespace}-layout-content-scrollbar .${variables.elNamespace}-scrollbar__wrap`"
  />
</template>
