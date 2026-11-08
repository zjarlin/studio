<script setup lang="ts">
// 管理后台里的唯一入口：一段说明 + 一个「打开 Vue DevTools」按钮。
//
// 组件不 import 宿主模块：文案优先取宿主安装的 vue-i18n 词条（settings.devtools*），
// 缺词条时用自带中文兜底，任意宿主接进来都不会显示键名。
//
// `installed`：Vue 的 devtools 钩子只在 renderer 求值后 3 秒内接受迟到注入，而入口权限
// 往往在登录之后才知道。登录当页没装钩子时给出「刷新一次」的明确动作，而不是让用户猜。
import { getCurrentInstance } from 'vue'
import { ElMessage } from 'element-plus'
import { isDevToolsInstalled, openDevTools } from './runtime'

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

const reload = () => {
  window.location.reload()
}

const open = () => {
  if (!props.installed && !isDevToolsInstalled()) {
    ElMessage.warning(
      t('settings.devtoolsNotReady', '本页加载时还没有身份信息（或未启用），刷新页面后即可打开。')
    )
    return
  }
  // 必须在点击回调里调用：弹窗拦截规则只认用户手势。
  if (!openDevTools()) {
    ElMessage.warning(
      t('settings.devtoolsBlocked', '浏览器拦截了新窗口，请允许本站点弹出窗口后重试。')
    )
    return
  }
  emit('open')
}
</script>

<template>
  <ElDivider />
  <h3>{{ t('settings.devtools', '开发者工具') }}</h3>
  <p class="devtools-hint">
    {{
      installed || isDevToolsInstalled()
        ? t(
            'settings.devtoolsHint',
            '在新窗口打开 Vue DevTools，可查看组件树、组件状态、路由与 Pinia。仅用于排查问题。'
          )
        : t(
            'settings.devtoolsNotReady',
            '本页加载时还没有身份信息（或未启用），刷新页面后即可打开。'
          )
    }}
  </p>
  <ElButton v-if="installed || isDevToolsInstalled()" class="devtools-button" @click="open">
    {{ t('settings.devtoolsOpen', '打开 Vue DevTools') }}
  </ElButton>
  <ElButton v-else class="devtools-button" @click="reload">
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
