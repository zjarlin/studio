# 全量源码图元迁移续跑断点

记录时间：2026-11-15。全量目标保持进行中，未完成。当前构建机通过隔离目录验收；后文保留早期网络故障与中间批次历史，最新断点见文首。没有重启生产服务或修改生产数据库；该轮只做了编辑与静态核对。

## 2026-11-16 宿主兜底页更名：`[...path].vue` → `not-found.vue`

- 宿主 `ui/src/pages/[...path].vue` 已更名为 `ui/src/pages/not-found.vue`。该名称是历史模板遗留：本仓**没有文件式路由**（`vite-plugin-pages` / `unplugin-vue-router` 都不在依赖里），路由是 `ui/src/host/routing/index.ts` 的显式 `RouteRecordRaw`，兜底匹配写在 `path: '/:pathMatch(.*)*'` 上；方括号写法只会在未加引号的 glob 里被当成字符类。
- 冻结在 `evidence/remaining-blockers-final-247.json` 与 `-v2.json` 里的 `ui/src/pages/[...path].vue`（`source-6fe09690f29fc82b1a8e`）是**历史快照**，按本目录「逐字归档 + SHA-256 校验」的纪律不改写：这次只改文件名，源码逐字未变（`git` blob hash `2b62773b39f30d08b98ad072355dcc7a1d3496a8`、SHA-256 `d1b47ef11aa5724b421f999c6c3814142534c29e07185227e3290015a5d088db`，与证据里的 `originalSha256` 一致）。
- 重跑 `build.mjs` 时按磁盘 `ui/src/pages` 扫描，条目自然变成 `ui/src/pages/not-found.vue`，id 随之变为 `source-e13135169953504a4641`（id = `source-` + sha256(仓库相对路径) 前 20 位）。旧 id 只留在历史证据里，不需要也不会被回改。
- `scripts/page-symbols/audit-summary.json` 是 `verify.mjs` 写到**输出目录**的产物，仓库内副本同样是快照；未在 182 重跑前不手改（其中的 `[...path].vue` 条目属于 `studio/packages/common/cli/templates/admin-shell/`，与宿主兜底页无关）。
- `studio/packages/common/cli/templates/admin-shell/src/pages/[...path].vue` 这条指向的文件早已不存在（`templates/` 下当前没有被 git 跟踪的文件），属既有问题，本次不处理。
- 本次未在 182 重跑 page-symbol build，也没有新增浏览器证据；只有编辑与静态核对。

## 2026-11-15 最新断点：首页源码退役，Profile 继续迁移

- 用户已明确授权：多文件图元、菜单和验收都完整后，可以删除被替代的原源码。首页已达到门槛，`ui/src/pages/home/index.vue` 已删除；Profile 尚未达到门槛，继续保留。
- 首页使用真实的 7 文件源码包和精确 `@element-plus/icons-vue@2.3.1`，由 `compileSourcePackageWithNpm` 编译后写入固定修订 SYMBOL/SCREEN。菜单浏览器验收从侧栏进入 `/home`，经 `/iot/scada-asset/pages/home_overview` 加载全局图元并在 iframe 中检查真实欢迎标题、3 张快捷卡、至少 9 个 npm 图标、背景色与 bbox。隔离验收机（当时的隔离目录，路径含应用短名 `home-overview-20261115`）结果 **16/16 通过**，`pageerror=[]`、`console.error=[]`。证据为 `ui/artifacts/home-overview-menu/checks.json` 与 `superadmin-home.png`。
- 首页角色菜单持久化测试走真实 SQLite + Jimmer + `MenuCatalogService.synchronize` + `findPermissionSnapshot`，**1/1 通过**：同步不自动授权；租户 A 授权后可见、租户 B 未授权不可见；分别授权后两租户看到同一个菜单 ID 且菜单不按租户复制；重复同步不丢授权；停用后包括超管也不可见。测试 SHA-256 `4ae83b7f7165316972b9bf545f7a7f10f2fa4230aa87e08bb9f0a3f6a1a884f6`，日志 `/tmp/menu-grant-home-20261115.log` SHA-256 `4904ae24c48fd2eb84cc347ba6708857d9dcff7c8e8dee6ccaf7f8f0fae0d4ec`。非 UTF-8 环境需设置 `LANG=C.utf8 LC_ALL=C.utf8 JAVA_TOOL_OPTIONS='-Dfile.encoding=UTF-8 -Dsun.jnu.encoding=UTF-8'`。
- 已修 `archive-source.mjs`：已登记源码文件不存在时，从 manifest 指向的 immutable 原稿归档恢复并校验 SHA-256；归档可在切片目录或父目录。显式覆盖稿、`newSource`、未登记文件缺失仍抛出 `ENOENT`，目录等非 `ENOENT` I/O 错误原样传播。
- 已在 `archive-source.test.mjs` 增加删除文本、删除二进制、父目录归档、缺归档、结构/编码/hash损坏、覆盖禁止回退和异常透传回归。由于 182 当前离线，尚未运行；本机只做 `node --check` 与 diff 核对。
- 当前 `root@10.144.144.1` 与 `root@192.168.31.182:22` 均连接超时，暂不能同步或执行测试。恢复后先校验 `10.144.144.1` 的 boot ID 和 `/opt/page-symbol-assets-20261113`，再运行 `node --test studio/scripts/page-symbols/tests/archive-source.test.mjs`。
- Profile 19 文件包 `source-d09d50a7be7fcfbe8cfc` 仍位于 `/opt/page-symbol-assets-20261113`，历史 artifact SHA 为 `f73d4fba6654514e4c3c1770da0c3398ec3b81b6f3d4729d7e6da53c01a626ac`。它仍缺真实持久化菜单角色证明，宿主 `ui/src/pages/user/profile.vue` 仍直接使用 `PersonalCenter.vue`，因此 Profile 相关源码全部保留。旧 `system-user` Profile 子树不是本次 Profile 证据对应实现。
- 下一步先去恢复后的 page-symbol 主机核对 boot ID，再检查 Profile 源码包与 npm 锁，完成菜单发布、双租户共享、输入/头像上传/保存/密码/错误/卸载的 Canvas 验收，并保留 `/user/profile` 作为无权访问回退目标。所有门槛通过后才替换宿主入口并删除 `ui/src/pages/user/profile.vue`。

## 已有证据

- 原始输入总账 405 个 Vue/TSX：61 个 v-meta 页面、137 个 glob 组件、169 个闭包组件、35 个独立组件、3 个宿主壳。17 个 pages.ts 共匹配 198 个入口，唯一闭包源码 796 份。
- 182 `/opt/page-symbol-assets-20261113` 首轮及完整闭包校验通过，全部原稿逐字归档在 `output/packages/`，manifest 保存 SHA-256 与依赖边。新增迁移适配器单列 generatedAdapters，不加入原 405 项。
- 初始 45 个无已知宿主阻塞候选，经更新的真实 npm 编译器达到 33 个编译成功，产生 66 个 SYMBOL/SCREEN；每项都经过真实 symbol/scene 校验器。没有截断源码，原候选最大 32 文件、367954 源码字节。
- 现有 CanvasNavigation + 新输入输出适配器通过真实 DrawingCanvas 浏览器 3/3：点击更新状态、移动和 0.75 缩放后交互、卸载 iframe；外网请求 0。断开 zoom-in 更新的负样本确实失败。产物 `output/navigation-artifacts.json`，两个资产使用 custom\_ 图元 code。
- 自动 import、全局组件和具名源码定位转换在权限扩展之前跑完全 405 项：205 项可进一步编译，200 项明确阻塞；205 项未全部编译/运行，不能当成已完成页面。
- 513 真实请求调用中 435 条可映射到 transport=host，按声明去重为 380 个 API；78 条特殊请求/动态前缀等明确阻塞。已通过真实 validateApiContent，尚未全部逐端点执行。
- 地区管理原页面及 AreaForm/ContentWrap/Dialog/Icon + 样式、词条、独立 provider 编译通过：19 文件、1959231 HTML 字节、25 npm 模块，图元 `custom_source_d17c33fa5041442c8396`。地区浏览器在 182 高负载期间 page.goto 超时，未进入业务断言，**没有浏览器完成证据**。
- 本机仅做 node --check 语法静态核对，未安装、构建或运行应用测试。

## 产物与合并

182 输出目录 `/opt/page-symbol-assets-20261113/output`：

