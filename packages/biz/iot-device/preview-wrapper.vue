<script setup lang="ts">
/**
 * Preview.js 的挂载外壳。
 *
 * Preview.js 只挂载单个 .vue，不会执行宿主 ui/src/main.ts，所以那些「宿主在启动时
 * 做一次」的事必须在这里补：全局组件、全局指令、路由、i18n、以及 @ui-kit 的宿主端口。
 * 预览只装当前页面需要的组件和端口，不启动生产宿主的插件市场或真实会话。
 */
import { getCurrentInstance } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createI18n } from 'vue-i18n'
import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import Auth from '@ui-kit/components/Auth/Auth.vue'
import ContentWrap from '@ui-kit/components/ContentWrap/ContentWrap.vue'
import Dialog from '@ui-kit/components/Dialog/Dialog.vue'
import Drawer from '@ui-kit/components/Drawer/Drawer.vue'
import DictTag from '@ui-kit/components/DictTag/DictTag.vue'
import { Icon } from '@ui-kit/components/Icon'
import IconSelect from '@ui-kit/components/IconSelect/IconSelect.vue'
import Pagination from '@ui-kit/components/Pagination/Pagination.vue'
import Tooltip from '@ui-kit/components/Tooltip/Tooltip.vue'
import { UPLOAD_FILE_API } from '@ui-kit/components/UploadFile'
import {
  checkPermi,
  checkRole,
  configureHostComponents,
  configureHostDict,
  configureHostI18n,
  configureHostPermission
} from '@ui-kit/host'
import { configureHttpClient, type RequestClient } from '@ui-kit/http'
import { createDecoratedContainer, Single } from '@zjarlin/cordis-ext/frontend'
import { createVueDiPlugin } from '@zjarlin/cordis-ext/frontend/vue'
import { copyMessages, t as translate } from '@/locales'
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
// 词条：包内 @ui-kit/host 的 t()/useI18n() 走扁平键表，与宿主同一份。
configureHostI18n((key: string) => translate(key))
// InputPassword / CropperAvatar / TenantVisit 属宿主自有视觉基元，预览里保持包内占位组件。
configureHostComponents({ Icon, DictTag })
// 预览没有后端：字典返回空（表单下拉为空，不抛错），请求返回空分页。
configureHostDict({
  getDictOptions: () => [],
  getDictMap: () => ({}),
  loadDictOptions: async () => {},
  resetDict: async () => {}
})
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
configureHttpClient(previewHttp)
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
app.use(createVueDiPlugin(createDecoratedContainer()))
// 上传组件只认注入的文件接口；预览里给空实现，点上传不会炸掉整页。
app.provide(UPLOAD_FILE_API, {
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
// 真实端口默认拒绝；只有这个无后端预览显式放行。
configureHostPermission({ checkPermi: () => true, checkRole: () => true })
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
