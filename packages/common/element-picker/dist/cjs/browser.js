"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.rememberEditorTarget = exports.readEditorTarget = exports.EDITOR_TARGET_STORAGE_KEY = exports.EDITOR_PROJECT_STORAGE_KEY = void 0;
exports.editorLinkId = editorLinkId;
exports.readEditorProject = readEditorProject;
exports.rememberEditorProject = rememberEditorProject;
exports.orderEditorLinks = orderEditorLinks;
exports.readManifest = readManifest;
exports.describePath = describePath;
exports.createSourcePicker = createSourcePicker;
exports.repoUrl = repoUrl;
exports.isEditorProtocolBase = isEditorProtocolBase;
exports.remoteFromBase = remoteFromBase;
exports.editorFolderUrl = editorFolderUrl;
exports.editorLinkUrl = editorLinkUrl;
// 浏览器端拾取器：像 Chrome 的「检查元素」一样，用鼠标点一下就知道这块 DOM 写在哪。
//
// 只在需要时创建（`createSourcePicker()`），关掉后不残留监听。
// 视觉层跑在 Shadow DOM 里：业务页面的通配样式与 Element Plus 的 reset 都影响不到它，
// 它自己也不会覆盖页面任何样式；覆盖框与提示都用 `pointer-events: none`。
const location_js_1 = require("./location.js");
/**
 * 「上次用哪条工程路径打开源码」的存储键；按 origin 隔离，一个站点一条。
 *
 * 字符串保留 `editor-target`：0.1.0 已经写进用户浏览器了，改名等于让所有人的
 * 选择突然忘记一次，而这个值本身没有对错，不值得为文案改名付这个代价。
 */
exports.EDITOR_PROJECT_STORAGE_KEY = 'zjarlin:editor-target';
/**
 * 旧名字，保留导出以兼容已发布的 0.1.0 调用方。
 * @deprecated 用 {@link EDITOR_PROJECT_STORAGE_KEY}
 */
exports.EDITOR_TARGET_STORAGE_KEY = exports.EDITOR_PROJECT_STORAGE_KEY;
/** 工程路径条目的稳定标识：`id` → `label` → `base+root`。 */
function editorLinkId(link) {
    return link.id ?? link.label ?? `${link.base}|${link.root}`;
}
/** 读取记住的工程路径标识；隐私模式/配额问题一律当作没记住。 */
function readEditorProject() {
    try {
        return localStorage.getItem(exports.EDITOR_PROJECT_STORAGE_KEY) || null;
    }
    catch {
        return null;
    }
}
/** 记住选中的工程路径；写不进去也不影响本次使用。 */
function rememberEditorProject(link) {
    try {
        localStorage.setItem(exports.EDITOR_PROJECT_STORAGE_KEY, editorLinkId(link));
    }
    catch {
        /* 存储不可用：只是下次不记得，不是错误 */
    }
}
/**
 * @deprecated 用 {@link readEditorProject}。保留是为了不破坏已发布的 0.1.0 调用方。
 *
 * 读的是同一个存储键，所以新旧名字互相认得对方写下的值。
 */
exports.readEditorTarget = readEditorProject;
/**
 * @deprecated 用 {@link rememberEditorProject}。保留是为了不破坏已发布的 0.1.0 调用方。
 */
exports.rememberEditorTarget = rememberEditorProject;
/**
 * 决定顺序：记住的那条工程路径排第一，其余按宿主声明顺序。
 *
 * 为什么不用 `location.hostname` 自动判定：它只表示「这个页面从哪台机器发出来」，
 * 与「这份代码在本机还是远程目录里」无必然关系（局域网里两台机器都用
 * `192.168.31.151:5179` 访问同一个 dev server）。猜错就是拿错的 root 去拼路径、
 * 打开一个不存在的目录，因此只认「上一次真的点过哪条」。
 *
 * 第一个永远是默认动作（组件链点击、主按钮）用的路径：选一次，之后不必再挑。
 */
