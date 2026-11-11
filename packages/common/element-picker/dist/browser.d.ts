import { type ComponentFrame, type SourceLocation } from './location.js';
/** 当前页面的来源：谁提供了这一页（插件 / schema / 路由）。 */
export interface PageOrigin {
    /** 一句话结论，例如「配置驱动页面：schema demo.device」。 */
    label: string;
    /** 补充说明：具体文件或权限码，可省。 */
    detail?: string;
    /** 定义这一页的源码文件（相对路径）；给了就能点击跳转。 */
    files?: string[];
}
export interface PickerLabels {
    title: string;
    hint: string;
    empty: string;
    copy: string;
    copied: string;
    open: string;
    /** 深链按钮文案；配置了 `editorLink` 才出现。 */
    openInEditor: string;
    /** 目标选择器的说明（多目标时才有）。 */
    targetHint: string;
    /** 用了自定义协议处理器（需要装扩展）时的说明；编辑器自带协议不显示。 */
    extensionHint: string;
    ambiguous: string;
    repo: string;
    page: string;
}
export interface PickedDetail {
    location: SourceLocation | null;
    chain: ComponentFrame[];
    /** 组件链上出现过的 schema key（配置驱动的页面把页面定义写在 `page-key` 里）。 */
    schemaKeys: string[];
    /** 组件链上出现过的路由名（容器组件把它写进 props 时才有）。 */
    routeNames: string[];
    /** 元素选择器路径，例如 `main .app-frame > section.page > h1`。 */
    path: string;
    /** 同一 basename 对应多个源码文件时的候选（生产构建会压成 basename）。 */
    candidates: string[];
}
/**
 * 用编辑器协议深链打开源码。
 *
 * 生产站点跑在服务器上，而开发者用的是本机 VS Code（多半还是 Remote-SSH）：
 * 浏览器拿不到本地文件系统，只能交给编辑器自己的协议处理器。
 *
 * 生产用 `zjarlin.zj-opener` 扩展的 URI handler，一次点击同时开工程并定位：
 * - 本机：`{ base: 'vscode://zjarlin.zj-opener/open', root: '/Users/me/proj' }`
 * - Remote-SSH：`{ base: 'vscode://zjarlin.zj-opener/open', root: '/opt/.../proj', remote: 'okm182' }`
 *
 * 编辑器自带的 `vscode://file` / `vscode://vscode-remote/...` 也仍支持（按路径拼接），
 * 但它们只开文件、不设工作区根。
 *
 * `root` 是**编辑器那一侧**的仓库绝对路径，与构建机的路径无关（线上产物由 CI 构建，
 * 两者常常不在同一目录），因此必须由宿主显式配置，不能靠运行时猜。
 */