- `manifest.json`、`packages/`：原始全量清单与完整源闭包。
- `normalized/`、`compile-report.json`、`compiled-artifacts.json`：初始候选，后者 66 项。
- `navigation-artifacts.json`：已验收导航组件 SYMBOL+SCREEN。
- `adapted/`、`adapted-report.json`：全量自动适配稿和 405 项结果；原稿仍独立保存。
- `adapted-compiled-artifacts.json`：当前已编译的地区页 SYMBOL+SCREEN。
- `host-api-assets.json`：380 个 host API 与逐调用表达式/替换计划。
- `browser/`：导航正样本；兄弟目录 `output-negative/browser/`：交互负样本。
- `browser-area/`、`area-browser.log`：地区页失败现场，不能计绿。

**本地最新 `bundle.mjs` 尚未在失联后的 182 重跑。** 它会合并原 68 个基础资产、地区 2 个和 API 380 个，预期 450 项。以实际结果为准。相同 code 新适配候选覆盖会写 supersededCandidateCodes。原始源闭包作为独立归档，不虚称它们都存进数据库；存库的是完整可编辑适配稿 html.sourcePackage。

root 已经在真实 Controller/SQLite 路径保存并重开原 68 项，但规范化 drawing.node 添加 binding:null 的比对测试修订尚待复跑；此项证据由 root 管理，不能在这里宣称最终通过。

## 本地新写、尚未远程验证

1. `adapt.mjs` 权限扩展：调用原 `permission-meta/src/directive.ts` 的 demotePermissionDirectives；保留已有 if/else-if/else 合并语义，原稿不变。
2. `bootstrap.mjs` 权限 provider：使用 `system-permission/shared` 的同一套判断规则，只注入 roles/permissions 私有快照；初始拒绝，GET 权限信息成功后才挂载业务页面。身份变化依赖 HtmlLiveLayer.contextKey 强制重建 sandbox。禁止传令牌或读父存储。
3. `host-api-assets.mjs` 新增局部变量遮蔽保护、稳定字段顺序去重；原 encodeURIComponent(id) 只提取 id，由宿主编码一次。
4. `verify-api-mapping.mjs` 中文/空格一次编码、双编码负样本与 JSON 请求体形状检查：182 失联前发起任务未拿到完成结果，不计通过。
5. `build.mjs` 单列迁移器自建适配器，防止吞入自己的输出扩大 405 基线。
6. `PaginationAdapter.vue` 实际复用原分页组件；首次编译被原 npm CSS 限制拒绝。编译器后来已支持，但本适配器尚未重跑成功，不能计可运行。

## 下一条确定性复跑

先由主流程确认 182 可用，同步本任务新文件与依赖的最新 compiler/API/native bridge 源码到隔离目录。复用只读依赖 `/opt/feature-progress-20261113/ui/node_modules`，不要安装到共享依赖目录。不要重新生成原 405 总账覆盖既有证据；先补最小业务页浏览器验收。

```sh
cd /opt/page-symbol-assets-20261113/ui
CHROMIUM_PATH=/tmp/html-in-canvas-feature-01a1cdfb/browser/chrome-linux64/chrome \
  node scripts/page-symbol-assets/verify-area.mjs
```

该命令使用原地区源码的真实列表、IP 查询 Dialog/表单，经 scada.invokeApi → 按 code GET `/iot/scada-asset/apis/{code}` → 宿主带身份 HTTP → 隔离业务端点。没有 mock scada 函数。身份仅在夹具宿主，测试数据不冒充生产数据。

地区通过后依次执行：

```sh
cd /opt/page-symbol-assets-20261113
node studio/scripts/page-symbols/host-api-assets.mjs "$PWD" "$PWD/output"
node studio/scripts/page-symbols/verify-api-mapping.mjs "$PWD" "$PWD/output"
node studio/scripts/page-symbols/bundle.mjs "$PWD/output"
```

然后主流程跑真实数据库导入/重开回归。权限扩展需要独立验证未授权不挂载、不发请求，授权后真实动作、身份切换销毁旧状态并重新授权；未补这些证据前不能把其页面标为可运行。跨页面路由、私有存储、上传/下载、worker 等剩余能力仍须继续按405总账推进，不缩成示例任务。

## 2026-11-14 最新静态进度

### 最新运行结果与待办（本节优先于下面历史过程）

#### 当前断点：全216候选批量执行中

- 最新可导入包已是 **483项 / browserVerified10 / API407**，路径 `/opt/page-symbol-assets-20261113/output/import-bundle.json`，SHA256 `a8f6804b516aa1f7af4c8eca55ba1e26a401cad17463598822c6be43c471a946`。root已核对并开始独立增量导入。包括新增岗位2资产+dict2资产，均真实浏览器4/4；本地证据`evidence/{dict,download}`。
- 岗位最终32files/HTML1,733,162B；dict28files/HTML1,929,515B。compiler超限时自动语义保持AST compact，已同步compiler.mjs/npm.mjs/compact.mjs；私有只读软链`/opt/page-symbol-assets-20261113/studio/node_modules/@babel/standalone`→`/opt/symbol-npm-20261113/compiler-host/node_modules/@babel/standalone`。不安装/不改共享store。
- 最新全405分类在`output/finite-adaptation`：**216待编译/189阻塞**。189重叠：private110、HTTP29、route58、buildenv47、binary3、host组件11、未安装50、未知全局2、unresolved9、permission-meta1。`archive-source.mjs`对漂移源恢复原始归档并SHA校验，原405/796不重建。二进制另标明确能力阻塞，不冒充文本。
- 有限URL映射仅成功真实ingestion三个调用→6固定API，闭包内符号引用证明完整调用集；未知base运行时拒绝、增加未知调用/函数引用逃逸会整体拒映射。`verify-finite-url.mjs`正反例PASS。assembly因闭包证明未成立仍阻塞，未开任意URL代理。
- 上传4个静态调用已映射multipart；第5个chat动态URL+progress仍阻塞。仅已知FileApi.updateFile把真实对象转FormData，核对后端receiveSingleUpload字段file/directory/keepOriginalName，undefined省略/boolean String，拒未知字段。其余FormData保持原身份、顺序、重复字段和字节；`verify-upload-adaptation.mjs`语义+负例PASS。总513调用→459映射→407API/54阻塞。
- root明确：先完成22批，再改private正则为AST真实运行时访问（字符串/声明/类型/注释不计），auth/provider需求独立保留。其只读发现65/110来自html-symbol.mjs字符串检测列表，大概率误报。**不要在批中重排216候选**。
- 第一批0–9 **10/10成功**。第二批10–19当前运行，工具session **73645**，已看到7项成功及databridge/index.vue文件数38>32失败，最后两项未回。完整批报告在`output/finite-adaptation/batches/0000.json`，逐项总报告`adapted-compile-report.json`；下一从20开始。
- `batch.mjs root output start 10`先逐项bootstrap再compile，最大每批10；`run-batches.mjs root output 20`可顺序跑余下到216，日志`batches/0020.log`等、完成摘要直接输出。已完成且候选ID一致的批次可恢复跳过。脚本已同步。
- 生成器Iconify响应与编译npm模块已缓存到**私有**`.page-symbol-cache/{iconify,npm}`，校验URL与hash后复用，不截断依赖。后续批次用低优先级`nice -n 15 ionice -c 3 node ...`。
- 浏览器窗口已交npm production compact→API editor；当前本任务不跑browser。旧global agent出现上下文错误，接续为`/root/upload_verification`，上传18/18+顺序反转负样本已通过。后续同步上传core须包含html-upload.{mjs,d.mts}等新增依赖，现页面隔离目录尚未完全同步上传core（当前下载/普通JSON已验证）。
- 批量资产保存在finite-adaptation；尚未合并到483主包。合并时注意保持已验证源码版本，不把同code未验的新生成版本套旧绿灯；bundle已同时比较artifact哈希和资产内容，旧证据不匹配不会计入verified。