function orderEditorLinks(links, remembered = readEditorProject()) {
    if (!links.length)
        return [];
    const primary = (remembered && links.find((link) => editorLinkId(link) === remembered)) || links[0];
    return [primary, ...links.filter((link) => link !== primary)];
}
const DEFAULT_LABELS = {
    title: '元素定位',
    hint: '点击元素查看源码位置；Esc 退出，⌘/Ctrl+⇧+E 切换',
    empty: '该元素没有源码标记（来自第三方组件，或该元素由 JS 动态创建）',
    copy: '复制位置',
    copied: '已复制',
    open: '在编辑器打开',
    openInEditor: '在 VS Code 打开',
    pathHint: '用哪条路径定位：本地项目路径，或远程开发项目路径。两者都由这台电脑的 VS Code 打开',
    extensionHint: '需要先装一次 ZJ Opener 扩展：点不了说明还没装（见 element-picker/opener/install.sh）',
    ambiguous: '同名文件，需确认目录',
    repo: '在仓库查看',
    page: '这一页来自',
};
const MANIFEST_ID = 'source-locator-files';
const STYLE = `
:host { all: initial; }
.wrap { position: fixed; inset: 0; pointer-events: none; font: 500 12px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
.box { position: fixed; display: none; border: 1px solid #22d3ee; background: rgba(34, 211, 238, .14); box-shadow: 0 0 0 1px rgba(34, 211, 238, .35), 0 10px 30px rgba(8, 47, 73, .28); border-radius: 4px; }
.chip { position: fixed; display: none; max-width: min(72vw, 620px); padding: 5px 9px; border-radius: 7px; background: #0b1220; color: #e6f6ff; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; line-height: 1.45; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; box-shadow: 0 10px 28px rgba(2, 10, 25, .45); border: 1px solid rgba(34, 211, 238, .5); }
.chip b { color: #67e8f9; font-weight: 600; }
.chip small { display: block; color: #93a4bb; font-family: inherit; font-size: 10.5px; }
.card { position: fixed; right: 16px; bottom: 16px; width: min(420px, calc(100vw - 32px)); max-height: 60vh; overflow: auto; pointer-events: auto; background: #0b1220; color: #e6f6ff; border: 1px solid #22304a; border-radius: 14px; box-shadow: 0 24px 60px rgba(2, 10, 25, .55); padding: 14px 14px 12px; }
.card.bottom-center { left: 50%; right: auto; transform: translateX(-50%); bottom: 76px; width: min(560px, calc(100vw - 32px)); }
.head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 10px; }
.head strong { font-size: 12.5px; letter-spacing: .02em; }
.head button { all: unset; cursor: pointer; color: #93a4bb; font-size: 15px; line-height: 1; padding: 2px 5px; border-radius: 5px; }
.head button:hover { color: #e6f6ff; background: rgba(255, 255, 255, .08); }
.code { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 9px; background: #111c30; border: 1px solid #1d2b44; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11.5px; }
.code span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; }
.actions { display: flex; flex-wrap: wrap; gap: 6px; margin: 10px 0 4px; }
.actions button { all: unset; cursor: pointer; padding: 5px 10px; border-radius: 8px; background: #17253c; color: #cfe3ff; font-size: 11.5px; border: 1px solid #24344f; }
.actions button:hover { background: #1d2f4a; border-color: #2f4767; }
.actions button.primary { background: linear-gradient(135deg, #2563eb, #06b6d4); border-color: transparent; color: #06121f; font-weight: 700; }
.actions a { text-decoration: none; }
.actions a.btn { cursor: pointer; padding: 5px 10px; border-radius: 8px; background: #17253c; color: #cfe3ff; font-size: 11.5px; border: 1px solid #24344f; }
.actions a.btn:hover { background: #1d2f4a; border-color: #2f4767; }
.actions a.btn.primary { background: linear-gradient(135deg, #2563eb, #06b6d4); border-color: transparent; color: #06121f; font-weight: 700; }
.actions select.project { all: unset; cursor: pointer; padding: 5px 9px; border-radius: 8px; background: #17253c; color: #9fb6d4; font-size: 11px; border: 1px dashed #2f4767; max-width: 190px; text-overflow: ellipsis; }
.actions select.project:hover { border-color: #3b82f6; color: #dbeafe; }
.origin { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px; margin: 10px 0 0; padding: 7px 9px; border-radius: 9px; background: rgba(37, 99, 235, .12); border: 1px solid rgba(37, 99, 235, .3); font-size: 11.5px; }
.origin-label { color: #93a4bb; flex: none; }
.origin-value { color: #cfe3ff; font-weight: 600; }
.origin-detail { flex-basis: 100%; color: #7f93ad; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; word-break: break-all; }
.origin-file { all: unset; cursor: pointer; flex-basis: 100%; color: #67e8f9; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; word-break: break-all; }
.origin-file:hover { text-decoration: underline; }
.list { margin: 12px 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 2px; }
.list li { display: flex; align-items: baseline; gap: 8px; padding: 5px 7px; border-radius: 7px; font-size: 11.5px; }
.list li.local { cursor: pointer; }
.list li.local:hover { background: rgba(34, 211, 238, .12); }
.list li.current { background: rgba(37, 99, 235, .28); }
.list .name { color: #e6f6ff; font-weight: 600; flex: none; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.list .file { color: #7f93ad; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tip { color: #7f93ad; font-size: 10.5px; margin: 8px 0 0; line-height: 1.6; }
.path { color: #64748b; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; margin-top: 8px; word-break: break-all; }
.warn { color: #fbbf24; font-size: 10.5px; margin: 8px 0 0; }
.hint { color: #7f93ad; font-size: 10.5px; line-height: 1.55; margin: 8px 0 0; }
.none { color: #93a4bb; font-size: 11.5px; line-height: 1.7; margin: 0; }
`;
/** 读取注入到 HTML 的清单；没有就返回空数组（拾取器依然可用）。 */
function readManifest(doc = document) {
    const node = doc.getElementById(MANIFEST_ID);
    if (!node?.textContent)
        return [];
    try {
        const parsed = JSON.parse(node.textContent);
        return Array.isArray(parsed) ? parsed.filter((item) => typeof item === 'string') : [];
    }
    catch {
        return [];
    }
}
/** 元素在 DOM 里的可读路径：用于人工确认「点的是哪一个」。 */
function describePath(element) {
    const parts = [];
    let node = element;
    while (node && parts.length < 6) {
        const tag = node.tagName.toLowerCase();
        const id = node.id ? `#${node.id}` : '';
        const cls = node.classList.length ? `.${[...node.classList].slice(0, 2).join('.')}` : '';
        parts.unshift(`${tag}${id}${cls}`);
        node = node.parentElement;
    }
    return parts.join(' > ');
}
function matchesHotkey(event, hotkey) {
    const parts = hotkey.toLowerCase().split('+');
    const key = parts.pop() ?? '';
    if (event.key.toLowerCase() !== key)
        return false;
    const mac = /mac|iphone|ipad/i.test(navigator.platform);
    const wantMod = parts.includes('mod');
    const wantCtrl = parts.includes('ctrl') || (wantMod && !mac);
    const wantMeta = parts.includes('meta') || (wantMod && mac);
    if (parts.includes('shift') !== event.shiftKey)
        return false;
    if (parts.includes('alt') !== event.altKey)
        return false;
    if (wantCtrl !== event.ctrlKey)
        return false;
    if (wantMeta !== event.metaKey)
        return false;
    return true;
}
function escapeHtml(text) {
    return text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
}
/**
 * 创建拾取器。默认不激活，调用 `enable()` 后才接管指针。
 *
 * 只捕获事件、不改页面 DOM：悬停画一个覆盖框，点击阻止默认行为并出卡片，
 * 滚动、键盘输入、表单交互都不受影响。
 */
