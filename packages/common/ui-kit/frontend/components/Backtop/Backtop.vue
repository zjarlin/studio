<script setup lang="ts">
import { ElBacktop } from 'element-plus'
import { useDesign } from '../../utils/design'

defineOptions({ name: 'Backtop' })

const { getPrefixCls, variables } = useDesign()

const prefixCls = getPrefixCls('backtop')
</script>

<template>
  <ElBacktop
    :class="`${prefixCls}-backtop`"
    :target="`.${variables.namespace}-layout-content-scrollbar .${variables.elNamespace}-scrollbar__wrap`"
  />
</template>