- Area已在真实DrawingCanvas **3/3 PASS**，告警记录Alert **4/4 PASS**（初始权限未就绪不挂业务页/不发列表；真实ElMessageBox处理说明输入→POST→刷新；身份切换重建iframe、无权限按钮消失；卸载/外网0）。原生global_symbols另有native6/6包括Area真实Teleport回退。证据本地`ui/scripts/page-symbol-assets/evidence/{area,alert}`、远端`output/browser-{area,alert}`，绑定symbolCode+artifactSha256。
- 最新bundle **469项 / browserVerified6 / schema API397**，远端`output/import-bundle.json`，SHA256 `b7b7602eb454d3cc85228023ee2f9213e4ae9c077ed49f39943b33a7f47f40d3`。root已收到取包通知。构成66基础候选+导航2+Area2+Alert2+397API。岗位/字典未通过，不在资产包里。
- 下载core由global_symbols完成，14/14真实browser（文件名/字节/身份/伪造/超限/403/跨节点/旧身份/卸载负例），最新native6/6仍通过。协议：host GET `responseType:'blob'`、invokeApi返回原Blob、`scada.saveFile(data,fileName,mimeType)`只认原Blob票据；不加sandbox下载权限。
- 本适配器已将17个静态下载映射为新API，513调用→452映射→397API/61阻塞。保存helper原download0函数体替换为saveFile；6种excel/word等包装return Promise，原async调用点补await以保留catch。动态prefix下载仍拒绝。最新全405分类在`output/download-adaptation/adapted-report.json`：**202待编译/203阻塞**，残余HTTP48（原88），不是全量运行通过。
- 核心修复同步：npm最终flags（Vue构建常量）与CSS合法选择器转义；global的invokeApi递归JSON快照解决Vue Proxy无法postMessage，允许对象undefined省略、数组空项null，拒非法值。Alert另有真实源码缺ElMessageBox import，adapt现从已安装ElementPlus公开exports推导导入；未改原业务文件。
- 真实dict告警接收人编译仍LIMIT：**2,318,493 B >2,097,152 B**，包`output/adapted/source-469dbebaa6035e57e8bd.json`；npm正在评估语义保持压缩，不能截断/删功能。
- 真实岗位导出页`source-cc43c5f7f6efdae76eb0`已生成在`output/download-adaptation/adapted/`。5份主题CSS全文按原顺序合并一份并保源hash，35文件降31，无丢功能；编译仍LIMIT：**2,114,409 B >2,097,152 B**，仅超17,257 B，已发npm。不要提高预算绕过。
- 岗位完整browser夹具`verify-download.mjs`+DownloadProbe/download-main/html已本地写好并语法检查，默认output指向`../output/download-adaptation`，需同步后使用。断言原导出按钮+二次确认、实际SpreadsheetML文件名/字节/中文查询参数/身份、换无权限身份、卸载/外网；尚未运行。字典夹具`verify-dict.mjs`也备好，尚未运行。
- 下一步：等npm产物体积修复→同步其明确最终文件→有界重编dict/岗位→跑真实browser；成功后合并新增2+2资产与hash证据再bundle，通知root重做真实导入。不要结束为示例任务。浏览器/重编始终和global/npm串行协调。
- 当前主`adapted-selected-report.json`只Alert；下载子目录selected只岗位。compile.mjs已支持选中编译增量保留未选中成功资产，选中失败会从候选清单移除旧结果，防止旧绿灯。
- Iconify偶发IPv6超时：静态bootstrap使用`node --dns-result-order=ipv4first ...`已重试成功；不删图标。Vite夹具须include element-plus与dayjs，避免CommonJS插件未优化造成default export错误。

- 主流程限制仍有效：182 只做静态转换/API 映射/bundle，重编译、安装、浏览器需等主流程放行。
- 原始405总账未改。权限指令复用现有转换、组件公开导出接线、字面量动态导入已适配。残余 HTTP 门面现在明确标记 `host-http-provider-required`，不把未接通的下载/上传当成可用。
- 全量静态分类修正为 **173 待编译、232 阻塞**；88项闭包仍依赖宿主HTTP门面。此前241/164是漏判后的暂值，不再使用。
- 已在隔离目录成功生成真实告警记录页 `source-01b6d491ff0267a90098` 权限provider源码：30文件、19组件样式、5图标。权限通过已存API code拉取，复用真实checkPermi/checkRole、初始拒绝、权限响应校验后挂页、卸载清快照。仅生成，不代表编译或浏览器通过。
- 450资产bundle已由主流程取走：66基础候选+2导航+2地区+380API。权限新稿未加入bundle，浏览器通过仍只有导航2资产。
- `adapt.mjs`全量重跑会把bootstrap稿还原为适配前入口，之后按需再次执行bootstrap；不要在已bootstrap包上重复bootstrap。
- HTTP分组已复核，无仅类型导入误判。`http-blockers.mjs`输出88入口/26文件：下载75入口/17文件/18调用，上传19/4/5，动态URL20入口/5文件，未映射JSON21入口/6文件/19调用，客户端注入3入口/2文件；分组重叠。协议需求在`HTTP-BRIDGE-REQUIREMENTS.md`。root负责Kotlin schema，global_symbols负责下载core，我负责门面映射；等待明确协议再改映射。
- 最新原生浏览器发现旧Area产物缺`__VUE_PROD_DEVTOOLS__`。npm智能体已修`npm-integrity.mjs`真实构建常量与绑定识别，22模型及ElementPlus浏览器通过；已同步最终该文件，但还要等其窗口释放再重编。不能runtime补假全局。
- 当前`adapted-selected-report.json`仅Area、Alert（Area在前）；Area已重新bootstrap19文件，Alert保留30文件。窗口释放后命令`node studio/scripts/page-symbols/compile.mjs "$PWD" "$PWD/output" adapted selected`，只编这两项。新Area立即交global_symbols补真实Teleport，自己随后跑Area/Alert夹具。
- Alert夹具`verify-alert.mjs`已准备/语法检查，覆盖权限响应前不挂页不请求列表、原处理弹窗真实输入、身份换成无权限后重建iframe/隐藏处理、卸载/外网。未运行。
- `provider-needs.mjs`/`provider-audit.mjs`按真实运行时导入识别dict/user消费者，排除字典常量/类型：405中dict105（31无其它静态阻塞）、user4（全有其它阻塞）。bootstrap已新增真实provider：dict读取已保存simple-list code并复用原parseDictDataList及host/dict函数，user从get-permission-info.user读取真实字段（后端AuthModels已确认），就绪前不挂页/失败明示/卸载清空。
- 已生成dict真实告警接收人`source-469dbebaa6035e57e8bd`31文件（生成源码语法检查通过）；user真实ProfileUser `source-bd2f11cb525fb42341a2`25文件，保留build-env/CropperAvatar阻塞，未编译。它们不在当前Area+Alert编译列表。

## 最新续跑：props修复与128文件（2026-11-14 03:04，优先于上文）

- 旧216候选runner在50–59批完成后停止；其统计备份在 `output/finite-adaptation/pre-props-fix/`，不将旧包装hash用于新验收。
- `bootstrap.mjs` 已修 `defineOptions({inheritAttrs:false})` 与 `<Page v-bind="$attrs"/>`，权限门控分支同样透传。真实ModbusOffsetInput原组件4/4浏览器通过（必填address/dialect/label、真实键盘change、更新address响应、main不泄漏属性）。撤v-bind负样本第1条失败并有offset undefined错误。脚本 `ui/scripts/page-symbol-assets/verify-props.mjs`，证据远端 `output/finite-adaptation/props-probe/{proof,negative}.json`；这是包装层/原组件证明，不是DrawingCanvas证明。
- 已同步父流程通过13项JS+43项后端验证的128文件上限核心，仅文件计数改变，其他预算不变。
- 数据桥真实新产物：source-b03102ac73ac088920f9，38文件，sourceBytes141819，largestFile host-styles.css15352，HTML2007174，asset2203575。仅编译通过，浏览器待验。
- 新增包 `/opt/page-symbol-assets-20261113/output/import-bundle-databridge.json`：485资产/browserVerified10/API407；SHA256 `133dff8c97d1981690e44137b82b8b3ddb0c8215dd6ec608bfb94ca16fbac835`。旧483原包保持不动，父流程负责真实Controller增量导入。
- 活动重编进程：exec session **4894**；`nice -n15 ionice -c3 node studio/scripts/page-symbols/run-batches.mjs "$PWD" "$PWD/output/finite-adaptation" 0`。候选仍216，不得运行adapt重排该报告直到runner结束。批次0000首项AlertReceiveTypes bootstrap超90s（机器D状态）需要结束后重试；其他项继续。
- `compile.mjs` 新增largestFile、assetBytes、inputContract逐项信息。`input-contract.mjs`仅报告真实输入，不伪造业务默认值。7项判定验证通过。全405审计 `input-contract-report.json`：213无必填props检测、189需要真实输入、3二进制源不可用。无必填不等于可见：defineExpose.open类Dialog仍需要调用协议。
- AST私有上下文检测 `private-context.mjs` + `verify-private-context.mjs` 182 12项通过（7真实读取、5误判负样本）。本地adapt已接入，**尚未同步远端adapt**，防止改变当前216列表。仍显式保留runtime host/auth、utils/auth依赖门控。当前批结束后同步adapt重分组，并只编译新候选/重试失败，不重做已有效完成项。

### 03:13追加：等核心稳定再重编