function createSourcePicker(options = {}) {
    // 老调用方可能还在传 `labels.targetHint`（0.1.0 的名字）：认它，新名字优先。
    const overrides = options.labels ?? {};
    const labels = {
        ...DEFAULT_LABELS,
        ...overrides,
        pathHint: overrides.pathHint ?? overrides.targetHint ?? DEFAULT_LABELS.pathHint,
    };
    const hotkey = options.hotkey === undefined ? 'mod+shift+e' : options.hotkey;
    const editorEndpoint = options.editorEndpoint ?? '/__open-in-editor';
    // 同一份仓库常有两处落点（本地项目路径、Remote-SSH 的远程开发项目路径），root 不同、
    // 无法互推，因此按数组出一个路径选择器；单值当作只有一条。
    const declaredLinks = options.editorLink
        ? Array.isArray(options.editorLink)
            ? options.editorLink
            : [options.editorLink]
        : [];
    // 顺序 = 上次选过的那条排第一，其余按声明顺序。
    // 每次渲染都重算：用户在卡片里换路径后，主按钮要立刻跟着换，不能沿用创建时的快照。
    let editorLinks = orderEditorLinks(declaredLinks);
    const files = options.files ?? (() => readManifest());
    // `/__open-in-editor` 只有 Vite dev server 提供；生产站点上点了只会 404。
    // 因此先探测一次，不可用就不显示按钮，而不是给一个点了没反应的入口。
    let editorReady = null;
    void probeEditor();
    async function probeEditor() {
        if (editorEndpoint === false) {
            editorReady = false;
            return;
        }
        try {
            const response = await fetch(editorEndpoint, { method: 'GET' });
            // dev server 对缺少 file 参数的请求返回 400，说明端点存在；
            // 生产 SPA 兜底会返回 index.html（200 但 content-type 是 html）。
            editorReady = response.status === 400 || response.status === 200 && !/text\/html/.test(response.headers.get('content-type') ?? '');
        }
        catch {
            editorReady = false;
        }
    }
    let active = false;
    let host = null;
    let shadow = null;
    let layer = null;
    let box = null;
    let chip = null;
    let card = null;
    let hovered = null;
    let hoverDetail = null;
    let resolveFile = null;
    function resolver() {
        resolveFile ??= (0, location_js_1.createFileResolver)(files());
        return resolveFile;
    }
    function pick(element) {
        const location = (0, location_js_1.locateElement)(element, location_js_1.SOURCE_ATTRIBUTE);
        const chain = (0, location_js_1.componentChain)(element, { resolve: resolver() });
        const basename = location ? (location.file.split('/').pop() ?? location.file) : null;
        const candidates = basename ? (0, location_js_1.filesNamed)(files(), basename) : [];
        // 配置驱动的页面（`<SchemaPage page-key="system.user">`）把业务定义写在 props 里，
        // 只报「渲染壳在 CrudPage.vue」等于没说，因此顺手把 key 一起带出去。
        const keys = new Set();
        const names = new Set();
        for (const props of (0, location_js_1.instanceProps)(element)) {
            for (const field of ['pageKey', 'page-key']) {
                const value = props[field];
                if (typeof value === 'string' && value)
                    keys.add(value);
            }
            const routeName = props.routeName ?? props['route-name'];
            if (typeof routeName === 'string' && routeName)
                names.add(routeName);
        }
        return {
            location,
            chain,
            schemaKeys: [...keys],
            routeNames: [...names],
            path: describePath(element),
            candidates: candidates.length > 1 ? candidates : [],
        };
    }
    function ensureLayer() {
        if (layer)
            return;
        host = document.createElement('div');
        host.setAttribute('data-source-picker', '');
        host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483000';
        shadow = host.attachShadow({ mode: 'open' });
        const style = document.createElement('style');
        style.textContent = STYLE;
        layer = document.createElement('div');
        layer.className = 'wrap';
        box = document.createElement('div');
        box.className = 'box';
        chip = document.createElement('div');
        chip.className = 'chip';
        layer.append(box, chip);
        shadow.append(style, layer);
        document.body.append(host);
    }
    function paint() {
        if (!hovered || !hoverDetail || !box || !chip)
            return;
        const rect = hovered.getBoundingClientRect();
        const visible = rect.width > 0 && rect.height > 0;
        box.style.display = visible ? 'block' : 'none';
        box.style.left = `${rect.left}px`;
        box.style.top = `${rect.top}px`;
        box.style.width = `${rect.width}px`;
        box.style.height = `${rect.height}px`;
        const detail = hoverDetail;
        const where = detail.location ? (0, location_js_1.formatLocation)(detail.location) : labels.empty;
        // 优先显示「与这段 DOM 同文件」的组件：那才是真正写这行模板的地方；
        // 最外层组件（App/Layout）对定位没有帮助。
        const owner = detail.chain.find((frame) => frame.file && frame.file === detail.location?.file) ?? detail.chain[0];
        const sub = owner ? `${owner.name}${owner.file ? ` · ${owner.file}` : ''}` : detail.path;
        chip.innerHTML = `<b>${escapeHtml(where)}</b><small>${escapeHtml(sub)}</small>`;
        chip.style.display = 'block';
        const width = chip.offsetWidth;
        const height = chip.offsetHeight;
        const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
        // 上方放得下就放上方（留 8px 间隔，不压住元素本身），否则落到元素下方。
        const above = rect.top - height - 8;
        const top = above >= 8 ? above : Math.min(rect.bottom + 8, window.innerHeight - height - 8);
        chip.style.left = `${left}px`;
        chip.style.top = `${top}px`;
    }
    function targetOf(event) {
        const path = event.composedPath();
        // 宿主的悬浮入口（Shadow DOM 里）也要能点：沿事件路径逐层匹配，而不是只看最内层节点。
        if (options.ignore) {
            for (const node of path) {
                if (node instanceof Element && node.matches(options.ignore))
                    return null;
            }
        }
        const node = path[0];
        if (!(node instanceof Element))
            return null;
        // 拾取器自己的结果卡片也挂在 Shadow DOM 里：`host.contains()` 只沿光 DOM 子树判，
        // 穿不过 Shadow 边界，所以点卡片上的「复制位置」会被当成页面元素再拾取一次，
        // 顺便吞掉这次点击（表现：卡片内容变成「没有源码标记」）。
        // 事件路径里只要出现自己的宿主（含光 DOM 子节点）就不算拾取。
        if (host) {
            for (const item of path) {
                if (item === host)
                    return null;
                if (item instanceof Element && host.contains(item))
                    return null;
            }
        }
        return node;
    }
    function setHovered(element) {
        if (element === hovered)
            return;
        hovered = element;
        // 组件链解析是这里最贵的一步，只在「换元素」时做，滚动时只重算坐标。
        hoverDetail = element ? pick(element) : null;
        paint();
    }
    function onPointerMove(event) {
        setHovered(targetOf(event));
    }
    /** 滚动与缩放时元素自身没变，但它在视口里的位置变了：只重画，不重解析。 */
    function onReposition() {
        if (hovered)
            paint();
    }
    function onClick(event) {
        const element = targetOf(event);
        if (!element)
            return;
        event.preventDefault();
        event.stopPropagation();
        // 按住快捷键点击 = 只定位不打断原交互；普通点击在拾取模式下当然要拦。
        setHovered(element);
        renderCard(pick(element));
    }
    /**
     * 激活态只处理 Esc：先关结果卡片，再退出拾取。
     *
     * 切换键故意不在这里处理——全局监听已经接管，两处都响应会让一次按键开关两次，
     * 表现成「按了没反应」。
     */
    function onKeydown(event) {
        if (event.key !== 'Escape')
            return;
        event.preventDefault();
        if (card) {
            card.remove();
            card = null;
            return;
        }
        disable();
    }
    function renderCard(detail) {
        ensureLayer();
        editorLinks = orderEditorLinks(declaredLinks);
        card?.remove();
        const panel = document.createElement('div');
        panel.className = options.cardPosition === 'bottom-center' ? 'card bottom-center' : 'card';
        const head = document.createElement('div');
        head.className = 'head';
        const title = document.createElement('strong');
        title.textContent = labels.title;
        const close = document.createElement('button');
        close.type = 'button';
        close.title = '关闭';
        close.textContent = '×';
        close.addEventListener('click', () => {
            panel.remove();
            card = null;
        });
        head.append(title, close);
        panel.append(head);
        if (detail.location) {
            const code = document.createElement('div');
            code.className = 'code';
            const text = document.createElement('span');
            text.textContent = (0, location_js_1.formatLocation)(detail.location);
            code.append(text);
            panel.append(code);
            const actions = document.createElement('div');
            actions.className = 'actions';
            const copy = document.createElement('button');
            copy.type = 'button';
            copy.className = 'primary';
            copy.textContent = labels.copy;
            copy.addEventListener('click', () => {
                void copyText((0, location_js_1.formatLocation)(detail.location)).then(() => {
                    copy.textContent = labels.copied;
                    setTimeout(() => (copy.textContent = labels.copy), 1200);
                });
            });
            actions.append(copy);
            // 「打开源码」只有一个常驻入口——永远是**这台电脑的 VS Code**。
            // 配了两条工程路径（本地 / 远程开发）时，收进旁边的路径选择，
            // 不并排摆 N 颗按钮：同一动作摆两个入口，用户还得猜哪个是正路。
            //
            // 必须是真实 `<a href>`，不能用 `window.location.href`：Chrome 把「跳外部协议」
            // 当作用户手势驱动的导航，由链接默认行为发起时才算数，脚本赋值会被静默丢弃
            // （表现：点了没反应）；反过来 `<a>` 第一次允许后同源不再弹确认框。
            if (editorLinks.length) {
                const primary = editorLinks[0];
                const open = document.createElement('a');
                open.className = 'btn primary';
                open.href = editorLinkUrl(primary, detail.location);
                open.textContent = labels.openInEditor;
                open.title = primary.label ? `${primary.label}\n${open.href}` : open.href;
                open.addEventListener('click', () => rememberEditorProject(primary));
                actions.append(open);
                if (editorLinks.length > 1) {
                    // 只是「用哪一份工程副本的绝对路径」：本地 checkout 与 Remote-SSH 远程目录
                    // 指向同一份代码的两个落点，打开它们的始终是这台电脑的 VS Code。
                    const pathSelect = document.createElement('select');
                    pathSelect.className = 'project';
                    pathSelect.title = labels.pathHint;
                    editorLinks.forEach((link, index) => {
                        const option = document.createElement('option');
                        option.value = String(index);
                        // 没有 label 就直接显示路径本身：反正选项的含义就是「哪一份工程根」，
                        // 编个「工程路径 1/2」反而要用户点开才知道区别。
                        option.textContent =
                            link.label ?? (link.remote ? `${link.remote}:${link.root}` : link.root);
                        pathSelect.append(option);
                    });
                    pathSelect.addEventListener('change', () => {
                        const next = editorLinks[Number(pathSelect.value)];
                        if (!next)
                            return;
                        // 选择即记住：重算顺序并重新渲染，主按钮的 href 立刻换成选中的路径。
                        rememberEditorProject(next);
                        editorLinks = orderEditorLinks(declaredLinks);
                        renderCard(detail);
                    });
                    actions.append(pathSelect);
                }
            }
            // dev server 有 `/__open-in-editor`，它比协议跳转更稳（不会被浏览器拦）。
            if (!editorLinks.length && editorReady !== false) {
                const open = document.createElement('button');
                open.type = 'button';
                open.textContent = labels.open;
                open.addEventListener('click', () => void openInEditor(detail.location));
                actions.append(open);
            }
            if (options.repo) {
                const link = document.createElement('a');
                link.href = repoUrl(options.repo, detail.location);
                link.target = '_blank';
                link.rel = 'noreferrer';
                const jump = document.createElement('button');
                jump.type = 'button';
                jump.textContent = labels.repo;
                link.append(jump);
                actions.append(link);
            }
            panel.append(actions);
            // 自定义协议处理器（如 `vscode://zjarlin.zj-opener/open`）需要这台电脑装过一次扩展；
            // 没装时浏览器什么都不会发生，所以把话说在前面，而不是让人以为按钮坏了。
            if (editorLinks.length && !isEditorProtocolBase(editorLinks[0].base)) {
                const hint = document.createElement('p');
                hint.className = 'hint';
                hint.textContent = labels.extensionHint;
                panel.append(hint);
            }
            if (detail.candidates.length > 1) {
                const warn = document.createElement('p');
                warn.className = 'warn';
                warn.textContent = `${labels.ambiguous}：${detail.candidates.join(' / ')}`;
                panel.append(warn);
            }
        }
        else {
            const none = document.createElement('p');
            none.className = 'none';
            none.textContent = labels.empty;
            panel.append(none);
        }
        const origin = options.describePage?.(detail) ?? null;
        if (origin) {
            const block = document.createElement('div');
            block.className = 'origin';
            const caption = document.createElement('span');
            caption.className = 'origin-label';
            caption.textContent = labels.page;
            const value = document.createElement('span');
            value.className = 'origin-value';
            value.textContent = origin.label;
            block.append(caption, value);
            if (origin.detail) {
                const extra = document.createElement('div');
                extra.className = 'origin-detail';
                extra.textContent = origin.detail;
                block.append(extra);
            }
            for (const file of origin.files ?? []) {
                const jump = jumpTo({ file, line: 1, column: 1 });
                if (!jump) {
                    const plain = document.createElement('div');
                    plain.className = 'origin-detail';
                    plain.textContent = file;
                    block.append(plain);
                    continue;
                }
                const link = document.createElement('button');
                link.type = 'button';
                link.className = 'origin-file';
                link.textContent = file;
                link.addEventListener('click', jump);
                block.append(link);
            }
            panel.append(block);
        }
        if (detail.chain.length) {
            const list = document.createElement('ul');
            list.className = 'list';
            detail.chain.forEach((frame, index) => {
                const item = document.createElement('li');
                if (index === 0)
                    item.classList.add('current');
                const jump = frame.file ? jumpTo({ file: frame.file, line: 1, column: 1 }) : null;
                if (jump)
                    item.classList.add('local');
                const name = document.createElement('span');
                name.className = 'name';
                name.textContent = `${index === 0 ? '▸ ' : ''}${frame.name}`;
                const file = document.createElement('span');
                file.className = 'file';
                file.textContent = frame.file ?? '—';
                item.append(name, file);
                if (jump)
                    item.addEventListener('click', jump);
                list.append(item);
            });
            panel.append(list);
        }
        const path = document.createElement('div');
        path.className = 'path';
        path.textContent = detail.path;
        panel.append(path);
        const tip = document.createElement('p');
        tip.className = 'tip';
        tip.textContent = labels.hint;
        panel.append(tip);
        layer?.append(panel);
        card = panel;
        options.onPick?.(detail);
    }
    /**
     * 「跳到这个文件」的动作；无可用通道时返回 null（调用方据此渲染成不可点的纯文本）。
     *
     * 优先级：编辑器协议深链（生产唯一可行）→ Vite 的 `/__open-in-editor`（仅 dev）。
     */
    function jumpTo(location) {
        if (editorLinks.length) {
            const primary = editorLinks[0];
            return () => {
                rememberEditorProject(primary);
                launchEditor(primary, location);
            };
        }
        if (editorReady === false)
            return null;
        return () => void openInEditor(location);
    }
    /**
     * 以「链接默认行为」发起到编辑器协议的跳转。
     *
     * 临时挂一个隐藏 `<a>` 再 `click()`：这是一次真实激活行为，浏览器不会像
     * `location.href = 'vscode://…'` 那样把它当成脚本导航丢弃。节点挂在拾取器自己的
     * 层里（Shadow DOM），这次合成点击的 composedPath 会带回宿主，`targetOf()` 因此
     * 直接跳过，不会再被当成「拾取了一个元素」。
     */
    function launchEditor(link, location) {
        const anchor = document.createElement('a');
        anchor.href = editorLinkUrl(link, location);
        anchor.rel = 'noreferrer';
        anchor.style.display = 'none';
        (layer ?? document.body).append(anchor);
        anchor.click();
        anchor.remove();
    }
    async function copyText(text) {
        try {
            await navigator.clipboard.writeText(text);
        }
        catch {
            const area = document.createElement('textarea');
            area.value = text;
            area.style.cssText = 'position:fixed;opacity:0';
            document.body.append(area);
            area.select();
            document.execCommand('copy');
            area.remove();
        }
    }
    async function openInEditor(location) {
        if (editorEndpoint === false)
            return;
        // Vite dev server 提供这个端点；生产站点没有它（404），此时退回复制路径。
        try {
            const response = await fetch(`${editorEndpoint}?file=${encodeURIComponent((0, location_js_1.formatLocation)(location))}`);
            if (response.ok)
                return;
        }
        catch {
            /* 落到复制 */
        }
        await copyText((0, location_js_1.formatLocation)(location));
    }
    function enable() {
        if (active)
            return;
        active = true;
        ensureLayer();
        document.documentElement.style.cursor = 'crosshair';
        window.addEventListener('pointermove', onPointerMove, true);
        window.addEventListener('click', onClick, true);
        window.addEventListener('keydown', onKeydown, true);
        window.addEventListener('scroll', onReposition, true);
        window.addEventListener('resize', onReposition);
        options.onChange?.(true);
    }
    function disable() {
        if (!active)
            return;
        active = false;
        document.documentElement.style.cursor = '';
        window.removeEventListener('pointermove', onPointerMove, true);
        window.removeEventListener('click', onClick, true);
        window.removeEventListener('keydown', onKeydown, true);
        window.removeEventListener('scroll', onReposition, true);
        window.removeEventListener('resize', onReposition);
        hovered = null;
        hoverDetail = null;
        card?.remove();
        card = null;
        if (box)
            box.style.display = 'none';
        if (chip)
            chip.style.display = 'none';
        options.onChange?.(false);
    }
    function toggle() {
        if (active)
            disable();
        else
            enable();
    }
    // 快捷键独立于激活状态挂一次：未激活时也要能唤醒。
    // 输入框里不抢键：用户正在打字时 ⌘⇧E 可能另有含义。
    const combo = hotkey;
    const globalHotkey = (event) => {
        if (!combo || !matchesHotkey(event, combo))
            return;
        const el = event.target;
        if (el instanceof HTMLElement && /^(input|textarea|select)$/i.test(el.tagName))
            return;
        event.preventDefault();
        toggle();
    };
    if (combo)
        document.addEventListener('keydown', globalHotkey);
    return {
        enable,
        disable,
        toggle,
        get active() {
            return active;
        },
        destroy() {
            disable();
            if (combo)
                document.removeEventListener('keydown', globalHotkey);
            host?.remove();
            host = null;
            shadow = null;
            layer = null;
            box = null;
            chip = null;
        },
    };
}
/** 仓库链接：`https://github.com/me/repo/blob/main/src/x.vue#L12`。 */
function repoUrl(repo, location) {
    const base = repo.baseUrl.replace(/\/$/, '');
    const branch = repo.branch ?? 'main';
    const file = (0, location_js_1.normalizeFile)(location.file) ?? location.file;
    return `${base}/blob/${encodeURIComponent(branch).replace(/%2F/g, '/')}/${file}#L${location.line}`;
}
/**
 * `base` 是否指向编辑器自带协议（`vscode://file` / `vscode://vscode-remote/...`）。
 *
 * 这两种由编辑器自己按路径解析 `:行:列`；其余一律当成自定义协议处理器，
 * 改用查询串传参（处理器需要显式的 `root` / `file` / `line` / `column`）。
 */
