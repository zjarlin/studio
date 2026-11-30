// 在线调用接口能力：接口资产的形状校验、OpenAPI / curl 导入、取值路径与轮询取数、编辑器组件。
// 包本身不依赖任何宿主：持久化与请求发送都通过端口注入（见 src/types.ts）。
export { validateApiContent, validateApiLogic } from './api-content.mjs'
export { API_MATRIX_PAGE_SIZE, API_MATRIX_PAGE_SIZES, matrixPage } from './api-matrix.mjs'
export {
    API_ROOT_PATH,
    apiScriptValue,
    chartValueFrom,
    evaluateApiBinding,
    flattenPaths,
    logicBindingData,
    parseValuePath,
    readValuePath,
    runApiScript
} from './api-value.mjs'
export { default as ApiAssetCard } from './components/ApiAssetCard.vue'
export { default as ApiEditDialog } from './components/ApiEditDialog.vue'
export { default as ApiFieldProbe } from './components/ApiFieldProbe.vue'
export { default as ApiImportDialog } from './components/ApiImportDialog.vue'
export { default as ApiLibraryPanel } from './components/ApiLibraryPanel.vue'
export { default as CurlImportDialog } from './components/CurlImportDialog.vue'
export { useApiLibrary } from './composables/use-api-library.ts'
export type { ApiLibraryState } from './composables/use-api-library.ts'
export { buildCurl, curlDraft, CurlError, isSensitiveHeader, parseCurl } from './curl.mjs'
export {
    openApiBaseUrl,
    openApiContent, OpenApiError, openApiOperations,
    parseOpenApiDocument
} from './openapi.mjs'
// 后端 OpenAPI 同步：纯函数（文档 → 宿主草稿 → 比对计划），落库仍走 `ports.save`。
export {
    apiContentFingerprint,
    hostContentOf,
    hostDraftsOf,
    openApiSyncPlan,
    SYNC_TRANSPORT
} from './openapi-sync.mjs'
export { evaluateBinding, fetchApiValues } from './runtime/api-polling.ts'
export type {
    ApiBinding,
    ApiBindings, ApiInvokePort,
    ApiLogicPort, ApiNodeValue, ApiPollingIo,
    ApiScriptPort,
    ApiScriptRun
} from './runtime/api-polling.ts'
export * from './types.ts'

// 调用逻辑（接口资产里直接写 TypeScript）：规则、沙箱执行器、去类型编译器。
// 编译器由宿主注入 TypeScript 模块，本包不声明依赖（见 logic-transpile.mjs 的说明）。
export { createLogicRunner, LOGIC_CSP, logicDocument } from './logic-sandbox.mjs'
export type { ApiLogicRunner, ApiLogicRunnerOptions } from './logic-sandbox.mjs'
export { createLogicCompiler } from './logic-transpile.mjs'
export {
    isApiCode,
    isLogicId, LOGIC_CHANNEL,
    LOGIC_LANGUAGE,
    LOGIC_LOG_MAX,
    LOGIC_MAX_CALLS,
    LOGIC_RESULT_MAX_BYTES,
    LOGIC_RESULT_MAX_DEPTH,
    LOGIC_RESULT_MAX_ENTRIES,
    LOGIC_SOURCE_MAX,
    LOGIC_TIMEOUT, logicCallArguments,
    logicResultVariables,
    logicScope,
    logicVariables,
    parseApiLogic
} from './logic.mjs'
export type { ApiLogic } from './logic.mjs'

export { hostApiRequest, validateApiVariables, validateHostPath } from './host-api.mjs'

