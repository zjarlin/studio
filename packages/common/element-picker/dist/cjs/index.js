"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.installInspectorEditorBridge = exports.EDITOR_TARGET_STORAGE_KEY = exports.rememberEditorTarget = exports.readEditorTarget = exports.EDITOR_PROJECT_STORAGE_KEY = exports.rememberEditorProject = exports.readEditorProject = exports.orderEditorLinks = exports.remoteFromBase = exports.isEditorProtocolBase = exports.editorLinkUrl = exports.editorFolderUrl = exports.editorLinkId = exports.repoUrl = exports.describePath = exports.readManifest = exports.createSourcePicker = exports.SOURCE_LOCATOR_MANIFEST_ID = exports.SOURCE_LOCATOR_ATTRIBUTE = exports.sourceLocatorPlugin = exports.markSourceElements = exports.instanceProps = exports.filesNamed = exports.createFileResolver = exports.componentChain = exports.repoRelativeFromInspector = exports.normalizeFile = exports.locateElement = exports.formatLocation = exports.parseLocation = exports.SOURCE_ATTRIBUTE = void 0;
// 浏览器元素拾取 → 源码位置：编译期标记 + 运行期拾取。
//
// 三层各管一件事，互不耦合：
// - `vite`：构建期把 `data-source-loc` 写进模板元素，并注入本地 `.vue` 清单；
// - `location`：DOM ↔ 源位置 / 组件链的纯函数，无框架依赖；
// - `browser`：Chrome 式拾取器（Shadow DOM 覆盖层 + 快捷键），零业务符号。
var location_js_1 = require("./location.js");
Object.defineProperty(exports, "SOURCE_ATTRIBUTE", { enumerable: true, get: function () { return location_js_1.SOURCE_ATTRIBUTE; } });
Object.defineProperty(exports, "parseLocation", { enumerable: true, get: function () { return location_js_1.parseLocation; } });
Object.defineProperty(exports, "formatLocation", { enumerable: true, get: function () { return location_js_1.formatLocation; } });
Object.defineProperty(exports, "locateElement", { enumerable: true, get: function () { return location_js_1.locateElement; } });
Object.defineProperty(exports, "normalizeFile", { enumerable: true, get: function () { return location_js_1.normalizeFile; } });
Object.defineProperty(exports, "repoRelativeFromInspector", { enumerable: true, get: function () { return location_js_1.repoRelativeFromInspector; } });
Object.defineProperty(exports, "componentChain", { enumerable: true, get: function () { return location_js_1.componentChain; } });
Object.defineProperty(exports, "createFileResolver", { enumerable: true, get: function () { return location_js_1.createFileResolver; } });
Object.defineProperty(exports, "filesNamed", { enumerable: true, get: function () { return location_js_1.filesNamed; } });
Object.defineProperty(exports, "instanceProps", { enumerable: true, get: function () { return location_js_1.instanceProps; } });
var vite_js_1 = require("./vite.js");
Object.defineProperty(exports, "markSourceElements", { enumerable: true, get: function () { return vite_js_1.markSourceElements; } });
Object.defineProperty(exports, "sourceLocatorPlugin", { enumerable: true, get: function () { return vite_js_1.sourceLocatorPlugin; } });
Object.defineProperty(exports, "SOURCE_LOCATOR_ATTRIBUTE", { enumerable: true, get: function () { return vite_js_1.SOURCE_LOCATOR_ATTRIBUTE; } });
Object.defineProperty(exports, "SOURCE_LOCATOR_MANIFEST_ID", { enumerable: true, get: function () { return vite_js_1.SOURCE_LOCATOR_MANIFEST_ID; } });
var browser_js_1 = require("./browser.js");
Object.defineProperty(exports, "createSourcePicker", { enumerable: true, get: function () { return browser_js_1.createSourcePicker; } });
Object.defineProperty(exports, "readManifest", { enumerable: true, get: function () { return browser_js_1.readManifest; } });
Object.defineProperty(exports, "describePath", { enumerable: true, get: function () { return browser_js_1.describePath; } });
Object.defineProperty(exports, "repoUrl", { enumerable: true, get: function () { return browser_js_1.repoUrl; } });
Object.defineProperty(exports, "editorLinkId", { enumerable: true, get: function () { return browser_js_1.editorLinkId; } });
Object.defineProperty(exports, "editorFolderUrl", { enumerable: true, get: function () { return browser_js_1.editorFolderUrl; } });
Object.defineProperty(exports, "editorLinkUrl", { enumerable: true, get: function () { return browser_js_1.editorLinkUrl; } });
Object.defineProperty(exports, "isEditorProtocolBase", { enumerable: true, get: function () { return browser_js_1.isEditorProtocolBase; } });
Object.defineProperty(exports, "remoteFromBase", { enumerable: true, get: function () { return browser_js_1.remoteFromBase; } });
Object.defineProperty(exports, "orderEditorLinks", { enumerable: true, get: function () { return browser_js_1.orderEditorLinks; } });
Object.defineProperty(exports, "readEditorProject", { enumerable: true, get: function () { return browser_js_1.readEditorProject; } });
Object.defineProperty(exports, "rememberEditorProject", { enumerable: true, get: function () { return browser_js_1.rememberEditorProject; } });
Object.defineProperty(exports, "EDITOR_PROJECT_STORAGE_KEY", { enumerable: true, get: function () { return browser_js_1.EDITOR_PROJECT_STORAGE_KEY; } });
// 兼容别名（0.1.0 已发布的名字），语义同上，读同一个存储键
Object.defineProperty(exports, "readEditorTarget", { enumerable: true, get: function () { return browser_js_1.readEditorTarget; } });
Object.defineProperty(exports, "rememberEditorTarget", { enumerable: true, get: function () { return browser_js_1.rememberEditorTarget; } });
Object.defineProperty(exports, "EDITOR_TARGET_STORAGE_KEY", { enumerable: true, get: function () { return browser_js_1.EDITOR_TARGET_STORAGE_KEY; } });
var editor_bridge_js_1 = require("./editor-bridge.js");
Object.defineProperty(exports, "installInspectorEditorBridge", { enumerable: true, get: function () { return editor_bridge_js_1.installInspectorEditorBridge; } });