- 父流程正在改核心：node.config.componentProps→payload.componentProps，compiler完整快照替换props，原emits经现有CHANGE上抛；npm/HTML预算统一3MiB，持久化4MiB不变。**等root通知核心稳定才重编**。
- runner父PID3074975已SIGSTOP（exec4894仍挂），当前30–39子批完成后不会进40。不要恢复它；新核心要建立独立最终输出目录跑255候选，保留已有证据。
- 本地bootstrap再次加入 `__sourceEmits: Page.emits`（不声明emits消费attrs）。尚未同步远端，待核心稳定同步。
- AST独立分组已完成，不改运行中的finite候选：`output/ast-adaptation/adapted-report.json`255候选/150静态阻塞，私有上下文110→47，新增39候选。远端执行文件是adapt-ast.mjs（内容=本地最新adapt）。
- 数据桥真实DrawingCanvas browser **4/4** 全通过（原权限字典门控、编辑Dialog+HTTP子组件真实键鼠→PUT→列表刷新、身份切换撤编辑、卸载；errors/external均空）。proof artifactSha256 `c216b8f09ca7f01bb83aef182083c858c5a1d7b5a179a62d7beca95709471fe4`，本地证据 `ui/scripts/page-symbol-assets/evidence/bridge/`。
- 新包 `output/import-bundle-databridge-verified.json` 485/browserVerified12/API407，SHA256 `e8a4e5ba06237e136e222354ec28dc5ba2b3f69f91f54914a8ca290c10cc1d30`；旧485待验包保留，资产内容同，仅verification变化。
- browser现交 `/root/upload_verification` 做工坊对象参数；待其释放后数据桥需补错API JSON映射负样本。`verify-bridge.mjs`点击需scrollIntoViewIfNeeded，再按iframe变换坐标真实鼠标，不能点屏外Dialog footer。HTTP编辑原子组件onMounted先于GET详情赋值，测试显式选https后再改url，未修改原业务页。

### 03:24追加：最终准备进行中，未编译

- 原runner已在30–39完成后kill；40项新props编译=37成功/2旧npm1.5MiB门槛失败（ComponentLibraryDrawer、ComponentWizard）/1bootstrap超时（AlertReceiveTypes）。保留finite输出与旧proof。
- 最终包装预生成正在exec session **71488**：`prepare.mjs root output/final-adaptation`，低优先串行255。manifest/host-api/adapted-report来自ast-adaptation，包独立复制。现在包装包含 `inheritAttrs:false,__sourceEmits:Page.emits,__sourceProps:Page.props`，脚本只bootstrap，不编译；等root核心稳定通知。
- input-contract最新13项通过，增加defineModel命名/默认、函数prop、slot、defineExpose。修正全405统计：**193**必填运行输入、**209**未检测必填、3源不可用。33组件函数prop（25组件有必填函数），103 expose（66 open），21 slots；255候选中对应25/71/13。完整报告在ast-adaptation/input-contract-report.json。
- 真实数据桥负样本已通过故障检出：`BRIDGE_NEGATIVE=1`让已保存API返回错误JSON data，第2检查准确红（负样本错误映射≠用户真实输入），proof=finite-adaptation/browser-bridge-negative/checks.json，本地evidence/bridge-negative/checks.json。browser已释放给upload_verification。
- private-context模块新增AST构建环境判定和vue-router类型导入排除，16项测试通过。独立重分组 `output/environment-adaptation`仍255候选；两个仅注释env误判来源修正但闭包仍有真实env，故整体env47/router58没变。最终准备255列表不需换。
- 本地bootstrap最新已同步远端；本地adapt最新仅以远端adapt-ast.mjs文件名同步，正式adapt.mjs仍旧实现（后续要同步）。

### 03:35追加：二进制与锁文件候选推进

- 255最终包装已全部准备完，无bootstrap失败，未编译。最大65文件/单文件57332B；DrawingCanvas530317B、ResourcePreview525242B、PublishPageDialog541305B略超旧512KiB。root决定总源码768KiB、128文件/单文件128KiB、HTML/npm图3MiB、资产4MiB，正在核心验证，**仍等通知再编译**。
- `binary-resource.mjs`将原PNG/GIF全字节生成 `__page_symbols__/resources/image-<pathSha20>.ts`，内容export default data:image；hash路径避免原PNG带空格不符合sourcePackage路径约束。`archive-source.mjs`新增显式{binary:true}读取原始base64并按原sha验证，默认仍拒绝二进制。7项测试通过（实际2图字节等价、错误格式、归档恢复/篡改、默认拒绝）。
- `output/binary-adaptation`完成：256候选，新增DeviceCardGrid source-270aea0dccf32b57ece6；incoming仍HTTP/TenantVisit/env/router，CropperAvatar仍缺cropperjs。尚未把新增复制到final。
- 发现studio/pnpm-lock.yaml已有缺失包的精确版本，无需安装。新 `locked-dependencies.mjs`按源码最近package.json + 对应pnpm importer严格匹配specifier、semver、packages integrity、无patch_hash，多个来源版本冲突则拒绝。只fallback缺失安装项；不改依赖或lock。已有lock只读复制到远端隔离目录（原来不存在），hash `5cd1b7b637e7b45205f3219ef48c37ccf227a5f238f14663ab5b2d0934cfd2f7`。
- 锁版本6项测试通过；cropperjs1.7.0来自ui-kit原^1.6.1声明/锁。动态virtual、未声明、workspace链接、越声明范围均拒绝。npmLockSources provenance写入适配report。
- **活动exec session81937**：完整405重分类到 `output/locked-adaptation`（只适配，不编译），脚本远端adapt-ast.mjs=本地最新adapt。完成后比较final旧255，仅拷新候选包，更新final报告后补bootstrap；不要覆盖已准备255或任何旧证据。
- 本地最新adapt仍未覆盖远端正式adapt.mjs（使用adapt-ast.mjs以隔离变更）；正式批编译仅依赖bootstrap/compile/已适配稿，不依赖adapt文件名。

### 03:42追加：264已准备，等core stable

- locked-adaptation完整结果264候选/141阻塞，新增9：DeviceCardGrid、DataConnections、ChatMessageItem/List、CopperModal/Cropper/CropperAvatar、InputPassword、Qrcode。真实锁版本与来源写npmLockSources，不安装依赖。
- final-adaptation已合并新9及最新405报告；只复制新候选和仍阻塞稿，已有255包装不覆盖。prepare第二遍已结束（原session97791），**264/264准备完成，当前无编译/准备/浏览器进程**。
- 264全部通过静态128文件/768KiB源码/128KiB单文件预算检查；最大65文件、541305总字节、57332单文件字节。真实编译和HTML/asset预算尚未跑。
- 最终输入契约审计全部405有源码：**194需要运行输入、211未检测必填**。binary原3项恢复后不再source-unavailable。报告final-adaptation/input-contract-report.json。
- root明确暂不再重复prepare/compile，等其必填props删除后的卸载防护browser完成并发core stable。之后同步root与npm所有新核心文件，再 `run-batches.mjs root output/final-adaptation 0`。bootstrap/compile/input-contract最新已在隔离目录。

## 最新断点：264已完成，补充后243原稿编译成功

本节优先于所有历史记录。原始405/796清单不变；继续工作，尚未全部运行验收。

- 正确SSH：`/usr/bin/ssh -F /dev/null -o BatchMode=yes root@10.144.144.1`，boot ID `eb053c6d-789e-43a1-ace3-9e2b3f7db7bb`。LAN/public目前命中另一台同名主机，不要写；隔离目录仍 `/opt/page-symbol-assets-20261113`。
- `output/final-adaptation` 全264候选结束：228成功/36编译阻塞，无bootstrap失败；其余141静态阻塞。27批都complete，不要重跑。
- `output/scss-adaptation`：真实Dart Sass 1.107.0预处理14份，13编译成功，MailLogDetail剩top-level await。每项`*-styles.json`保留完整原style/CSS/hash/compiler，原稿没改。
- `output/workspace-adaptation`：SidebarMenuAdminLayer原私有workspace npm错误已修复，35files/HTML2331578，编译成功。required callable `onSaved`/expose `open`，不宣称运行就绪。
- `output/echarts-adaptation`：完整原iot/home编译成功，13files/HTML1977197。使用公共source-runtime子路径映射，原use不变；尚无完整原页浏览器证据。
- 目前可审查current-only包：`output/import-bundle-current-243.json`，895资产=244SYMBOL+244SCREEN+407API（包括新Navigation）；原405里243编译成功/162阻塞。SHA256 `8a4f9bbebb74394ec3895e9e84508770ecf6902d970a2795235cfcc5aa09c1b4`。browserVerified10，全部来自final264新hash的Area/Alert/Dict/Post/Bridge。新Navigation未套旧证据。此包不是最后导入包，等route/CRUD/SCSS证据再生成新文件。
- `final-bundle.mjs`接受JSON配置，primary/supplements/additionalArtifacts/apiFiles/proofs/destination。原405不可缩水，无继承历史SYMBOL；补充成功覆盖原失败；校验完全相同artifactSha256才赋browserVerified。写入wx，不覆盖阶段文件。
- Root正在持久化route原dictdata source-b592e6fd193e84fa35d0并对保存catalog重跑7checks；不要另编route。Root还跑新Navigation+Area native6。
- sibling symbol_npm处理真实RuntimeCrud和export；不要拿其拆取fixture当完整原页面证据。
- SCSS `verify-scss.mjs`/ScssProbe/scss-main/scss.html已写并同步隔离ui，尚未运行。目标source-af3dfdb6f5922a827202：真实API HTTP返回、原Sass嵌套样式、点击reload、卸载；`SCSS_NEGATIVE=1`篡改字体应准确失败。已向root申请浏览器串行窗口，等root/npm释放后运行。
- 下一继续SVG资源、Verify外部scss、export真实调用点；不得假实现/改原业务文件。Mac仅编辑静态检查，所有执行182隔离，不安装不改生产。

