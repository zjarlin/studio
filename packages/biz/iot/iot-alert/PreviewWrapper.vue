<script setup lang="ts">
/**
 * Preview.js 的挂载外壳（iot-alert 版）。
 *
 * Preview.js 只挂单个 .vue，不会执行宿主 ui/src/main.ts，所以「宿主启动时做一次」的事
 * 必须在这里补齐：Element Plus、i18n、全局组件、宿主端口、路由、权限门。
 * 与 packages/biz/iot/iot-device/PreviewWrapper.vue 同一职责，只是端口按本包的依赖裁剪。
 *
 * 预览是第二个宿主：它同样只往唯一容器里绑定端口，不另立 setter。
 */
import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import 'element-plus/theme-chalk/dark/css-vars.css'
import { getCurrentInstance, ref } from 'vue'
import { createI18n } from 'vue-i18n'
import { createMemoryHistory, createRouter } from 'vue-router'

import Dialog from '@ui-kit/components/dialog/Dialog.vue'
import DictTag from '@ui-kit/components/dict-tag/DictTag.vue'
import Drawer from '@ui-kit/components/drawer/Drawer.vue'
import Auth from '@ui-kit/components/high-level/auth/Auth.vue'
import ContentWrap from '@ui-kit/components/high-level/content-wrap/ContentWrap.vue'
import { Icon } from '@ui-kit/components/icon'
import IconSelect from '@ui-kit/components/icon-select/IconSelect.vue'
import Pagination from '@ui-kit/components/pagination/Pagination.vue'
import Tooltip from '@ui-kit/components/tooltip/Tooltip.vue'

import { checkPermi, checkRole } from '@ui-kit/host'
import { createDecoratedContainer } from '@zjarlin/cordis-ext/frontend'
import { createVueDiPlugin } from '@zjarlin/cordis-ext/frontend/vue'

import { copyMessages, t as translate } from '@zjarlin/i18n/messages'
import { HOST_I18N } from '@zjarlin/i18n/shared'
import { HOST_DICT } from '@zjarlin/system-dict-ui/shared'
import { HOST_PERMISSION } from '@zjarlin/system-permission/shared'
import { HOST_REQUEST_CLIENT } from '@zjarlin/ui-kit/shared/http'
import { HOST_VIEWPORT } from '@zjarlin/ui-kit/shared/viewport'

import { createSystemServices } from '@ui-kit/system-services'
import type { SystemTransport } from '@ui-kit/system-services/transport'
// SYSTEM_SERVICES 在 ui-kit 的 shared 里，且没有开放 exports，只能走真实路径。
import { SYSTEM_SERVICES } from '../../../common/ui-kit/shared/system-services.ts'

const app = getCurrentInstance()!.appContext.app

// ---- 1. Element Plus（中文语言包，否则分页/日期选择器是英文） ----
app.use(ElementPlus, { locale: zhCn })

// ---- 2. i18n：页面里 useI18n() / t() 依赖它已装配 ----
app.use(
    createI18n({
        legacy: false,
        globalInjection: true,
        locale: 'zh-CN',
        fallbackLocale: 'zh-CN',
        // 必须传副本：flatJson 会原地把 'app.home' 摊成嵌套对象。
        messages: { 'zh-CN': copyMessages() },
        flatJson: true,
        missingWarn: false,
        fallbackWarn: false
    })
)

// ---- 3. 全局组件：页面模板直接写 <Dialog> / <DictTag> ----
const components = {
    Auth,
    ContentWrap,
    Dialog,
    Drawer,
    DictTag,
    Icon,
    IconSelect,
    Pagination,
    Tooltip
}
for (const [name, component] of Object.entries(components)) {
    app.component(name, component as never)
}

// ---- 4. 宿主端口：包内组件只认端口，未注入时字典为空、请求直接抛错 ----
const previewDi = createDecoratedContainer()

previewDi.bind(HOST_I18N).toConstantValue({
    translate: (key: string) => translate(key),
    locale: () => 'zh-CN'
})
previewDi.bind(HOST_VIEWPORT).toConstantValue({ mobile: ref(false) })
// 预览没有后端：字典返回空（下拉为空，不抛错）。
previewDi.bind(HOST_DICT).toConstantValue({
    getDictOptions: () => [],
    getDictMap: () => ({}),
    loadDictOptions: async () => { },
    resetDict: async () => { }
})
previewDi.bind(HOST_PERMISSION).toConstantValue({
    checkPermi: () => true,
    checkRole: () => true
})

// 所有接口统一返回空分页/空对象：页面显示 No Data，而不是整块渲染失败。
const emptyResponse = async (): Promise<any> => ({ list: [], total: 0, data: null })
const previewHttp = {
    get: emptyResponse,
    post: emptyResponse,
    postOriginal: emptyResponse,
    put: emptyResponse,
    delete: emptyResponse,
    download: emptyResponse,
    upload: emptyResponse
}
previewDi.bind(HOST_REQUEST_CLIENT).toConstantValue(previewHttp)

// ---- 本页真正硬依赖的端口：resolveSystemServices() 是 required，缺了 setup 直接抛 ----
// AlertConfigForm 的下拉数据（告警级别、场景规则、接收人）都从这批系统服务来，
// 这里给空传输：下拉为空，但表单结构、校验、交互都能预览。
const previewTransport: SystemTransport = {
    get: emptyResponse,
    post: emptyResponse,
    put: emptyResponse,
    delete: emptyResponse,
    download: async () => new Blob(),
    upload: emptyResponse
}
previewDi.bind(SYSTEM_SERVICES).toConstantValue(createSystemServices({ transport: previewTransport }))

app.use(createVueDiPlugin(previewDi))

// ---- 5. 路由：预览没有真实路由表，只为让 useRouter()/useRoute() 可解析 ----
app.use(
    createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/:pathMatch(.*)*', component: { render: () => null } }]
    })
)

// ---- 6. 权限门：模板里写 v-if="$hasPermi(...)" 要求这两个全局方法存在 ----
app.config.globalProperties.$hasPermi = checkPermi
app.config.globalProperties.$hasRole = checkRole

// ---- 7. 指令：预览里没有宿主的构建插件，补空实现只为消除告警 ----
for (const directive of ['meta', 'hasPermi', 'hasRole'] as const) {
    if (!app.directive(directive)) {
        app.directive(directive, { created() { }, updated() { }, unmounted() { } })
    }
}
</script>

<template>
    <slot />
</template>
