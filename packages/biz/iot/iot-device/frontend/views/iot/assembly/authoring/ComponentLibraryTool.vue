<!--
  组件库的入口按钮 + 抽屉。

  以前这个按钮画在 `iot-device` 的 `DeviceWorkspace` 里，`iot-assembly` 只是提供抽屉组件：
  于是「产品与设备」编译期就绑死了装配包，装配包卸掉后按钮还在、点开是空抽屉。
  现在整块（按钮 + 抽屉 + 打开状态）归装配包自己，由它注册进工作台工具栏：
  装上去才有入口，卸掉连同按钮一起消失，`iot-device` 一个 import 都不需要。

  按钮保持图标 + `aria-label`：产品栏头部已经有两个文字按钮（新增产品、新增设备），
  第三个再写文字会把头部挤成两行。
-->
<template>
  <UiTooltip :content="t('iotSetup.componentLibrary')" placement="bottom">
    <UiButton
      class="workspace-library"
      :icon="'ep:box'"
      circle
      size="small"
      :aria-label="t('iotSetup.componentLibrary')"
      @click="visible = true"
    />
  </UiTooltip>
  <ComponentLibraryDrawer v-model="visible" />
</template>

<script setup lang="ts">
import { UiTooltip, UiButton } from '@zjarlin/ui-overlay'
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import ComponentLibraryDrawer from './ComponentLibraryDrawer.vue'

defineOptions({ name: 'ComponentLibraryTool' })

const { t } = useI18n()
const visible = ref(false)
</script>