### 最新补充与收口（优先于243断点）

- Verify外部SCSS成功：`output/external-scss-adaptation/compiled/source-16794af2ae92106a682c.json`，15files/HTML548016。真实Sass转译，完整原style src保存provenance，内嵌PNG保留，8项预处理检查通过。
- Error静态SVG成功：`output/svg-adaptation/compiled/source-216809ba186a464c3efc.json`，14files/HTML1952635；三张原SVG字节/中文ID/渐变完整保留，静态元素allowlist与活动/外部资源拒绝。SVG8项+原PNG/GIF7项通过。
- SCSS真实browser测试，`output/scss-adaptation/browser-scss/checks.json`绑定artifact；负样本篡改字号12px在第2断言准确失败exit1。本地证据在`ui/scripts/page-symbol-assets/evidence/scss{,-negative}`。
- Root只读route原dictdata真实7/7：`/opt/symbol-final-integration-20261114/ui/artifacts/source-route/{source-b592e6fd193e84fa35d0.json,checks.json,provenance.json}`；该20资产小包已Controller/SQLite往返exit0。
- Root最新native6/6：`/opt/symbol-final-integration-20261114/ui/artifacts/source-native/checks.json`，完整JSON hash绑定新Navigation，不套旧证据。
- RuntimeCrud原稿由symbol_npm验证6/6，完整资产：`/opt/runtime-crud-symbol-20261114/ui/artifacts/runtime-crud-symbol/assets.json`，5API+SYMBOL+SCREEN；原source-98381098b48e67dc8a14映射custom_runtime_crud_source，依赖锁在prepared.json。设备/空间是fixture资源，SCREEN明确需配置resource；不是生产资源数据。
- 最终配置`output/final-bundle-config.json`已纳入上述产物，预计247原稿成功、158阻塞、908资产。目的`import-bundle-final-247.json`，本段写入时尚待npm proof字段及负例完成再生成，不能假报hash。
- final-bundle使用显式proofExpectations：原五页4/4/4/3/4，SCSS4，route7，native6，CRUD6。partial proof与hash错proof独立3项测试通过；不凭非空checks计绿。原264的npmLock保持真实版本，不套后来peer解析器指纹。
- README已更新当前能力和边界。root要求本轮247收口，不新增核心适配；生成最终包与机器阻塞报告后由root统一DB导入验收，剩余158逐项留下一切片。

### 最终包已生成，等待root统一DB验收

`/opt/page-symbol-assets-20261113/output/import-bundle-final-247.json`

- SHA256：`0a5d9ac914f0cca7720c63779e12e414515e4200b1a3e1beecbe651a29e2b964`
- 908资产：248 SYMBOL +248 SCREEN +412 API；含247个原稿及额外Navigation适配器。
- 原405：247编译成功、158阻塞；不宣称全部运行通过。
- 18资产具精确hash浏览器证明，共9组42checks（原5页、SCSS、只读route、RuntimeCrud、新native）。
- 机器报告：`output/remaining-blockers-final-247.json`；本地副本`studio/scripts/page-symbols/evidence/remaining-blockers-final-247.json`。
- 重叠阻塞：private47、HTTP29、route58、buildenv48、host-component19、unknown-global1、uninstalled24、unresolved14、permission1；编译EXECUTION10、IMPORT8、MODULE1。PATH类已由SVG/外部SCSS解决。
- Root已收到包路径/hash，将自行统一Controller/SQLite导入验收；此处不提前声明DB通过。

### 主流程统一验收发现尺寸缺陷

首次908资产Controller导入被后端拒绝：`custom_runtime_crud_source`宽1180超过普通图元1024上限。日志 `/tmp/symbol-final-247-artifact-db-20261114.log`，退出1；不能把该包记为已入库。原不可变包保留，正在修复RuntimeCrud生产者的尺寸并补真实校验器，再验证交互与新v2包。未放宽全局尺寸规则。

### 首次统一908包验收失败，必须使用待生成v2

Root对`import-bundle-final-247.json`做真实统一DB验收未过：RuntimeCrud普通图元width1180超过1024上限。原包/hash永久保留但**不可用作通过交付**。此前浏览器成功只证明交互，不证明数据库模型合法性。

聚合入口已新增`validate-bundle.mjs`，对所有SYMBOL/SCREEN/API调用现有真实模型校验，不信任生产者成功状态。7项确定性检查通过：完整合法资产、1180越界符号、悬空画布引用、非法API以及proof完整性/hash正反例。npm代理修复尺寸并重验，等待其新proof后生成不可变`import-bundle-final-247-v2.json`；不得覆写首次失败包。

### v2已生成，真实模型全量通过，DB由root复验

最终候选改为`/opt/page-symbol-assets-20261113/output/import-bundle-final-247-v2.json`。
SHA256：`bc5fbd8642d167abaaa5f0aa48780f99dd630f8fb71738f5bb9f1fd2ad13ef7c`。
仍908资产（248 SYMBOL /248 SCREEN /412 API）、247原稿编译成功/158阻塞、18资产浏览器证据。RuntimeCrud宽度已1024且新版直接读bundle浏览器6/6；908资产全部通过聚合真实模型校验。v2内嵌首次失败`priorFailures`，原v1未覆盖。机器报告与配置本地副本均在`evidence/*-v2.json`。Root已收到新路径/hash；本段不提前声明DB通过。

### 主流程最终v2数据库验收通过（当前断点）

- `import-bundle-final-247-v2.json`，SHA256 `bc5fbd8642d167abaaa5f0aa48780f99dd630f8fb71738f5bb9f1fd2ad13ef7c`。
- 908资产真实Controller/SQLite关闭重开/逐项比较/幂等/租户边界通过，主流程日志 `/tmp/symbol-final-247-v2-bounded-db-20261114.log`，exit0，测试159.213秒。不要重跑已通过的大包，除非资产或实现变化。
- 先前v2两次尝试触发Ktor测试包装器60秒上限，通用协程JVM属性不能覆盖。测试已改显式TestApplication+五分钟withTimeout+finally停止，无生产代码/断言放宽。下次直接运行现有测试，不加猜测性JVM超时参数。
- 247/405可编译、158阻塞；18资产9组42条浏览器检查。源包与运行输入、完整业务页面/接口等未验收范围仍如逐项报告，不能标记全量完成或直接替换生产入口。
- 下一切片从remaining-blockers-final-247-v2.json定位：宿主导航/私有状态/构建环境、函数参数/插槽/expose、剩余HTTP、动态执行依赖/worker/顶层await等。未部署，未写生产。

### 2026-11-14 宿主鉴权桥完成与下一断点

