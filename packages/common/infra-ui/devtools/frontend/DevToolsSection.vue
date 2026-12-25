<script setup lang="ts">
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { UiButton, UiDivider, UiSwitch } from '@zjarlin/ui-overlay'
// 管理后台里的入口：说明 + 显示/隐藏开关 + 打开面板（十字准星在底部悬浮条上）。
//
// 面板是**页内**的底部居中悬浮条 + iframe，不开新窗口：线上排障时用户就在当前页面，
// 弹窗会丢掉「页面此刻的状态」，也容易被浏览器拦截。与官方 dev overlay 的形态一致。
//
// 悬浮入口默认隐藏（不盖业务内容）；显隐偏好存在当前浏览器，刷新后保持。
// 本组件的开关与胶囊上的关闭按钮调同一个运行期 API，不存在两份状态。
//
// 组件不 import 宿主模块：文案优先取宿主安装的 vue-i18n 词条（settings.devtools*），
// 缺词条时用自带中文兜底，任意宿主接进来都不会显示键名。
//
// `installed`：Vue 的 devtools 钩子只在 renderer 求值后 3 秒内接受迟到注入，而入口权限
// 往往在登录之后才知道。登录当页没装钩子时给出「刷新一次」的明确动作，而不是让用户猜。
import { computed, getCurrentInstance, onBeforeUnmount, onMounted, ref } from 'vue';
import {
    isDevToolsBarVisible,
    isDevToolsInstalled,
    isDevToolsPanelOpen,
    isServerDevToolsActive,
    onDevToolsBarChange,
    onDevToolsPanelChange,
    openDevToolsPanel,
    setDevToolsBarVisible,
    toggleDevToolsPanel
} from './runtime.ts';
import type { I18nLike } from './types.ts';
const props = withDefaults(defineProps<{ installed?: boolean }>(), { installed: false })
const emit = defineEmits<{ open: [] }>()
/**
 * 取宿主安装的 vue-i18n 词条，缺词条时用组件自带中文兜底。
 *
 * 这里不 import `@ui-kit/utils/i18n`：本包要能被任意宿主直接引用，不能依赖某个宿主的别名；
 * 一个 6 行的取词函数不值得为此新增跨包耦合。
 */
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
/** 底部悬浮入口是否显示：默认隐藏。 */
const visible = ref(isDevToolsBarVisible())
let unsubscribe: (() => void) | undefined
let unsubscribeBar: (() => void) | undefined
onMounted(() => {
    open.value = isDevToolsPanelOpen()
    visible.value = isDevToolsBarVisible()
    unsubscribe = onDevToolsPanelChange((value) => (open.value = value))
    unsubscribeBar = onDevToolsBarChange((value) => (visible.value = value))
})
onBeforeUnmount(() => {
    unsubscribe?.()
    unsubscribeBar?.()
})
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
            '开发者工具默认隐藏。打开下方的「显示底部入口」，页面底部会出现 Vue DevTools 胶囊：可查看组件树、组件状态、路由与 Pinia，旁边的十字准星可点选页面元素并显示源码位置。仅用于排查问题。'
        )
    }
    return t('settings.devtoolsNotReady', '本页加载时还没有身份信息（或未启用），刷新页面后即可打开。')
})
const notReady = (): void => {
    useMessage().warning(
        t('settings.devtoolsNotReady', '本页加载时还没有身份信息（或未启用），刷新页面后即可打开。')
    )
}
/** 显示 / 隐藏底部胶囊（连带遮住面板）。 */
const setVisible = (value: boolean) => {
    if (serverDevTools) return
    if (!ready()) {
        notReady()
        visible.value = false
        return
    }
    setDevToolsBarVisible(value)
}
/**
 * 「显示并打开面板」：入口隐藏时只调 openDevToolsPanel，
 * 因为运行期会顺手把入口露出来，避免出现「面板在、胶囊不在」的半截状态。
 */
const toggle = () => {
    if (serverDevTools) return
    if (!ready()) {
        notReady()
        return
    }
    if (!visible.value) openDevToolsPanel()
    else toggleDevToolsPanel()
    emit('open')
}
</script>
<template>
    <UiDivider />
    <h3>{{ t('settings.devtools', '开发者工具') }}</h3>
    <p class="devtools-hint">{{ hint }}</p>
    <template v-if="!serverDevTools && ready()">
        <div class="settings-row devtools-row">
            <span>{{ t('settings.devtoolsBar', '显示底部入口') }}</span>
            <UiSwitch :model-value="visible" :aria-label="t('settings.devtoolsBar', '显示底部入口')"
                @update:model-value="setVisible(Boolean($event))" />
        </div>
        <UiButton v-if="visible" class="devtools-button" @click="toggle">
            {{ open ? t('settings.devtoolsClose', '收起底部面板') : t('settings.devtoolsOpen', '在页面底部打开') }}
        </UiButton>
    </template>
    <UiButton v-else-if="!serverDevTools" class="devtools-button" @click="reload">
        {{ t('settings.devtoolsReload', '刷新页面后打开') }}
    </UiButton>
</template>
<style scoped>
.devtools-hint {
    margin: 0 0 12px;
    color: var(--el-text-color-secondary);
    font-size: 13px;
    line-height: 1.6;
}
/* 自带布局：宿主壳的 `.settings-row` 在别的样式表里，本包被单独引用时也要对齐。 */
.devtools-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 20px;
    min-height: 42px;
    margin-bottom: 12px;
}
.devtools-button {
    width: 100%;
}
</style>
