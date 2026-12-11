<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { ALERT_CENTER_OPTIONAL_STEPS, ALERT_CENTER_STEPS, ALERT_CENTER_TITLE } from './steps'

// 告警中心的流程壳：四个步骤页在自己的模板根部包一层，共享同一条步骤条与上/下一步。
// 页面身份（parentName / name）仍由各页自己的 v-meta 声明；真实 URL 按菜单路由现查，
// 宿主 router 不再知道这条流程。
defineOptions({ name: 'AlertWorkflow' })

const route = useRoute()
const router = useRouter()

/**
 * 步骤表 → 本次运行期的真实路由。
 *
 * 菜单行由后端配置，路径可能被管理员改过；这里按 `component`（路由 meta 的
 * `pageComponent`）现查，而不是把 `ALERT_CENTER_STEPS` 里的键当 URL 用。
 * 某个步骤没有菜单行 / 页面没装时自动消失。
 */
function resolveSteps() {
  const routes = router.getRoutes()
  return ALERT_CENTER_STEPS.flatMap(([component, label], index) => {
    // `hidden` 只影响侧栏；流程壳同理不该把隐藏掉的步骤算进来（旧宿主实现也这么判）。
    const record = routes.find(
      (item) => item.meta?.pageComponent === component && !item.meta?.hidden
    )
    return record
      ? [{ path: record.path, label, optional: ALERT_CENTER_OPTIONAL_STEPS.includes(index) }]
      : []
  })
}

// 路由表在装配期写入；每次导航后重算一次，覆盖运行期装卸菜单的情况。
const steps = ref(resolveSteps())
watch(
  () => route.path,
  () => {
    steps.value = resolveSteps()
  }
)

// 只有步骤页会挂这个壳；找不到当前路径时回落第一步，避免显示「步骤 0 / 4」。
const active = computed(() => {
  const index = steps.value.findIndex((step) => step.path === route.path)
  return index < 0 ? 0 : index
})

// 当前页是步骤表里的一页、但它的菜单行被隐藏时，旧宿主根本不会给这条路由包流程壳
// （步骤表只收 `!hidden` 的行）。这里保留那个行为：只渲染页面内容，不显示错的步骤号。
const shellVisible = computed(() => {
  const component = route.meta?.pageComponent
  const knownStep = ALERT_CENTER_STEPS.some(([key]) => key === component)
  return !knownStep || steps.value.some((step) => step.path === route.path)
})
</script>

<template>
  <section class="alarm-flow">
    <template v-if="shellVisible">
      <header>
        <h1>{{ ALERT_CENTER_TITLE }}</h1>
        <span v-if="steps.length">步骤 {{ active + 1 }} / {{ steps.length }}</span>
      </header>
      <nav v-if="steps.length" :aria-label="`${ALERT_CENTER_TITLE}流程`">
        <RouterLink
          v-for="(step, i) in steps"
          :key="step.path"
          :to="step.path"
          :aria-current="i === active ? 'step' : undefined"
        >
          <b>{{ i + 1 }}</b>
          <span>{{ step.label }}<small v-if="step.optional">可选</small></span>
        </RouterLink>
      </nav>
    </template>
    <slot />
    <footer v-if="shellVisible && steps.length">
      <RouterLink v-if="active > 0" :to="steps[active - 1].path">上一步</RouterLink>
      <RouterLink v-if="active + 1 < steps.length" class="next" :to="steps[active + 1].path">
        下一步：{{ steps[active + 1].label }}
      </RouterLink>
    </footer>
  </section>
</template>

<style scoped>
.alarm-flow {
  color: var(--el-text-color-primary);
  min-width: 0;
}
header,
footer {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 14px 0;
}
h1 {
  margin: 0;
  font-size: 22px;
}
header > span,
small {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
nav {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(165px, 100%), 1fr));
  margin: 0 0 16px;
  background: var(--el-bg-color);
  border-bottom: 1px solid var(--el-border-color);
}
nav a {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 10px;
  color: inherit;
  text-decoration: none;
  border-bottom: 3px solid transparent;
}
nav b {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--el-fill-color);
}
nav a[aria-current='step'] {
  border-color: var(--el-color-primary);
  color: var(--el-color-primary);
}
nav a[aria-current='step'] b,
.next {
  background: var(--el-color-primary);
  color: white;
}
small {
  margin-left: 5px;
}
footer {
  justify-content: flex-end;
}
footer a {
  padding: 8px 12px;
  border-radius: 4px;
  text-decoration: none;
}
</style>