- 真实 `TenantSelect`、会话、permissions、Axios、`HtmlLiveLayer` 和沙箱 iframe 的租户切换浏览器证明 **6/6** 通过，浏览器 `151.0.7922.34`，零页面异常、零外部请求。首帧与请求携带登录租户；切到租户 2 后 revision `0→1`、iframe 重新挂载、新请求携带 `visit-tenant-id: 2`；普通用户不渲染选择器且不请求租户列表。
- iframe 仅暴露 `snapshot` 与 `setVisitTenantId`，不暴露 token、refresh token、Storage 或父页面 DOM；来源、request ID、并发、超时、取消均有严格校验，租户变化销毁重建，父窗口复核 `super_admin`，并保持 `sandbox="allow-scripts"` 的不透明源。单元测试 **5/5**，canvas-kernel 定向集合 **53/53**。
- 命令 `npm run test:host-auth-canvas:types` 通过；`CHROME_EXECUTABLE=/path/to/chrome npm run test:host-auth-canvas:browser` 通过 6/6。verifier SHA256 `a58919a0c1da6845d0d89e5761badc87dc374e1637a4bf388ffe9cd192d7c1e5`。证据目录 `ui/artifacts/host-auth-canvas/`：报告 `29fdbc515d0fef51785660d9356a93036c9855c61063fcd29c24875218674846`，超管截图 `e62d75066d426a3ccc3b161a54db83e450d7231155b02ebda95d0becd107f4f9`，普通用户截图 `82dc100cabd4a5d729c318c08ca611f55b64828d9947c33dab4217818052dc45`。远端 `/opt/page-symbol-assets-20261113/ui/artifacts/host-auth-canvas/` 与本地一致。
- 908 V2 包继续以 SHA256 `bc5fbd8642d167abaaa5f0aa48780f99dd630f8fb71738f5bb9f1fd2ad13ef7c` 为准，不重跑已通过的完整 DB 导入。RuntimeCrud 多文件/npm 资产 SHA256 `cdeb272c87fa9b35ba2cd429b2a15b17d7c35fa209be2713fd12c66b9c0a44c7`。
- 下一只读审计 `/tmp/page-symbol-blockers-audit.json` SHA256 `50c02648b484916f686320b52e75c73bb81ef39520aab9d58c952b89631f14fe`，共 101 入口、199 blocker occurrences。canonical primary partition：uninstalled-package 12、unresolved 9、host-build-env-required 40、host-private-context-required 8、host-http-provider-required 26、host-component-provider-required 4、host-route-capability-required 1、permission-bridge-required 1。先处理 12+9，再处理构建环境；每切片必须在 182 单独验收。
- 当前仍为 247/405 可编译、158 明确阻塞；未部署、未写生产库，不能标记全量迁移完成。

### 2026-11-14 252/918 当前断点

- 定向 v4 已完成 `source-2b72cb59d92e4482e87a` 的多文件源码、npm 依赖、Canvas 运行与 12 项浏览器证据；原图元 artifact SHA256 为 `ff503ab3430237fc701d7b080c447fc0795ca76c7f2d56bbcaa9bee2d3a70e3c`，证据文件 SHA256 为 `5d994d0af45cbada7de014f5d6a3752200f973cde0702e34b9835b09c5b15511`。当前为 **252/405 可编译、153 明确阻塞**。
- 最新不可变包 `/opt/page-symbol-assets-20261113/output/import-bundle-final-252-v1.json`，918资产 = 253 SYMBOL + 253 SCREEN + 412 API，大小471466528字节，SHA256 `bb60c616c5505ece3e25f15608f701ab404e1a1526d2a76df4d0244c4c4a85fa`。配置 `/opt/page-symbol-assets-20261113/output/final-bundle-config-252-v1.json` SHA256 `0622a3672541fd23abdd140f8b96c556e41aca3ece40c7ab70d3b5ccaed5d630`。
- 聚合校验确认 253 SYMBOL、253 SCREEN、412 API，`productionWritePerformed=false`；v4 artifact 和 12 项浏览器证据已进入 provenance，仅新增 v4 的 SYMBOL/SCREEN 两项，无删除、无重复。`verify-final-bundle.mjs` 的 1 suite、7 个正负场景全部通过。当前 22 个图元代码有与最终资产 hash 绑定的浏览器证据，共11组。
- 真实 Controller 导入、关闭物理 SQLite 后重开、逐项内容比较、图元跨租户共享、业务接口租户隔离及幂等均通过：`SOURCE_ARTIFACT_IMPORT assets=918 symbols=253 reopened=true shared=true idempotent=true`。测试 1/1 通过、退出0、耗时150215ms；本次验收只使用临时SQLite，未写生产数据库。
- 最新阻塞报告 `/opt/page-symbol-assets-20261113/output/remaining-blockers-final-252-v1.json` SHA256 `f43348e96f65061f83d4d4dd8d516c4aae2e8a71527facf2874e14dc6a8199`。153入口的能力分类含重叠：路由表58、构建环境48、私有上下文47、HTTP provider29、组件 provider19、未安装包18、未解析11、编译执行10、编译导入8、编译模块1、未知全局组件1、权限桥1，不能直接相加。
- 未安装依赖只读审计 `/tmp/page-symbol-uninstalled-audit-20261114.json` SHA256 `2d03d3410476d428e43024029acaa8042805c9bb8ebce0a17308e44a271f820c`：17入口、20次阻塞；`@/locales`/`@/features` 是源码 alias，`virtual:page-catalog` 需要 Vite 虚拟模块/插件式适配，可通过 npm 安装解决的问题为0。
- `source-aliases.test.mjs` 4/4、`virtual-page-catalog.test.mjs` 22/22、archive-source/source-api 6/6、locked-dependencies 6/6 已通过。下一切片在独立输出目录用真实模板入口验证 owner-aware alias 与虚拟模块转换的闭包，再处理宿主构建/私有上下文、HTTP/组件 provider、路由表与其余编译失败，不覆盖当前918包。
- 编译与后端导入成功不等于完整功能完成：只有22个图元代码有浏览器证据，完整现有页面替换、全部接口真实执行、角色菜单授权与Canvas逐页对等仍待验收。未部署、未重启生产、未写生产数据库，目标保持进行中。

### 2026-11-14 14:10 断点：映射器等价性 + Profile 页入包（254/151，925 资产）

- **`host-api-assets.mjs` 抽取工厂的等价性已证完（不再是「疑似」）**：同一份输入（`output/finite-adaptation`，513 条 apiMappings，manifest 与 `packages/` 归档原路径复制到 `/tmp/hai-equiv/output`，基线目录未改）分别跑三个实现——重构后工厂版、重构前工作副本、git HEAD 版——产物 `host-api-assets.json` **三方逐字节一致**，SHA256 均为 `54d4c7e187923cb346be34f65e2e01597f7d14a94551e4f5cb0e80605acaed46`，统计同为 `calls=513 mapped=463 unique=409 blocked=50`。证据说明 `/tmp/hai-equiv/EQUIVALENCE.md`。
- 该目录里基线 JSON（`b6e2ea31…fdc3a6`）与本次不同，差异已定位为**基线比 HEAD 旧**：仅 4 条 `mode:'api'` 调用由 blocked(`request-option-requires-adapter:mode`) 变为可发布（新增 2 个资产 code，mapped 459→463、blocked 54→50），其余 509 条判定逐一相同；`mode:'api'` 处理在 git HEAD 里就存在，不是本轮引入，也不是工厂抽取引入。
- 复跑纪律：182 的 `/opt/page-symbol-assets-20261113/studio/scripts/page-symbols/` 里曾临时放过 `host-api-assets.orig.mjs` / `.head.mjs`，已移到 `/tmp/hai-equiv/{orig,head}-script.mjs`，目录恢复原状。若再要跑等价性，用上面的三脚本对拍，不要去改基线目录。
- **证据复核（定向 v4）**：`directed-2b72-20261114-v4-overlay-safe/compiled/source-2b72cb59d92e4482e87a.json` canonical = 字节 = `ff503ab3430237fc701d7b080c447fc0795ca76c7f2d56bbcaa9bee2d3a70e3c`，与记录一致；`browser-v4-canvas-allow-forms-r2/checks.json` SHA256 `5d994d0af45cbada7de014f5d6a3752200f973cde0702e34b9835b09c5b15511`，12 项 `passed=true`、`pageErrors/consoleErrors/externalRequests` 全空。该 code 也在 918 包内（grep 命中）。
- **Profile 页切片完成并入包**：`ui/src/pages/user/profile.vue` 与 CLI 模板同源页（`source-d09d50a7be7fcfbe8cfc` / `source-12c4db4ca9b4a0bd9f16`）在 `output/alias-virtual-isolated-20261114-v2/profile` 编译（各 19 文件、24 个锁定 npm 模块）。浏览器正样本 **10/10**，产物绑定 `f73d4fba6654514e4c3c1770da0c3398ec3b81b6f3d4729d7e6da53c01a626ac`，`proof-report.json` SHA256 `d456a4ee5408823bd41966c4e6a00c74aa58fa0084b66e80c397ed83d6d66bb5`；负样本 `omit-visit-tenant`（9 项、红在租户头）与 `omit-resource-origins`（4 项、红在来源白名单）均退出 1。
- 为此修的真实平台缺陷：沙箱 iframe 内的服务端图片需要宿主声明的来源白名单。`canvas-kernel/src/template/build-config.mjs` 新增 `hostResourceOrigins(appConfig, pageOrigin)`；`html-symbol.mjs` 新增 `htmlLiveResourceOrigins()` 校验与 `htmlLiveDocument({ resourceOrigins })` 注入 `img-src`/`media-src`，**`connect-src` 仍 `'none'`**；`DrawingCanvas.vue`、`HtmlSymbolStage.vue` 已接线；`html-symbol.test.mjs` 44/44。设计说明写进 `docs/finished/html-in-canvas-embedding/README.md`。
- `verify-profile-canvas.mjs` 补 `artifactSha256`（canonical）与 `PROFILE_EXPECTED_ARTIFACT_SHA256` 漂移断言——**这是本轮发现的真缺口**：只有 `compiledFileSha256` 时 `final-bundle.mjs` 认不出产物绑定，会静默丢弃该证据（第一次构建 `browserVerified` 停在 22 就是这个原因），补上后为 24（12 组）。
- **新不可变包** `/opt/page-symbol-assets-20261113/output/import-bundle-final-255-v2.json`：925 资产 = 255 SYMBOL + 255 SCREEN + 415 API，SHA256 `705baf1e05601152ff8d214e3ce43455a802f18b6551a135278257c50022169e`；配置 `final-bundle-config-255-v2.json` SHA256 `8f8b56b0c4fe3b216f77a7ff35396e49571ad7a05cc7c00e837c23a4fd742019`。`compiledSources=254`、`blockedSources=151`、`browserVerified=24`。918 包不删，作为历史基线。
- **真实后端往返（182）**：`/opt/feature-progress-backend-20261113/studio` 用 `SCADA_SOURCE_ARTIFACTS=<925包> ./kotlin test -m iot-scada --include-classes=site.addzero.biz.iot.scada.ScadaSourceArtifactImportTest` → `SOURCE_ARTIFACT_IMPORT assets=925 symbols=255 reopened=true shared=true idempotent=true`，1 tests successful / 0 failed、耗时 151828ms，日志 `/tmp/symbol-final-255-db-20261114.log`。仍只用临时 SQLite，未写生产库。
- **协作/环境教训**：模块名是 `iot-scada` 不是路径 `lib/biz/iot/iot-scada`（后者报「Unable to resolve module」）；`--include-classes` 只吃 FQN（写短类名会 `ClassNotFoundException` + `0 tests found`）。另外该 Amper 构建目录偶尔残留 `build/artifacts/CompiledJvmArtifact/iot-scadajvmTest/kotlin-output`，会让「成功编译」后报 `IOException: Could not delete`，先删该目录再跑。
- 仍未完成：**151 个阻塞入口**（路由58/构建环境48/私有上下文47/HTTP provider29/组件provider19/未装包18…互相重叠，不能相加），完整现有页面替换、全部接口真实执行、角色菜单授权与 Canvas 逐页对等仍待验收；只有 24 个图元代码有浏览器证据。未部署、未重启生产、未写生产数据库，目标保持进行中。

