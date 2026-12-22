// 浏览器元素拾取 → 源码位置：编译期标记 + 运行期拾取。
//
// 三层各管一件事，互不耦合：
// - `vite`：构建期把 `data-source-loc` 写进模板元素，并注入本地 `.vue` 清单；
// - `location`：DOM ↔ 源位置 / 组件链的纯函数，无框架依赖；
// - `browser`：Chrome 式拾取器（Shadow DOM 覆盖层 + 快捷键），零业务符号。
export {
    createSourcePicker, describePath, EDITOR_PROJECT_STORAGE_KEY, EDITOR_TARGET_STORAGE_KEY, editorFolderUrl, editorLinkId, editorLinkUrl,
    isEditorProtocolBase, orderEditorLinks,
    readEditorProject,
    // 兼容别名（0.1.0 已发布的名字），语义同上，读同一个存储键
    readEditorTarget, readManifest, rememberEditorProject, rememberEditorTarget, remoteFromBase, repoUrl
} from './browser.js'
export type { PageOrigin, PickedDetail, PickerLabels, SourcePicker, SourcePickerOptions } from './browser.js'
export { installInspectorEditorBridge } from './editor-bridge.js'
export type { InspectorEditorBridgeOptions } from './editor-bridge.js'
export { choosePrimaryLocation, componentChain, createFileResolver, filesNamed, formatLocation, instanceProps, locateAnchor, locateElement, normalizeFile, parseLocation, repoRelativeFromInspector, SOURCE_ATTRIBUTE } from './location.js'
export type { ChainOptions, ComponentFrame, FileResolver, PickedElement, SourceAnchor, SourceLocation } from './location.js'
export { markSourceElements, SOURCE_LOCATOR_ATTRIBUTE, SOURCE_LOCATOR_MANIFEST_ID, sourceLocatorPlugin } from './vite.js'
export type { SourceLocatorOptions } from './vite.js'

