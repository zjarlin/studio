import { type EditorLink } from './browser.js';
export interface InspectorEditorBridgeOptions {
    /** 编辑器目标；第一个是默认动作。省略则不接管（保持官方行为）。 */
    editorLink?: EditorLink | EditorLink[];
    /** dev server 启动目录在仓库内的相对路径；本仓是 `ui`。 */
    viteBase?: string;
    /** dev server 侧仓库根绝对路径；绝对路径的 `file` 靠它换算。 */
    devServerRoot?: string;
}
/**
 * 接管元素检查器的「打开源码」，改走浏览器侧的编辑器深链。
 *
 * 幂等：同一个页面重复调用只包装一次。`__VUE_INSPECTOR__` 由官方插件异步挂上，
 * 因此这里轮询一段时间；超时后放弃（生产能力由拾取器自己处理，不依赖本函数）。
 */
export declare function installInspectorEditorBridge(options?: InspectorEditorBridgeOptions): () => void;
