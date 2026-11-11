// 浏览器元素拾取 → 源码位置：编译期标记 + 运行期拾取。
//
// 三层各管一件事，互不耦合：
// - `vite`：构建期把 `data-source-loc` 写进模板元素，并注入本地 `.vue` 清单；
// - `location`：DOM ↔ 源位置 / 组件链的纯函数，无框架依赖；
// - `browser`：Chrome 式拾取器（Shadow DOM 覆盖层 + 快捷键），零业务符号。
export { SOURCE_ATTRIBUTE, parseLocation, formatLocation, locateElement, normalizeFile, repoRelativeFromInspector, componentChain, createFileResolver, filesNamed, instanceProps } from './location.js';
export { markSourceElements, sourceLocatorPlugin, SOURCE_LOCATOR_ATTRIBUTE, SOURCE_LOCATOR_MANIFEST_ID } from './vite.js';
export { createSourcePicker, readManifest, describePath, repoUrl, editorLinkId, editorFolderUrl, editorLinkUrl, isEditorProtocolBase, remoteFromBase, orderEditorLinks, readEditorProject, rememberEditorProject, EDITOR_PROJECT_STORAGE_KEY, 
// 兼容别名（0.1.0 已发布的名字），语义同上，读同一个存储键
readEditorTarget, rememberEditorTarget, EDITOR_TARGET_STORAGE_KEY } from './browser.js';
export { installInspectorEditorBridge } from './editor-bridge.js';
