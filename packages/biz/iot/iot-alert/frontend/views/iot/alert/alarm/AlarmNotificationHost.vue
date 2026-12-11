<script lang="ts" setup>
import { appConfig } from '@zjarlin/config-center/host'
import { useAlarmSocket } from './useAlarmSocket'

/**
 * 告警实时提醒的挂载点（浏览器与桌面共用同一份实现）。
 *
 * 收到 `iot.fault-alarm.created / updated / recovered` 时在右上角弹一条通知：
 * 不额外造页面，用户点开告警中心自己查详情即可。
 *
 * 「运行态展示页不挂这个组件」是宿主的装配决定（`Layout` 在沉浸展示态只渲染内容区），
 * 包内不读路由，也不重复一份展示态判定。
 */
defineOptions({ name: 'AlarmNotificationHost' })

useAlarmSocket({ apiBase: appConfig.apiBase })
</script>

<template>
  <!-- 无可见 DOM：连接与通知由 useAlarmSocket 负责。 -->
  <span class="hidden" aria-hidden="true" />
</template>