### 2026-11-14 14:30 断点：全量验收环境跑通 + 角色菜单授权真实验收

- **建立自洽验收环境 `/tmp/vify-20261114/{studio,ui}`**（182）：源码用 rsync 从本机工作副本同步（排除 `node_modules`/`build`/`.git`/`dist`），依赖用 `cp -al` 从 `/opt/symbol-final-integration-20261114` 硬链接，`ui/node_modules/@zjarlin/*` 是相对软链 `../../../studio/packages/*`，所以指向同步后的源码而不是旧快照；`permission-meta/dist` 与各包 package-local `node_modules` 一并带入。此前想把 `/opt/runtime-crud-symbol-20261114/ui/node_modules` 软链过来跑构建是错的：那里缺 `@babel/standalone`（`ui/package.json` 声明了它），page-catalog 插件按依赖清单扫描时直接抛「依赖未安装」。
- **全局验收结果（全部 182 实跑）**：
  - `node --test scripts/page-symbols/tests/*.test.mjs` → **50/50**（须在含 `ui/` 的完整树跑：`source-aliases.test.mjs` 用 `repositoryRoot/ui/package.json` 取 typescript，且要解析 `studio/packages/common/ui-kit`；只同步 `studio/` 子集时报 1 个假失败）。
  - `node --test studio/packages/common/components/canvas-kernel/tests/*.test.mjs` → **83/83**（含 html-symbol 44）。
  - `ui/package.json` 里全部 17 个 `*:types` 脚本 → **17/17 通过**。
  - `node --test test/**/*.test.mjs` + ui-kit/config-center/login-ui → **127/127**；`vitest run --config vitest.catalog.config.ts` → **18/18**。
  - 生产构建 `npx vite build` → **成功 19.9s**，`dist` 51M / 449 个 asset，`dist/devtools/index.html` + `version.json` 都在，`__VUE_PROD_DEVTOOLS__` 与 `data-source-loc` 标记都还在（AGENTS §7.5 四项静态检查全绿）。
  - `scripts/verify-devtools-bar.mjs` 在**新构建产物**上 **7/7 通过**（182 只有 `chromium_headless_shell`，脚本写死 `headless:false`，本次用 `sed` 换成 `headless:true` 的临时副本跑，断言内容不变）。
- **修掉一个既有缺陷（非本轮引入）**：`ui/scripts/runtime-fullscreen/main.ts:110` 把 `savedIndustrial` 声明成 `unknown`，`structuredClone` 出来是 `{}`，与 `ScadaViewState.industrialScene: IndustrialScene` 不兼容 → `test:runtime-fullscreen:types` 一直红。**已证既有**：把本轮改动的 7 个文件换成 git HEAD 版本（`/tmp/verify-head-20261114`）复跑同一 tsconfig，报错逐字相同；改为 `let savedIndustrial = store.industrial as IndustrialScene | undefined` 后转绿。
- **角色菜单授权真实验收（用户明确要求的那条）**：新增 `lib/system/user/src/test/kotlin/site/addzero/biz/system/user/menu/MenuRoleGrantPersistenceTest.kt`（SHA-256 `6c2572c5a72c7a82784f4d6e9de2f19593055a20a6971c620e2892c9fd32bf3e`），走真实 SQLite + Jimmer + `MenuCatalogService.synchronize` + `SystemAuthenticationServiceImpl.findPermissionSnapshot`，断言五条：①同步菜单目录**不自动建** `role_menu_mapping`（授权是显式动作）；②只给租户 1 的角色 `ops` 授权时，租户 1 用户看到 1 个页面菜单、权限码含按钮的 `example:items:new`，**租户 2 用户为空**；③给租户 2 的 `viewer` 授权后两个租户看到**同一个 menu_id**，`system_menu` 行数仍是 2（不按租户复制菜单行）；④停用菜单（`status=0`）后连超管都看不到，授权与启用是两道门；⑤重新同步同一目录不清授权、不新增行。负样本强度来自②（无授权即不可见）与④（启用状态单独生效）。
  - 命令：`cd /opt/feature-progress-backend-20261113/studio && ./kotlin test -m user --include-classes=site.addzero.biz.system.user.menu.MenuRoleGrantPersistenceTest` → `1 tests successful / 0 failed`，日志 `/tmp/menu-grant-20261114.log`（SHA-256 `51c62bdc8b7f0f61f5fbd3bbdee056654f1f18bd80efa4b5682b609925923573`）。
  - 四个实测坑：`lib/system/user` 的模块名是 **`user`**（不是 `system-user` 也不是路径）；本地函数要调 suspend 必须写成 `suspend fun`（否则 `Suspension functions can only be called within coroutine body`）；夹具必须建 `system_dept`/`system_user_dept`（`AUTH_USER_FETCHER` 会带 `depts`）；按钮不进 `menus` 树（`type ne MENU_TYPE_BUTTON`），只通过权限码体现。
- 仍未完成：151 个阻塞入口分片、接口库逐端点闭环、更多页面 DrawingCanvas 对等验收、最终 bundle 重建。未部署、未重启生产、未写生产数据库。

### 2026-11-14 15:05 断点：接口库闭环量化（新增 `api-closure.mjs`）

