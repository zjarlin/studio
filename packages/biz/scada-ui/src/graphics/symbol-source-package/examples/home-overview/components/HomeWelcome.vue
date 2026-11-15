<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from './AppIcon.vue'

const props = defineProps<{
  title: string
  subtitle: string
  station: string
  onlinePoints?: number
}>()

const pointText = computed(() =>
  typeof props.onlinePoints === 'number' ? `${props.onlinePoints} 个点位在线` : ''
)
</script>

<template>
  <section class="home-symbol__welcome" aria-label="欢迎">
    <div class="welcome-copy">
      <p class="welcome-eyebrow">{{ station }} / 运行总览</p>
      <h1 class="welcome-title">{{ title }}<span class="welcome-dot">.</span></h1>
      <p class="welcome-subtitle">{{ subtitle }}</p>
      <div class="welcome-status">
        <span class="status-check"><AppIcon name="check" :size="11" /></span>
        <span>系统已就绪</span>
        <template v-if="pointText">
          <i class="status-divider" />
          <span class="status-points">{{ pointText }}</span>
        </template>
      </div>
    </div>

    <div class="welcome-illustration" aria-hidden="true">
      <span class="orbit orbit-outer" />
      <span class="orbit orbit-inner" />
      <div class="glass-window">
        <span class="window-dot" /><span class="window-dot" /><span class="window-dot" />
        <i class="window-line" />
        <div class="window-panels"><i /><i /><i /></div>
        <i class="window-line short" />
      </div>
      <div class="float-badge"><AppIcon name="pulse" :size="17" /></div>
    </div>
  </section>
</template>

<style scoped>
.home-symbol__welcome {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  overflow: hidden;
  padding: 26px 30px;
  border: 1px solid #dfe9f7;
  border-radius: 14px;
  background:
    radial-gradient(120% 150% at 100% 0%, #e8f2ff 0%, rgba(232, 242, 255, 0) 58%),
    linear-gradient(115deg, #ffffff 0%, #f7fbff 100%);
  box-shadow: 0 12px 30px rgba(21, 51, 92, 0.06);
}

.home-symbol__welcome::before {
  content: '';
  position: absolute;
  inset: 0 auto 0 0;
  width: 4px;
  background: linear-gradient(180deg, #3b82f6, #22c1b4);
}

.welcome-copy {
  position: relative;
  z-index: 1;
  min-width: 0;
}

.welcome-eyebrow {
  margin: 0 0 10px;
  color: #7c8ba5;
  font-size: 11px;
  letter-spacing: 0.08em;
}

.welcome-title {
  margin: 0;
  color: #17233a;
  font-size: 26px;
  font-weight: 650;
  letter-spacing: 0.01em;
  line-height: 1.2;
}

.welcome-dot {
  color: #3b82f6;
  padding-left: 2px;
}

.welcome-subtitle {
  margin: 10px 0 0;
  max-width: 420px;
  color: #6b7a95;
  font-size: 12.5px;
  line-height: 1.7;
}

.welcome-status {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin-top: 16px;
  padding: 5px 9px 5px 5px;
  border: 1px solid #d7e7fb;
  border-radius: 999px;
  background: #f4f9ff;
  color: #2563eb;
  font-size: 11px;
}

.status-check {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #3b82f6;
  color: #fff;
}

.status-divider {
  width: 1px;
  height: 11px;
  background: #c7dbf6;
}

.status-points {
  color: #5b769c;
}

.welcome-illustration {
  position: relative;
  width: 188px;
  height: 138px;
  flex: none;
}

.orbit {
  position: absolute;
  border-radius: 50%;
}

.orbit-outer {
  inset: 4px 18px 4px 8px;
  border: 1px solid #c3dbfb;
  transform: rotate(-16deg);
}

.orbit-inner {
  inset: 20px 34px 20px 24px;
  border: 1px dashed #cfe2f8;
}

.glass-window {
  position: absolute;
  left: 20px;
  top: 26px;
  width: 148px;
  height: 92px;
  padding: 10px 11px;
  border: 1px solid #c9def8;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.92);
  box-shadow: 0 14px 28px rgba(30, 64, 175, 0.12);
  transform: rotate(-6deg);
}

.window-dot {
  display: inline-block;
  width: 4px;
  height: 4px;
  margin-right: 3px;
  border-radius: 50%;
  background: #a9c8ef;
  vertical-align: top;
}

.window-line {
  display: block;
  width: 84px;
  height: 5px;
  margin-top: 10px;
  border-radius: 3px;
  background: #e3edf9;
}

.window-line.short {
  width: 52px;
  margin-top: 7px;
}

.window-panels {
  display: flex;
  gap: 6px;
  margin-top: 9px;
}

.window-panels i {
  flex: 1;
  height: 22px;
  border: 1px solid #d7e7fa;
  border-radius: 4px;
  background: linear-gradient(180deg, #f2f8ff, #e9f2fe);
}

.float-badge {
  position: absolute;
  right: 6px;
  bottom: 8px;
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border: 4px solid #fff;
  border-radius: 12px;
  background: linear-gradient(145deg, #3b82f6, #2563eb);
  color: #fff;
  box-shadow: 0 8px 18px rgba(37, 99, 235, 0.28);
  transform: rotate(8deg);
}

@media (max-width: 480px) {
  .home-symbol__welcome {
    padding: 14px;
    min-height: 104px;
    gap: 8px;
    border-radius: 10px;
  }
  .welcome-title {
    font-size: 16px;
  }
  .welcome-eyebrow {
    margin-bottom: 6px;
    font-size: 9px;
  }
  .welcome-subtitle,
  .status-divider,
  .status-points {
    display: none;
  }
  .welcome-status {
    margin-top: 9px;
    font-size: 10px;
  }
  .welcome-illustration {
    width: 62px;
    height: 62px;
  }
  .orbit-outer {
    inset: 2px;
  }
  .orbit-inner,
  .glass-window {
    display: none;
  }
  .float-badge {
    right: 8px;
    bottom: 10px;
    width: 30px;
    height: 30px;
    border-width: 3px;
  }
}
</style>
