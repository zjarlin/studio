# 前端编译器使用指南

## 公共入口与边界

仓库依赖 `//studio/lib/common/compiler/frontend`。`FrontendSourceCompiler.compile(model, modelsByCode)` 消费 `lowcode-metadata` LSI，返回确定性的源码文件；`FrontendSourceWorkspace(path).materialize(compilations)` 只替换生成标记覆盖的目录，保护手写代码。不得把具体业务 HTTP 调用塞进编译器。

## 详情面板

`LsiLowcodeDetailTab("assembly", "装配", CUSTOM_PANEL, componentKey = "example.assembly")` 生成宿主 `@/components/DetailWorkspacePanel/index.vue` 的调用。宿主必须实现注册表，并提供对应组件。面板接收 `owner: { modelCode, id }` 和 `record`，可以发出 `refresh`。`componentKey` 仅是注册键，不能是源码路径；无须填写表格列或页面查询参数。切换非当前页签时面板被卸载，组件负责清理订阅及定时器。

## 配置与验证

展示文案统一读取 `routeConfig.displayName`，空值或纯空白回退到模型 `name`。Studio 的模型 → Controller 路由 → 显示名称可配置它；菜单、列表标题、分类树、表单与详情标题以及继承字段标签共用该规则。不要在生成器硬编码裁掉某个业务前缀。配置变化后重新生成页面与应用菜单迁移；模型编码、类名和 API 路径不随显示名称改变。

没有数据库或服务器运行依赖；元数据由调用方提供。从包含 Studio 模块的工作区根目录运行 `./studio/kotlin test -m frontend`。修改契约时同步 `LsiLowcodeDetailTab`、JSON reader、共享传输模型及客户端契约生成。参考 `FrontendSourceCompilerTest` 的自定义详情面板和多来源工作台用例。

`routeConfig.listHiddenFields` 可隐藏标量列表列及树节点附加字段，包含从父模型继承的字段；不改变查询、表单、详情或 API 写入字段。空集合沿用 `listVisible`，不存在的字段拒绝生成。名称列默认最小宽度 240，保留溢出提示。不要为隐藏继承字段去改变实体继承或删除业务字段；通过 PostgreSQL 元数据配置后重新物化。

自定义面板可选暴露 `beforeLeave(): Promise<boolean>`。宿主 `DetailWorkspacePanel` 透传该生命周期钩子；生成工作台在切换页签和关闭对话框前等待它，返回 false 保留当前页面。面板注册可附带固定 props，使多个元数据子页复用同一业务上下文组件。历史列表等只读页面优先配置 `REST_PAGE`，接口遵循已有宿主 `pageNo/pageSize -> list/total` 契约。

生成表单按创建／更新模式选择元数据中可写、持久化的字段及关联 `inputProperty`，提交时只投影这些字段和更新 ID。禁止把详情接口返回的关联对象图整体回传。隐藏或只读关联不得出现在写入白名单中；改变必填规则时同步 `formRequiredFields`，避免要求用户填写无法编辑的字段。

表单在显示前进入 loading，关联选项、树、详情及自定义控件全部加载完成后才解除；提交入口同时检查 loading，防止查询尚未完成时覆盖资产资料。

列表页查询面板按元数据顺序渲染筛选控件，最多常显 3 个条件，其余折叠到「展开」；名称查询条件（`fieldCode = "name"`，由模型显示名约定映射）始终常显，不参与折叠，也不能把名称过滤藏进「展开」。条件总数不超过常显上限时不渲染「展开」开关。

生成表格统一使用 `RowNumberSourceRenderer` 输出“行号”：显示 `#1`、`#2`，分页时按 `(pageNo - 1) * pageSize + index + 1` 连续计数，无分页关联子表从 `#1` 开始。主键 `id` 不作为可见列，详情子表显式声明的 `id` 列也由行号替代；业务编号字段保留。行号不写入模型、请求或记录，不得替换编辑、删除、选择和树节点所使用的真实 ID。修复后必须通过生成入口重新物化宿主页面，不能手改生成文件。

## 聚合工作台资料编辑

`detailWorkspace.imageProperty` 指向可编辑的图片上传字段，`imagePosition` 支持 `LEFT`（默认）和 `RIGHT`，`summaryColumns` 为 1–4，默认 3。Studio 的 Controller 路由 → 工作台资料布局提供对应配置；例如 `{ "imageProperty": "photo", "imagePosition": "LEFT", "summaryColumns": 3 }`。首图没有配置时使用普通字段位置。字段和列数无效必须拒绝生成，不能静默丢字段。

AUTO/WORKSPACE 的可更新模型仅生成“编辑”行操作。详情工作台把基本信息做成**第一个页签**（`name="basic"`，默认页签），子对象页签（装配、连接、点位等）在保存基本信息拿到 id 前 `:disabled`，因此新建时也直接落在可填写的基本信息页，不再靠页签上方的表单或“保存基本信息后可维护子对象”空态兜底。基本信息页签复用同一 Form 组件和状态：摘要字段直接编辑，必填字段补入摘要，其余字段并入同一张基本信息栅格（长文本独占整行，不再折叠为“更多信息”）；Form 以 `showTitle=false` 渲染，标题由页签承担，操作条只剩保存/重置。只读入口也复用该资料区并禁止写入；GET-only 模型仍可查看。新增后保存更新已有身份，不能再次 CREATE；保存基本信息后保留当前子页签。切换页签与关闭对话框都先检查资料草稿再调用子面板 beforeLeave（`leavePanel` 统一收口，关闭不再重复询问）；子面板刷新不得重载覆盖资料草稿。字段控件继续复用通用渲染和写入白名单。

修改此能力运行 `./studio/kotlin test -m frontend -m lowcode-metadata`，再重新生成宿主 Vue 页面，并实测打开、校验、保存、关闭提醒及图片位置。

工作台地图向宿主 `AMap` 组件传入 `active`：折叠时仅保留 `form` 草稿，不初始化零尺寸地图；展开再初始化/调整尺寸。日期字段默认不使用空字符串，提交时空值归一为 null，日期时间归一为 ISO，避免新建资产被后端日期解析拒绝。

CUSTOM_PANEL 的 refresh 同步服务端详情和外层列表，Form 通过 record 只刷新只读摘要；不得用 open/reset 覆盖基本信息中未保存的输入。此规则也适用于没有编辑表单的只读工作台。

## 名称转拼音业务标识

新建表单默认对字符串 `identifier`、`code`、以 `Key` 结尾及 `key=true`（自然键）的字段从 `name` 生成不带声调的小驼峰拼音；主键和名称自身排除。宿主需要安装 `pinyin-pro`。用户在标识控件输入后停止联动（清空也属于手改），重新打开新建表单会重置；编辑及预填标识保持原值。

路由元数据 `autoIdentifier=false` 关闭默认推导；`identifierSources={"identifier":"title","code":null}` 指定来源或关闭某个字段。显式映射优先于默认推导。目标须为可创建的字符串字段，来源须为不同的可见字符串字段，无效映射拒绝生成。Studio 模型表单提供默认开关与字段覆盖规则，配置后重新生成页面。拼音只负责填充，唯一性仍由后端约束验证，不在前端擅自拼接随机后缀。
