<template>
  <header class="power-header">
    <nav class="power-nav power-nav--left" aria-label="主导航">
      <button
        v-for="item in leftItems"
        :key="item.label"
        class="power-nav__item"
        :class="{ 'is-active': item.active }"
        type="button"
        @click="activate(item)"
      >
        {{ item.label }}
      </button>
    </nav>

    <button class="power-title" type="button" @click="toggleFullscreen">
      电力电气智能调度平台
    </button>

    <nav class="power-nav power-nav--right" aria-label="辅助导航">
      <button
        v-for="item in rightItems"
        :key="item.label"
        class="power-nav__item"
        :class="{ 'is-active': item.active }"
        type="button"
        @click="activate(item)"
      >
        {{ item.label }}
      </button>
      <span class="power-user">
        <span class="power-user__avatar">小</span>
        <span class="power-user__name">测试管理员</span>
        <span class="power-user__caret">▾</span>
      </span>
    </nav>
    <div class="power-header__glow" aria-hidden="true"></div>
  </header>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'

const props = defineProps<{ active: 'execution' | 'monitoring' }>()

const router = useRouter()
const leftItems = computed(() => [
  { label: '首页', path: '/index', active: false },
  { label: '方案制定', path: '/power/plan-execution', active: false },
  { label: '方案执行', path: '/power/plan-execution', active: props.active === 'execution' },
  { label: '实时监测', path: '/power/runtime-monitoring', active: props.active === 'monitoring' },
  { label: '规则配置', path: '/power/runtime-monitoring', active: false }
])

const rightItems = computed(() => [
  { label: '数据分析', path: '/power/runtime-monitoring', active: false },
  { label: '设备管理', path: '/iot/device', active: false }
])

const activate = (item: { label: string; path: string }) => {
  if (item.path !== router.currentRoute.value.path) router.push(item.path)
}

const toggleFullscreen = async () => {
  if (!document.fullscreenElement) await document.documentElement.requestFullscreen?.()
  else await document.exitFullscreen?.()
}
</script>

<style scoped>
.power-header {
  position: relative;
  z-index: 2;
  display: flex;
  width: 100%;
  height: 92px;
  align-items: center;
  justify-content: space-between;
  padding: 0 38px;
  box-sizing: border-box;
  background: url('@/assets/imgs/monitoring/header.png') center / 100% 100% no-repeat;
}

.power-header__glow {
  position: absolute;
  right: 50%;
  bottom: -24px;
  left: 50%;
  width: 220px;
  height: 48px;
  pointer-events: none;
  transform: translateX(-50%);
  background: url('@/assets/imgs/monitoring/allTopBottom.png') center / 100% 100% no-repeat;
}

.power-nav {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.power-nav--left {
  width: 43%;
}

.power-nav--right {
  width: 43%;
  justify-content: flex-end;
}

.power-nav__item,
.power-title {
  border: 0;
  color: rgba(205, 228, 255, 0.85);
  font-family: 'Microsoft YaHei', sans-serif;
  cursor: pointer;
  background: transparent;
}

.power-nav__item {
  position: relative;
  min-width: 92px;
  height: 42px;
  padding: 0 18px;
  font-size: 17px;
  white-space: nowrap;
  text-shadow: 0 0 8px rgba(0, 169, 255, 0.35);
}

.power-nav__item::before {
  position: absolute;
  inset: 2px 0;
  z-index: -1;
  content: '';
  background: linear-gradient(180deg, rgba(4, 50, 111, 0.9), rgba(6, 24, 70, 0.8));
  clip-path: polygon(9% 0, 83% 0, 100% 100%, 18% 100%);
  opacity: 0.84;
}

.power-nav__item.is-active {
  color: #fff;
  text-shadow: 0 0 10px #00cfff;
}

.power-nav__item.is-active::before {
  border-bottom: 2px solid #00ddff;
  background: linear-gradient(180deg, #116ecf, #073a87);
  box-shadow: inset 0 -2px 0 #00d8ff;
}

.power-title {
  position: absolute;
  top: 20px;
  left: 50%;
  z-index: 3;
  padding: 0;
  color: #f2f8ff;
  font-size: 28px;
  font-style: italic;
  font-weight: 700;
  letter-spacing: 7px;
  text-shadow: 0 0 12px rgba(44, 177, 255, 0.92);
  transform: translateX(-50%);
}

.power-user {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-left: 6px;
  color: rgba(235, 245, 255, 0.9);
  font-size: 15px;
  white-space: nowrap;
}

.power-user__avatar {
  display: inline-grid;
  width: 34px;
  height: 34px;
  place-items: center;
  border: 1px solid rgba(114, 232, 255, 0.9);
  border-radius: 50%;
  color: #dffaff;
  background: radial-gradient(circle at 35% 30%, #d9ffff, #1166a7 58%, #061a47 60%);
  box-shadow: 0 0 12px rgba(0, 196, 255, 0.55);
  font-size: 13px;
}

.power-user__caret {
  color: #b6dfff;
}

@media (max-width: 1200px) {
  .power-header {
    padding: 0 16px;
  }

  .power-nav__item {
    min-width: 70px;
    padding: 0 10px;
    font-size: 14px;
  }

  .power-title {
    font-size: 22px;
    letter-spacing: 4px;
  }

  .power-user__name {
    display: none;
  }
}
</style>
