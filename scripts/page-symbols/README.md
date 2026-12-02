# 现有界面源码资产迁移

目标是原有405个Vue/TSX入口与796份闭包源文件。入口来自现有`pages.ts`、Vue `v-meta`、共享组件及宿主页面扫描；迁移器自建适配器单列`generatedAdapters`，不会回灌到原始总账。原始`packages/*.json`逐字归档，清单保存SHA-256与依赖边；编辑后的宿主源码不能悄悄替换历史输入，已登记源码删除后会由`archive-source.mjs`从原稿归档恢复并校验SHA-256。显式覆盖稿和`newSource`必须真实存在且hash匹配，不能静默回退历史基线。

本地可做编辑、静态检查与 `node --test` 用例；编译产物、浏览器和数据库验收在 182 隔离环境运行，不连接生产库。当前正确任务目录是`/opt/page-symbol-assets-20261113`，SSH地址及主机身份见`RESUME.md`；不要向另一台同名主机写入。

## 状态与证据

- `needs-host-adaptation`/`adaptation-blocked`：仍缺已识别能力，原始归档不等于可运行资产。
- `compile-blocked`：真实编译失败，保留完整诊断，不删源码或伪造依赖绕过。
- `compiled-awaiting-browser-verification`：真实生成SYMBOL与SCREEN，经符号/画布模型校验；并不等于完整业务页面运行通过。
- `browserVerifiedCodes`：只授予与最终产物hash一致、断言数量符合显式配置、全部断言通过且无页面错误或外部请求的资产。部分通过、脚本中断、旧版本证据都不能计绿。

主批264个候选已经结束：228编译成功、36编译阻塞；另141条静态阻塞。后续SCSS、工作区包、ECharts、SVG、只读路由等补充独立输出，成功版本覆盖同一原稿的早期失败。具体当前计数与未完成项以最新统一包的`sourceClassification`及`remaining-blockers-*.json`为准，不把编译成功数冒充405项全部完成。

## 适配能力与边界

`adapt.mjs`解析真实auto-import声明、全局组件、具名re-export及workspace包exports，生成显式引用。版本来自源码所属包、实际安装与lockfile；私有workspace包解析为本地源码，不送往公共CDN。原文件不改，转换记录单列。

`host-api-assets.mjs`把可证明的真实调用转换为`transport: 'host'`接口资产。当前513个调用中459个可映射、去重407API，54个调用仍阻塞。原URL插值只编码一次；少数动态地址只有通过完整有限调用集证明才映射，任意URL代理不开放。映射保留JSON形状及真实异常行为。

静态下载已接入：17个调用映射为Blob接口，`saveFile`仅消费原API返回的Blob票据。上传已有4个静态调用映射multipart，保留原FormData顺序、重复字段和字节；动态URL/上传进度仍需专门能力。核心另提供`exportFile`处理源码生成Blob，但原页面的导出调用点必须明确适配并验收，不能因核心有方法便宣称所有导出可用。

`bootstrap.mjs`创建沙箱自己的Vue与真实vue-i18n、宿主词条、主题、UnoCSS和离线Iconify。没有伪造Pinia或身份数据；账号令牌仅由宿主真实HTTP链注入，不进入图元。所需权限/字典加载成功后才挂业务页。

权限适配复用permission-meta指令转换与原权限判定函数，初始拒绝。已有原告警、字典、岗位等浏览器证据覆盖放行、无权限、身份切换重建；普通状态更新保留实例。证据范围只属于对应页面，不扩展到全部权限页面。

只读路由模式使用`bootstrap.mjs ... <id> readonly-route`及真实宿主路由快照。只支持运行时`useRoute`读取；name/path改变重挂实例，query/hash在同实例更新。无效快照明确错误，导航调用明确拒绝；该模式不创建内存路由。默认模式仍可为无宿主路由需求的组件提供基础路由上下文，不能据此声称跨页面导航已经接通。

Sass适配使用实际Dart Sass，保存完整原样式、生成CSS、两边hash和编译器版本。支持包内外部style src；资源依赖不能静默删除，内嵌图片仍经核心CSS规则校验。PNG/GIF原字节与静态SVG保真转为data URI，SVG保留中文标识与本地渐变，拒绝脚本、活动属性和外部资源。它们是图片资源，不是删除行为后的占位图。