export interface EditorLink {
    /**
     * 稳定标识，用于记住「上次用的哪一个」。
     *
     * 文案会改，标识不该改；省略时退回 `label`，再退回 `base+root`。
     */
    id?: string;
    /**
     * 深链前缀，两种形态：
     *
     * - 编辑器自带协议：`vscode://file` / `vscode://vscode-remote/ssh-remote+<主机别名>`，
     *   按「路径」拼接，编辑器自己解析 `:行:列`。
     * - 扩展 URI handler：任何其它前缀（生产用 `vscode://zjarlin.zj-opener/open`），
     *   按**查询串**拼 `root` / `file` / `line` / `column` / `remote`。
     *   这是浏览器侧唯一能做到「一次点击 = 开工程 + 跳到行」的通道：
     *   浏览器一次用户手势只允许拉起**一次**外部协议，分两步必然被拦。
     */
    base: string;
    /** 代码在编辑器一侧的仓库根绝对路径。 */
    root: string;
    /** 按钮文案；默认「在 VS Code 打开」。多目标时必须写清楚是哪一个（本机 / okm182）。 */
    label?: string;
    /** Remote-SSH 主机别名；扩展处理器（`vscode://zjarlin.zj-opener/open`）靠它走远程分支。 */
    remote?: string;
}
export interface SourcePickerOptions {
    /** 切换快捷键；默认 `mod+shift+e`（macOS ⌘⇧E）。传 `null` 关闭。 */
    hotkey?: string | null;
    /** 本地 `.vue` 清单；默认读注入到 HTML 的那份。 */
    files?: () => string[];
    /** 仓库链接：给了就多一个「在仓库查看」。 */
    repo?: {
        baseUrl: string;
        branch?: string;
    };
    /** 打开编辑器的端点；默认 Vite 的 `/__open-in-editor`，传 `false` 关闭。 */
    editorEndpoint?: string | false;
    /**
     * 编辑器协议深链（生产环境唯一可用的「打开本机文件」方式）。
     *
     * 生产站点没有 dev server 的 `/__open-in-editor`，但编辑器协议是浏览器内置能力：
     * 点一下由操作系统拉起本机 VS Code，并（Remote-SSH 时）自动连到对应远程目录。
     *
     * 给数组时每个目标各出一颗按钮：同一个仓库常常有多个打开方式（本机 checkout、
     * okm182 上的远程目录、另一台机器上的镜像），它们的 `root` 各自不同，无法互推。
     */
    editorLink?: EditorLink | EditorLink[];
    /** 选中回调；插件用它联动宿主（例如把结果推进右栏）。 */
    onPick?: (picked: PickedDetail) => void;
    /** 激活状态变化回调。 */
    onChange?: (active: boolean) => void;
    /**
     * 结果卡片位置。
     *
     * 默认右下角；`bottom-center` 用于和「屏幕底部居中的悬浮入口」配合，
     * 卡片与入口同轴向上让开，不会被入口盖住。
     */
    cardPosition?: 'bottom-right' | 'bottom-center';
    /**
     * 命中这些元素的指针事件一律忽略（CSS 选择器）。
     *
     * 拾取器和宿主自己的悬浮入口同屏时，点入口按钮不应该被当成「拾取了一个元素」；
     * 选择器会在事件冒泡路径上逐层匹配，所以能穿透 Shadow DOM 找到宿主容器。
     */
    ignore?: string;
    /**
     * 当前页面的来源说明（宿主提供）。
     *
     * 配置驱动的页面根本没有 `.vue`，光靠元素标记只能回答「渲染在哪个壳里」；
     * 由宿主补一句「这一页的配置来自哪里」，用户才不会在壳文件里翻业务逻辑。
     */
    describePage?: (picked: PickedDetail) => PageOrigin | null;
    labels?: Partial<PickerLabels>;
}
/** 「上次用哪个目标打开源码」的存储键；按 origin 隔离，一个站点一条。 */
export declare const EDITOR_TARGET_STORAGE_KEY = "zjarlin:editor-target";
/** 目标的稳定标识：`id` → `label` → `base+root`。 */
export declare function editorLinkId(link: EditorLink): string;
/** 读取记住的目标标识；隐私模式/配额问题一律当作没记住。 */
export declare function readEditorTarget(): string | null;
/** 记住目标；写不进去也不影响本次使用。 */
export declare function rememberEditorTarget(link: EditorLink): void;
/**
 * 决定按钮顺序：记住的目标排第一，其余按宿主声明顺序。
 *
 * 为什么不用 `location.hostname` 自动判定：它只表示「这个页面从哪台机器发出来」，
 * 与「浏览器跑在哪台机器上」无关（局域网里两台机器都用 `192.168.31.151:5179` 访问）。
 * 猜错就会把人送到另一台机器上打开编辑器，因此只认「上一次真的点过哪个」。
 *
 * 第一个永远是默认动作（组件链点击、主按钮）用的目标：选一次，之后不必再挑。
 */
export declare function orderEditorLinks(links: readonly EditorLink[], remembered?: string | null): EditorLink[];
/** 读取注入到 HTML 的清单；没有就返回空数组（拾取器依然可用）。 */
export declare function readManifest(doc?: Document): string[];
/** 元素在 DOM 里的可读路径：用于人工确认「点的是哪一个」。 */
export declare function describePath(element: Element): string;
export interface SourcePicker {
    enable(): void;
    disable(): void;
    toggle(): void;
    readonly active: boolean;
    destroy(): void;
}
/**
 * 创建拾取器。默认不激活，调用 `enable()` 后才接管指针。
 *
 * 只捕获事件、不改页面 DOM：悬停画一个覆盖框，点击阻止默认行为并出卡片，
 * 滚动、键盘输入、表单交互都不受影响。
 */
export declare function createSourcePicker(options?: SourcePickerOptions): SourcePicker;
/** 仓库链接：`https://github.com/me/repo/blob/main/src/x.vue#L12`。 */
export declare function repoUrl(repo: {
    baseUrl: string;
    branch?: string;
}, location: SourceLocation): string;
/**
 * `base` 是否指向编辑器自带协议（`vscode://file` / `vscode://vscode-remote/...`）。
 *
 * 这两种由编辑器自己按路径解析 `:行:列`；其余一律当成自定义协议处理器，
 * 改用查询串传参（处理器需要显式的 `root` / `file` / `line` / `column`）。
 */
export declare function isEditorProtocolBase(base: string): boolean;
/** 从 `vscode://vscode-remote/ssh-remote+<主机>/<目录>` 里取出主机别名。 */
export declare function remoteFromBase(base: string): string | undefined;
/**
 * 工程深链：`<base><仓库根>`。
 *
 * VS Code 的 `vscode://file/<目录>` / `vscode://vscode-remote/<主机>/<目录>` 会把目录
 * 当作工作区打开（资源管理器根目录就是它）。文件深链不带这层语义，所以两者必须分开。
 */
export declare function editorFolderUrl(link: EditorLink): string;
/**
 * 编辑器深链：`<base><仓库根>/<相对路径>:行:列`。
 *
 * 路径整体逐段编码（保留 `/`），中文目录、空格都能被编辑器正确解析；
 * `:行:列` 放在末尾，与编辑器 CLI 的 `file:line:column` 一致。
 */
export declare function editorLinkUrl(link: EditorLink, location: SourceLocation): string;
