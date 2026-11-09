<script setup lang="ts">
// 管理后台里的唯一入口：说明 + 「在页面底部打开」按钮（十字准星在底部悬浮条上）。
//
// 面板是**页内**的底部居中悬浮条 + iframe，不开新窗口：线上排障时用户就在当前页面，
// 弹窗会丢掉「页面此刻的状态」，也容易被浏览器拦截。与官方 dev overlay 的形态一致。
//
// 组件不 import 宿主模块：文案优先取宿主安装的 vue-i18n 词条（settings.devtools*），
// 缺词条时用自带中文兜底，任意宿主接进来都不会显示键名。
//
// `installed`：Vue 的 devtools 钩子只在 renderer 求值后 3 秒内接受迟到注入，而入口权限
// 往往在登录之后才知道。登录当页没装钩子时给出「刷新一次」的明确动作，而不是让用户猜。
import { computed, getCurrentInstance, onBeforeUnmount, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import {
  isDevToolsInstalled,
  isDevToolsPanelOpen,
  isServerDevToolsActive,
  onDevToolsPanelChange,
  toggleDevToolsPanel
} from './runtime'

const props = withDefaults(defineProps<{ installed?: boolean }>(), { installed: false })
const emit = defineEmits<{ open: [] }>()

/**
 * 取宿主安装的 vue-i18n 词条，缺词条时用组件自带中文兜底。
 *
 * 这里不 import `@ui-kit/utils/i18n`：本包要能被任意宿主直接引用，不能依赖某个宿主的别名；
 * 一个 6 行的取词函数不值得为此新增跨包耦合。
 */
interface I18nLike {
  t: (key: string) => string
  te?: (key: string) => boolean
}

const i18n = getCurrentInstance()?.appContext.config.globalProperties.$i18n as
  | Partial<I18nLike>
  | undefined

const t = (key: string, fallback: string): string => {
  if (typeof i18n?.t !== 'function') return fallback
  if (typeof i18n.te === 'function' && !i18n.te(key)) return fallback
  const text = i18n.t(key)
  return text && text !== key ? text : fallback
}

/** 面板开关状态：按钮文案与真实面板同源，避免「按钮说收起、面板其实没开」。 */
const open = ref(isDevToolsPanelOpen())
let unsubscribe: (() => void) | undefined

onMounted(() => {
  open.value = isDevToolsPanelOpen()
  unsubscribe = onDevToolsPanelChange((value) => (open.value = value))
})
onBeforeUnmount(() => unsubscribe?.())

const reload = () => {
  window.location.reload()
}

/** dev 下官方插件已经有同款底部浮条，这里只提示快捷键，不叠第二套。 */
const serverDevTools = isServerDevToolsActive()

const ready = (): boolean => props.installed || isDevToolsInstalled()

/** 说明文案：优先级 开发态 → 已就绪 → 未就绪，三者互斥，不再在模板里套三元。 */
const hint = computed(() => {
  if (serverDevTools) {
    return t(
      'settings.devtoolsDevHint',
      '开发环境由 vite-plugin-vue-devtools 提供底部浮条：⌥⇧D 切换面板，面板自带元素检查。'
    )
  }
  if (ready()) {
    return t(
      'settings.devtoolsHint',
      '在页面底部打开 Vue DevTools 面板，可查看组件树、组件状态、路由与 Pinia；旁边的十字准星可点选页面元素并显示源码位置。仅用于排查问题。'
    )
  }
  return t('settings.devtoolsNotReady', '本页加载时还没有身份信息（或未启用），刷新页面后即可打开。')
})

const toggle = () => {
  if (serverDevTools) return
  if (!ready()) {
    ElMessage.warning(
      t('settings.devtoolsNotReady', '本页加载时还没有身份信息（或未启用），刷新页面后即可打开。')
    )
    return
  }
  toggleDevToolsPanel()
  emit('open')
}
</script>

<template>
  <ElDivider />
  <h3>{{ t('settings.devtools', '开发者工具') }}</h3>
  <p class="devtools-hint">{{ hint }}</p>
  <ElButton v-if="!serverDevTools && ready()" class="devtools-button" @click="toggle">
    {{ open ? t('settings.devtoolsClose', '收起底部面板') : t('settings.devtoolsOpen', '在页面底部打开') }}
  </ElButton>
  <ElButton v-else-if="!serverDevTools" class="devtools-button" @click="reload">
    {{ t('settings.devtoolsReload', '刷新页面后打开') }}
  </ElButton>
</template>

<style scoped>
.devtools-hint {
  margin: 0 0 12px;
  color: var(--el-text-color-secondary);
  font-size: 13px;
  line-height: 1.6;
}
.devtools-button {
  width: 100%;
}
</style>