function isEditorProtocolBase(base) {
    return /^vscode:\/\/(file|vscode-remote)\b/i.test(base.replace(/\/+$/, ''));
}
/** 从 `vscode://vscode-remote/ssh-remote+<主机>/<目录>` 里取出主机别名。 */
function remoteFromBase(base) {
    const match = /^vscode:\/\/vscode-remote\/ssh-remote\+([^/]+)/i.exec(base);
    return match ? decodeURIComponent(match[1]) : undefined;
}
/** 自定义协议处理器的链接：参数放查询串，处理器自己决定怎么开。 */
function handlerUrl(link, location) {
    const base = link.base.replace(/\/+$/, '');
    const params = new URLSearchParams();
    params.set('root', link.root);
    if (location) {
        params.set('file', (0, location_js_1.normalizeFile)(location.file) ?? location.file);
        params.set('line', String(location.line));
        params.set('column', String(location.column));
    }
    // 远程工程路径必须显式给 `remote`：自定义协议的 base 里没有主机信息，
    // 而编辑器自带协议的那两种形态走的是路径分支，根本到不了这里。
    if (link.remote)
        params.set('remote', link.remote);
    return `${base}?${params.toString()}`;
}
/**
 * 工程深链：`<base><仓库根>`。
 *
 * VS Code 的 `vscode://file/<目录>` / `vscode://vscode-remote/<主机>/<目录>` 会把目录
 * 当作工作区打开（资源管理器根目录就是它）。文件深链不带这层语义，所以两者必须分开。
 */
function editorFolderUrl(link) {
    if (!isEditorProtocolBase(link.base))
        return handlerUrl(link, null);
    const base = link.base.replace(/\/+$/, '');
    const root = link.root.replace(/\\/g, '/').replace(/\/+$/, '');
    return `${base}${encodeURI(root).replace(/#/g, '%23').replace(/\?/g, '%3F')}`;
}
/**
 * 编辑器深链：`<base><仓库根>/<相对路径>:行:列`。
 *
 * 路径整体逐段编码（保留 `/`），中文目录、空格都能被编辑器正确解析；
 * `:行:列` 放在末尾，与编辑器 CLI 的 `file:line:column` 一致。
 */
function editorLinkUrl(link, location) {
    if (!isEditorProtocolBase(link.base))
        return handlerUrl(link, location);
    const base = link.base.replace(/\/+$/, '');
    const root = link.root.replace(/\\/g, '/').replace(/\/+$/, '');
    const file = (0, location_js_1.normalizeFile)(location.file) ?? location.file;
    const absolute = `${root}/${file}`;
    return `${base}${encodeURI(absolute).replace(/#/g, '%23').replace(/\?/g, '%3F')}:${location.line}:${location.column}`;
}