- **判据拆分**：以前只有「已登记」有证据，「已执行」没有分开统计。新增 `scripts/page-symbols/api-closure.mjs` + `api-closure.test.mjs`（**5/5**），输入 bundle + 各切片 `host-api-assets.json` + 浏览器证据，输出逐调用三态（未登记/已登记/已执行）、按源码文件聚合、按阻塞原因归类。
- 三处刻意的口径：①`{{param}}` 只匹配一段（`/a/{{x}}/b` 不吃 `/a/x/b/extra`），正则元字符转义；②执行要求 method 与 path 同时命中，只认证据里的真实请求；③多份切片里同一 `mapping.id` 只计一次，且「有 assetCode 的版本」覆盖没有的（旧切片不能把已映射的调用冲回未登记）。
- **925 包实测**（`/opt/page-symbol-assets-20261113/output/api-closure-255-v2.json`，SHA256 `b5b47d14a104b6fb52f4d927a1997474aa89d495e8c57e7a50f38706b1050259`）：`calls=529 registered=476(89.9%) unregistered=53 bundleApis=415 proofs=5 recordedRequests=27 executed=15`。415 个 API 资产里 **407 被调用引用、8 个没有任何调用引用**。
- 未登记 53 条原因：`dynamic-path-prefix` 32 / `dynamic-request-options` 12 / `finite-url-unproven-expression` 8 / `request-option-requires-adapter:timeout` 4 / `finite-url-missing-source-call` 2 / `…:mode` 2 / `…:headers` 2 / `…:signal` 1 / `finite-url-open-function-boundary` 1。
- **口径纪律**：接口「写好」= 登记 + 被真实请求命中。现在 476 条只算登记，浏览器证据只覆盖 15 条调用（18 个源码文件），其余是「资产在、未证明接通」，不得对外说已接通。
- 复跑：`node scripts/page-symbols/api-closure.mjs <bundle.json> <out.json> --api <host-api-assets.json>… --proof <proof.json>…`（工作目录 182 的 `/opt/page-symbol-assets-20261113/output`，脚本同步在 `/tmp/full-verify-20261114/studio`）。

### 2026-11-14 16:40 断点：逐图元接口执行证据（255 全量）+ 修复两个验收缺陷

- **新增夹具 `ui/scripts/page-api-execution/`**（`index.html` / `main.ts` / `Probe.vue` / `verify.mjs`），走与生产完全相同的解析链：图元脚本 `globalThis.scada.invokeApi(code, vars)` → `/iot/scada-asset/apis/{code}` → 生产 `hostApiRequest` → 真实 `fetch`；夹具只替换传输层。`checks.json` 里 `requests[].method + path` 就是 `api-closure.mjs --proof` 认的输入。
- 四条断言：①编译图元在 `HtmlLiveLayer` 里形成真实画面（按 bbox 采样颜色数/非白比例）②接口库是唯一入口（每条业务请求必须命中已登记资产的 method+url 模板）③每条请求可回溯到接口资产 ④无未声明的外网请求。
- **255 全量扫掠**（`/opt/page-api-exec-evidence-20261114`，约 1 小时，~13s/图元）：**69 个图元真的发出业务请求，合计 75 条**；186 个失败在「接口库是唯一入口」（没有任何调用）。高频：`/system/dict-data/simple-list` 32、`/system/auth/get-permission-info` 26。
- **本轮修掉两个「验收脚本自己错」的问题，都不是图元缺陷**：
  1. `externalRequests` 是模块级数组，跨图元不复位 → 第 215 个图元触发的 AMap 请求被其后 39 个图元继承，误报 40 个「有外网请求」。已改为每图元独立的 `symbolExternalRequests`。
  2. 「无外网请求」原本一律禁止，会把第三方 SDK 运行时拉 CDN 误判成缺陷。改为**按图元自己的 `npmDependencies` 声明**放行（`THIRD_PARTY_ORIGINS`，目前只有 `@amap/amap-jsapi-loader → https://webapi.amap.com`），未声明的一律红——换依赖必须改声明，不会偷偷放开。
- **r2/r3 复跑 + r4 合并**（`/opt/page-api-exec-evidence-20261114-r4`）：255 个 `checks.json`，`withRequests=69`、`totalRequests=75`、`withExternal=1`（只剩 `custom_source_b822b251a82cb4b81b62`，即真实的 AMap 依赖）、**69 个有请求的图元全部 4/4 通过**；186 个仍只有「接口库是唯一入口」一条红，原因是纯展示/编辑器组件 `onMounted` 不发请求，不是接线断裂。
- **接口闭环 v4**（`/opt/page-symbol-assets-20261113/output/api-closure-255-v4.json`，SHA256 `4f33a1d3c84b35b281ed8cf6002dfc07b9ff44f05c75656687dca3883112a648`）：`calls=529 registered=476(89.9%) executed=24 unregistered=53 bundleApis=415 proofs=259 recordedRequests=115`。executed 由 15 → 24。**注意 v2/v3/v4 的 `totals` 完全一致但文件 SHA 不同，是序列化差异不是数据漂移。**
- **npm 依赖已真实进入图元**：255 个图元里 **254 个带 `npmDependencies`**，合计 1112 条引用，前几位 `element-plus@254`、`vue-i18n@250`、`@iconify/iconify@249`、`vue-router@246`、`dayjs@39`，另有 `three` / `leafer-ui` / `cropperjs` / `crypto-js` / `dxf-parser` / `@baklavajs/*` / `@amap/amap-jsapi-loader`。多文件源码形态是 `content.html = { source, sourcePackage, parameters }`，**任何按字符串扫 `html` 的统计都会漏掉全部 255 个图元**（本轮踩到并修正）。
- 8 个无源码调用引用的 API 资产里，5 个是 `runtime_crud_{metadata,page,create,update,delete}`：它们由 `studio/packages/common/infra/runtime-crud/frontend/source-assets.mjs` 的 `RUNTIME_CRUD_SOURCE_APIS` 声明、经 `invokeApi('runtime_crud_*')` 调用，**不是死资产**；另 3 个（`thing-binding/create`、`thing-binding/update`、`driver-binding/delete`）来自 `useIngestionConfiguration.ts` 的模板字符串 URL（`${base}/create` 之类），属 `dynamic-path-prefix` 已知类，不是漏登记。
- 仍未完成：151 个阻塞入口分片、53 条未登记调用的适配器、Canvas 逐页对等（目前 24 个图元代码有浏览器证据）。未部署、未重启生产、未写生产数据库。

### 2026-11-14 19:07 首页概览多文件图元样例

- 在 `studio/packages/biz/scada-symbols/frontend/graphics/symbol-source-package/examples/home-overview/` 完成 7 文件源码包：`Main.vue`、3 个子 Vue 组件、`AppIcon.vue`、`home-content.ts`、`home.css`。设计视口 `1024×640`。
- 图标依赖精确锁定 `@element-plus/icons-vue@2.3.1`；编译期静态内联并写入版本与 SHA256 锁，运行期不发 npm/CDN 请求。
- 新增 `ui/scripts/home-overview-symbol/` 与 `ui/scripts/verify-home-overview-symbol.mjs`，走真实多文件编译、`DrawingCanvas`、`HtmlLiveLayer` 和沙箱 iframe，不是直接挂载 Vue 源组件。
- 浏览器验收 6/6：1024×640 沙箱、三卡与 npm 图标、三列布局与无文字重叠、真实点击回传 `CHANGE open`、零页面/console/外网错误、卸载回收 iframe。
- 缩放 iframe 的 `FrameLocator.boundingBox()` 会返回未缩放的子坐标加偏移；验收改为读取沙箱 `getBoundingClientRect()`，按 iframe 实际显示框映射后调用 `page.mouse.click()`，保留真实浏览器输入管线。
- 相邻回归通过：`test:symbol-npm:model` 19/19、`test:source-component-runtime:browser` 6/6、`source-package.test.mjs` 16/16。
- 证据：`ui/artifacts/home-overview-symbol/rendered.png`、`ui/artifacts/home-overview-symbol/checks.json`。临时树：`macmini-lan:/tmp/vify-home-overview-20261114-a`；182 当日离线，未部署、未重启生产、未写生产数据库。
- 此前在 5174 图元工坊临时插入的 `custom_10` 从未点击 Save，不是持久化图元；等同日 182 恢复后刷新/丢弃未保存画布修改并复核回到 4 对象、0 个 live iframe。

### 2026-12-07 数据桥接页淘汰（后续无断点）

- 「数据流转 / 数据桥接」页（`studio/packages/biz/iot/iot-rule/frontend/views/iot/rule/databridge/`）
  已整族退役：页面、配置子表单、shared 契约、`/iot/data-bridge/**` 占位路由与菜单行一起删除。
  上面 03:24 / 03:35 等段落里的 `verify-bridge.mjs`、`evidence/bridge/`、
  `evidence/bridge-negative/` 是当时的事实记录，对应文件已删除，不要再按那些命令复跑；
  需要图元验收时改跑仍在跟踪的 `verify-{alert,area,dict,download,notify,scss,props}.mjs`。
