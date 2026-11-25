<script setup lang="ts">
/**
 * Preview.js 的挂载外壳。
 *
 * Preview.js 只挂载单个 .vue，不会执行宿主 ui/src/main.ts，所以那些「宿主在启动时
 * 做一次」的事必须在这里补：全局组件、全局指令、路由、i18n、以及 @ui-kit 的宿主端口。
 * 预览只装当前页面需要的组件和端口，不启动生产宿主的插件市场或真实会话。
 */
import { getCurrentInstance, ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createI18n } from 'vue-i18n'
import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import Auth from '@ui-kit/components/high-level/auth/Auth.vue'
import ContentWrap from '@ui-kit/components/high-level/content-wrap/ContentWrap.vue'
import Dialog from '@ui-kit/components/dialog/Dialog.vue'
import Drawer from '@ui-kit/components/drawer/Drawer.vue'
import DictTag from '@ui-kit/components/dict-tag/DictTag.vue'
import { Icon } from '@ui-kit/components/icon'
import IconSelect from '@ui-kit/components/icon-select/IconSelect.vue'
import Pagination from '@ui-kit/components/pagination/Pagination.vue'
import Tooltip from '@ui-kit/components/tooltip/Tooltip.vue'
import { UploadFileApi } from '@zjarlin/ui-kit/shared/upload'
import { checkPermi, checkRole } from '@ui-kit/host'
import type { RequestClient } from '@zjarlin/ui-kit/shared/http'
import { createDecoratedContainer, Single } from '@zjarlin/cordis-ext/frontend'
import { createVueDiPlugin } from '@zjarlin/cordis-ext/frontend/vue'
import { HOST_DICT } from '@zjarlin/system-dict-ui/shared'
import { HOST_PERMISSION } from '@zjarlin/system-permission/shared'
import { HOST_I18N } from '@zjarlin/i18n/shared'
import { HOST_REQUEST_CLIENT } from '@zjarlin/ui-kit/shared/http'
import { HOST_VIEWPORT } from '@zjarlin/ui-kit/shared/viewport'
// 壳词条唯一实现在 `@zjarlin/i18n`：预览与宿主读同一份 `copyMessages()`。
import { copyMessages, t as translate } from '@zjarlin/i18n/messages'
import { IOT_DEVICE_SERVICE_TOKEN, type IotDeviceService } from './shared/index.ts'

const app = getCurrentInstance()!.appContext.app

// ---- 1. Element Plus（含中文语言包，否则分页/日期选择器是英文） ----
app.use(ElementPlus, { locale: zhCn })

// ---- 2. i18n：页面里有 `import { useI18n } from 'vue-i18n'` 的组件依赖它已装配 ----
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

// ---- 3. 全局组件：复用 ui-kit 的基础组件 ----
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

