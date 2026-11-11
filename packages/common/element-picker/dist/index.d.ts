export { SOURCE_ATTRIBUTE, parseLocation, formatLocation, locateElement, normalizeFile, repoRelativeFromInspector, componentChain, createFileResolver, filesNamed, instanceProps } from './location.js';
export type { ComponentFrame, SourceLocation, PickedElement, ChainOptions, FileResolver } from './location.js';
export { markSourceElements, sourceLocatorPlugin, SOURCE_LOCATOR_ATTRIBUTE, SOURCE_LOCATOR_MANIFEST_ID } from './vite.js';
export type { SourceLocatorOptions } from './vite.js';
export { createSourcePicker, readManifest, describePath, repoUrl, editorLinkId, editorFolderUrl, editorLinkUrl, isEditorProtocolBase, remoteFromBase, orderEditorLinks, readEditorProject, rememberEditorProject, EDITOR_PROJECT_STORAGE_KEY, readEditorTarget, rememberEditorTarget, EDITOR_TARGET_STORAGE_KEY } from './browser.js';
export { installInspectorEditorBridge } from './editor-bridge.js';
export type { InspectorEditorBridgeOptions } from './editor-bridge.js';
export type { SourcePicker, SourcePickerOptions, PickedDetail, PickerLabels, PageOrigin } from './browser.js';