ECharts使用公共可信运行时及子路径导出，同一个实例承载原`use(...)`注册。原iot/home已编译，完整原页面浏览器验收仍独立记录；抽取图表夹具的证据不能套到完整页面。AgGrid、ElementUI及deep-chat的实际动态Function、Monaco worker、Vite资源模块、部分私有上下文等仍有明确阻塞。

输入契约单列required props、函数、expose及slots；嵌套函数类型不保证全部解析，`no-required-props-detected`不等于任意宿主上下文都可JSON序列化。

## 盘点与校验

```sh
node studio/scripts/page-symbols/build.mjs    # 扫源码 → 写 output/page-symbol-assets/
node studio/scripts/page-symbols/verify.mjs   # 建完之后逐条核对归档完整性
```

输出默认落在**仓库根的 `output/page-symbol-assets/`**（已被根 `.gitignore` 的 `output` 覆盖），
不是 `ui/scripts/**` —— 那里是源码目录。这份产物是 406 份「入口 → 源码闭包」归档 + 一份
manifest（约 90 MB），每次 `verify.mjs` 都会整份重写：它是**盘点快照**，不是事实源，
所以不进版本库。原始归档已建立后再「重跑扫描覆盖405基线」是不允许的，`archive-source.mjs`
会从快照恢复已登记源码并校验 SHA-256。

## 执行与合并

原始归档已建立后，不要重跑扫描覆盖405基线。新能力使用独立输出目录，复用manifest/API映射，定向adapt→bootstrap→compile：

```sh
node studio/scripts/page-symbols/adapt.mjs "$PWD" "$PWD/output/target" <原始入口>
node studio/scripts/page-symbols/bootstrap.mjs "$PWD" "$PWD/output/target" <source-id>
node studio/scripts/page-symbols/compile.mjs "$PWD" "$PWD/output/target" adapted selected
```

182 构建机上的归档恢复回归：

```sh
node --test studio/scripts/page-symbols/tests/archive-source.test.mjs
```

覆盖未登记文件、显式覆盖稿缺失、归档缺项/hash损坏/编码错误、文本与二进制删除后恢复，以及非`ENOENT` I/O错误透传。


`adapted-selected-report.json`是定向结果；批处理需要`adapted-report.json`，不要混入其他并发任务。已bootstrap的适配稿不能重复bootstrap；重新adapt会回到bootstrap之前。

真实浏览器使用现有DrawingCanvas，SYMBOL中的源码发起`scada.invokeApi`，宿主按code读API资产再走真实HTTP到隔离端点。真实鼠标操作应按iframe显示边框/内部clientWidth换算缩放坐标。测试数据仅证明交互与请求链，不冒充生产数据。

```sh
cd ui
PAGE_SYMBOL_OUTPUT=../output/scss-adaptation \
CHROMIUM_PATH=/path/to/chrome node scripts/page-symbol-assets/verify-scss.mjs
# 负样本：篡改字号必须让样式断言失败。
SCSS_NEGATIVE=1 CHROMIUM_PATH=/path/to/chrome \
node scripts/page-symbol-assets/verify-scss.mjs
```

浏览器与兄弟任务串行协调。负样本独立证据目录，不能覆盖正样本。

`final-bundle.mjs <配置.json>`是最终合并入口：只收真实主批及成功补充，不继承早期未重编SYMBOL。配置包含`primary`、`supplements`、`additionalArtifacts`、`apiFiles`、`proofs`、`proofExpectations`及`destination`。每个proof必须配置预期断言数。保留每个产物实际npmLock及批次来源；旧批次没有重新编译，就不声称使用后来新增的npm peer解析策略。

聚合写入前对全部SYMBOL、SCREEN与API调用真实模型校验，提前拒绝尺寸超限、悬空引用和非法API；浏览器通过不能替代此校验。首次908包因RuntimeCrud宽1180超过普通图元1024上限而被统一数据库验收拒绝，原包保留为失败记录，修订包另写v2。

输出使用`wx`，不可覆盖不可变阶段包。`report-blockers.mjs <bundle> <报告>`导出剩余原稿与重叠原因。历史`bundle.mjs`/`stage-bundle.mjs`仅用于复现早期阶段；它们的继承资产和旧证据不应作为最终交付口径。最终包仍需主流程做真实Controller→SQLite保存、关闭重开、内容一致、幂等及租户边界验收。