// ---- 4. 宿主端口：包内组件只认这些端口，未注入时字典为空、请求直接抛错 ----
// 预览是第二个宿主：它同样只往唯一容器里绑定端口，不另立一套 setter。
const previewDi = createDecoratedContainer()
// 词条：包内 @ui-kit/host 的 t()/useI18n() 走扁平键表，与宿主同一份。
previewDi.bind(HOST_I18N).toConstantValue({
  translate: (key: string) => translate(key),
  locale: () => 'zh-CN'
})
// 预览没有窗口尺寸状态：固定桌面端排版（与单页预览的展示口径一致）。
previewDi.bind(HOST_VIEWPORT).toConstantValue({ mobile: ref(false) })
// 预览没有后端：字典返回空（表单下拉为空，不抛错），请求返回空分页。
previewDi.bind(HOST_DICT).toConstantValue({
  getDictOptions: () => [],
  getDictMap: () => ({}),
  loadDictOptions: async () => {},
  resetDict: async () => {}
})
// 真实端口默认拒绝；只有这个无后端预览显式放行。
previewDi.bind(HOST_PERMISSION).toConstantValue({ checkPermi: () => true, checkRole: () => true })
// 所有接口统一返回空分页/空对象：页面显示 No Data，而不是整块渲染失败。
const emptyResponse = async (): Promise<any> => ({ list: [], total: 0, data: null })
const previewHttp: RequestClient = {
  get: emptyResponse,
  post: emptyResponse,
  postOriginal: emptyResponse,
  put: emptyResponse,
  delete: emptyResponse,
  download: emptyResponse,
  upload: emptyResponse
}
// 预览宿主同样把请求绑到容器：`@ui-kit/http` 门面与功能包 `backend/di.ts`
// 都从 `HOST_REQUEST_CLIENT` 取传输，没有第二个注入点。
previewDi.bind(HOST_REQUEST_CLIENT).toConstantValue(previewHttp)
const emptyPage = async () => ({ list: [], total: 0 })
const emptyRecord = async () => ({ id: '' })
const emptyList = async () => []
const emptyBoolean = async () => true
const emptyNumber = async () => 0
@Single(IOT_DEVICE_SERVICE_TOKEN)
class PreviewIotDeviceService implements IotDeviceService {
  getIotProductPage = emptyPage
  getIotProduct = emptyRecord
  getIotProductSimpleList = emptyList
  listIotProductByCondition = emptyList
  createIotProduct = emptyRecord
  upsertIotProduct = emptyRecord
  updateIotProduct = emptyNumber
  deleteIotProduct = emptyBoolean
  deleteIotProductList = emptyBoolean
  getIotDevicePage = emptyPage
  getIotDevice = emptyRecord
  getIotDeviceSimpleList = emptyList
  listIotDeviceByCondition = emptyList
  createIotDevice = emptyRecord
  upsertIotDevice = emptyRecord
  updateIotDevice = emptyNumber
  deleteIotDevice = emptyBoolean
  deleteIotDeviceList = emptyBoolean
  getIotProductCategoryPage = emptyPage
  getIotProductCategory = emptyRecord
  getIotProductCategorySimpleList = emptyList
  listIotProductCategoryByCondition = emptyList
  createIotProductCategory = emptyRecord
  upsertIotProductCategory = emptyRecord
  updateIotProductCategory = emptyNumber
  deleteIotProductCategory = emptyBoolean
  deleteIotProductCategoryList = emptyBoolean
  getIotProductCategoryTree = emptyList
  moveIotProductCategory = emptyBoolean
  changeParentIotProductCategory = emptyBoolean
  getIotDeviceCategoryPage = emptyPage
  getIotDeviceCategory = emptyRecord
  getIotDeviceCategorySimpleList = emptyList
  listIotDeviceCategoryByCondition = emptyList
  createIotDeviceCategory = emptyRecord
  upsertIotDeviceCategory = emptyRecord
  updateIotDeviceCategory = emptyNumber
  deleteIotDeviceCategory = emptyBoolean
  deleteIotDeviceCategoryList = emptyBoolean
  getIotDeviceCategoryTree = emptyList
  moveIotDeviceCategory = emptyBoolean
  changeParentIotDeviceCategory = emptyBoolean
  getIotDeviceAssembly = async () => ({ revision: '' })
  applyIotDeviceProduct = emptyBoolean
}
app.use(createVueDiPlugin(previewDi))
// 上传组件只认注入的文件接口；预览里给空实现，点上传不会炸掉整页。
previewDi.bind(UploadFileApi).toConstantValue({
  getFilePresignedUrl: async () => ({ url: '', headers: {} }) as never,
  updateFile: async () => ({ url: '', name: '' }) as never
})

// ---- 5. 路由：预览没有真实路由表，只为让 useRouter()/useRoute() 可解析 ----
app.use(
  createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { render: () => null } }]
  })
)

// ---- 6. 权限门：页面现在写 v-if="$hasPermi(...)"，这两个全局方法必须在这里补上 ----
// 不补的话预览直接渲染失败（`_ctx.$hasPermi is not a function`），不是「少个权限判断」而已。
app.config.globalProperties.$hasPermi = checkPermi
app.config.globalProperties.$hasRole = checkRole

// ---- 7. 指令：v-meta 是编译期标记；权限指令只剩给外部复制进来的页面兜底 ----
// 预览里没有宿主的构建插件，补空实现只为消除告警（不做任何隐藏）。
for (const directive of ['meta', 'hasPermi', 'hasRole'] as const) {
  if (!app.directive(directive)) {
    app.directive(directive, { created() {}, updated() {}, unmounted() {} })
  }
}
</script>

<template>
  <slot />
</template>
