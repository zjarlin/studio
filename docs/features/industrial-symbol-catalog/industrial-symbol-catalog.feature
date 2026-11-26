@industrial-symbol-catalog @owner-canvas @verified
Feature: 工业图元目录存数据库
  工业图元的几何是数据，不是代码：470 条定义分三批随迁移种入 `iot_scada_asset`（`kind='SYMBOL'`，tenant 0），
  前端与画布内核只按 `code` 引用。代码里只剩协议（分类/状态常量、校验、查找）。
  事实源是夹具 `packages/common/canvas-kernel/frontend/catalog/fixtures/industrial-symbols.json`（第一批 254 条）
  与 `industrial-symbols-batch{2,3}.json`（第二 / 第三批各 108 条，均由 6 组 SVG 源编译合并），
  六份 SQL（三批 × PG/SQLite）由生成器按 `seed-format.mjs` 的 `SEED_BATCHES` 产出。

  Rule: 定义只有一个来源，代码里不再有几何
    Scenario: R1.1 品类只剩协议，没有任何图元几何
      Given 画布内核的 `src/catalog/catalog.mjs`
      Then 它导出 `SYMBOL_CATEGORIES` / `SYMBOL_STATES` / `validateSymbolDefinition` / `symbolPalette` /
        `validateDefinition` / `EQUIPMENT_TYPES` / `findSymbol`
      And 文件里不存在任何 `parts` 字面量或设备几何；`findSymbol(code, catalog)` 找不到图元或没传 `catalog` 时直接抛错
      # 证据：`node --test studio/packages/common/components/canvas-kernel/frontend/catalog/catalog.test.mjs`（13/13，数据全取自夹具）

    Scenario: R1.2 插件是工厂，空数组不注册
      Given 宿主拿到图元定义（来自 DB 资产或夹具）
      When 调用 `industrialSymbolsPlugin(symbols)`
      Then 同一份内容复用同一个插件实例（按内容签名记忆化，最多留 4 份）
      And `symbols` 为空数组时返回 `undefined`，由调用方 `filter(Boolean)` 处理
      # 证据：`rg -n "INDUSTRIAL_SYMBOLS_PLUGIN" studio/packages ui/src` 应为 0 命中（旧常量已不存在）

    Scenario: R1.3 所有 catalog 默认参数是空数组
      Given `scada-kernel` 里每个接收 `catalog` 的函数
      Then 默认值是 `[]`，不是内置图元
      And 漏注入时引用图元的场景报 `unknownSymbol`，不会静默画出另一套图元
      # 证据：`node --test studio/packages/biz/scada-kernel/frontend/graphics/decoration.test.mjs`（显式传夹具）

  Rule: 每批迁移由夹具生成，可独立复算
    Scenario: R2.1 生成器与产物字节一致
      Given 三批夹具：第一批 254 条、第二批 108 条、第三批 108 条
      When 跑 `node studio/scripts/scada-symbols/build-seed-migrations.mjs --check`
      Then 六份迁移（每批 PG + SQLite 各一份）与各自夹具同源，EXIT=0；产物被手改过则 EXIT=1 并点名文件
      And 产出行写着 `第 1 批：图元 254 条 / 原文 284142 字节 / 资产 id 681511170000000001…681511170000000507`
      And 产出行写着 `第 2 批：图元 108 条 / 原文 122418 字节 / 资产 id 681511170000001001…681511170000001215`
      And 产出行写着 `第 3 批：图元 108 条 / 原文 125766 字节 / 资产 id 681511170000002001…681511170000002215`
      And 合计 `470 条 / 原文 532326 字节`
      # 证据：`node studio/scripts/scada-symbols/build-seed-migrations.mjs --check`
      # 回归钉子：后一批上线不得改动前一批产物 —— 批 1 的 md5 必须仍是
      # `c551a09d35a559eff6a90032c68fc7ce`（PG）/ `4fcd3f2219faacc7874375265126dcda`（SQLite），
      # 批 2 必须仍是 `9c12e22c56ae9f00d81ec0006c1aaab0`（PG）/ `83bea52ba7bca55444cb0e10a0495d35`（SQLite）。
      # 批 3 当前产物：`6bcf0294df63fce675176dc2b4bdef29`（PG）/ `13077fb70df6426e4bb51409ea360c98`（SQLite）

    Scenario: R2.2 内容、摘要、字节数能脱离生成器独立复算
      Given 只读 SQL 文本、不执行数据库
      When 跑 `node studio/scripts/scada-symbols/check-seed-migrations.mjs`
      Then 逐条比对 `code` / `name` / `digest` / `bytes` / 内容原文，任一处不同即报红并给出第一个差异位置的片段
      And 同时核对幂等守卫：PG 用 `IF inserted_rows = 1 THEN`、SQLite 用历史的 `NOT EXISTS`
      # 负样本：改 1 个 digest → 报「digest 与夹具不一致」；改 1 个端口坐标 →
      # 报「第 799 个字符起不同」；删 1 条 → 报「解析到 253 条，夹具是 254 条」

    Scenario: R2.2b PostgreSQL 种子真执行一遍（批 1 + 批 2 共存）
      Given 一个临时 `postgres:15-alpine`（15.19，与生产同版本）与生产三张表的真实 DDL
        （`iot_scada_asset` / `iot_scada_asset_change` / `iot_node` + `iot_register_scada_asset_node()` 触发器）
      When 按 Flyway 顺序执行两份 PG `DO` 块，然后各再重跑两轮
      Then 资产 / CREATE 历史 / 图元节点各 362 条，重跑后仍是 362（幂等）
      And 批 1 = 254 条落在 `681511170000000001…681511170000000507`、批 2 = 108 条落在 `…1001…1215`
      And `count(distinct code)=362`、231 条带设备族、六分类齐备
      And 全量 362 条 `digest` 都能由 `content_snapshot` 原文复算，`content_bytes = octet_length(...)`，
        历史 id = 资产 id + 1，抽样 `content::jsonb = content_snapshot::jsonb`
      # 证据：2026-11-17 在 182 用 `postgres:15-alpine` 一次性容器实测；临时容器与临时文件已销毁
      # 这步是等价 schema 验证；生产库真执行见 R2.2c

    Scenario: R2.2c 生产库真执行：377 条 SYMBOL，108 条第二批全部落库
      Given 182 生产库 `water_treatment` 与已应用的 `V20261117_010000`（269 条 SYMBOL：254 内置 + 15 `custom_*`）
      When 在 `--single-transaction -v ON_ERROR_STOP=1` 里执行 `V20261118_010000` 的 `DO` 块
      Then `SYMBOL and deleted=0` 从 269 变成 **377**，其中内置 362（254 + 108）、`custom_*` 15
      And `id` 落在 `681511170000001001…681511170000001215` 的资产 / CREATE 历史 / 图元节点各 **108**
      And 六分类各 18 条、`count(distinct code)=377`、108 条 `parts` 合计 **983**、72 条带设备族
      And 108 条 `digest` 与 `octet_length(content_snapshot)` 逐条复算全对，`content = content_snapshot::jsonb` 与
        历史 id = 资产 id + 1 全对；`fill`/`stroke` 越界 token **0** 处、`code` 命名越界 **0** 条
      And 再执行一轮后仍是 377 / 768 / 655（幂等；655 为当轮 `iot_node` 快照，后续增量与批 2 无关）
      And 生产接口 `GET /admin-api/iot/scada-asset/symbols` 返回 377 条，其中 108 条批 2 的 `content` 去 `code`/`name` 后与夹具深比较一致
      # 证据：2026-11-18 在 182 实测；改前备份
      # `182:/root/backups/wt-symbols-batch2-20261117/{iot_scada_asset,iot_scada_asset_change,iot_node_scada_asset}.csv`
      # 接口复验证据：`artifacts/symbols-batch2/api-parity-20261118.json`（该接口不接受 `tenant-id` 头，带上即 500）。
      # 记账：psql 直执时没有 history 行；后端 jar 重建 + 容器重启后，Flyway 把它当 pending 重跑了一遍
      # （`execution_time=577` ms、零变化）并写入 rank 424（`checksum=-69986541`，与按 Flyway 算法逐行复算一致），
      # 也就是批 2 的记账**已经自愈**，不需要 repair。批 3 的缺行与处置见 R2.2c2。

    Scenario: R2.2c2 生产库真执行批 3：485 条 SYMBOL，108 条第三批全部落库
      Given 182 生产库 `water_treatment` 与已应用的 `V20261118_010000`（377 条 SYMBOL：362 内置 + 15 `custom_*`）
      When 在同一事务里先删本批 id 区间、再执行终版 `V20261118_020000` 的 `DO` 块
      Then `SYMBOL and deleted=0` 从 377 变成 **485**，其中内置 470（254 + 108 + 108）、`custom_*` 15，
        `count(distinct code)=485`
      And `id` 落在 `681511170000002001…681511170000002215` 的资产与 CREATE 历史各 **108**（历史 id = 资产 id + 1）
      And `iot_node` 里 `kind='SCADA_SYMBOL'` 的图元节点 **108** 条、`archived=0`（**不是 `SCADA_API`**）
      And 六分类各 18 条、108 条 `parts` 合计 **973**、72 条带 `equipmentType`
      And 108 条 `content = content_snapshot::jsonb`、`content_bytes = octet_length(...)`、`digest` 可由原文复算，三项 108/108/108
      And 再执行一轮 `DO` 块仍是 485 / 876 历史 / 844 节点（幂等零变化）
      And 生产接口 `GET /admin-api/iot/scada-asset/symbols` 返回 485 条，批 3 的 108 条 `content` 去 `code`/`name` 后与夹具深比较一致
      # 证据：2026-11-18 在 182 实测；改前备份
      # `182:/root/backups/wt-symbols-batch3-20261118/{iot_scada_asset,iot_scada_asset_change,iot_node}.csv`
      # 接口复验证据：`artifacts/symbols-batch3/api-parity-20261118.json`（apiTotal/apiDistinctCode = 485，verdict PASS）
      # 为什么是「重装」：批 3 的 6 组 SVG 由并行子代理交付，合并后仍有两组重画了 16 条 —— 详见
      # `docs/operations-manual-symbol-seed-application-20261118.md` 第 8 节。夹具终态 md5 `a11d799d0a47aeffc99ba83465863dfe`
      # 与生产库不一致时，先重跑 compile → merge → build-seed-migrations，再按上面的单事务重装。
      # `flyway_schema_history` 尚无 `20261118.020000` 行：这次手工直执发生在本轮容器启动之后，成品 jar 里没有这条迁移。
      # 下次发布重跑幂等 `DO` 会自动补记（批 2 就是这样补上的）；若 validate 拦停，按 `flyway repair` 补行，不要删数据。

    Scenario: R2.2d 生产页面列出并渲染第二、第三批图元
      Given 公网 `https://water-treatment.lyokm.cn/admin/#/scada/symbols` 与超管登录
      When 打开图元工坊并逐段滚动
      Then 页头显示 **「共 485 个全局图元」**（批 2 落地时是 377）
      And DOM 采集到 **485** 张卡片，内置 470 条分类分布
        `pipes 80 / instruments 84 / treatment 100 / valves 74 / machines 70 / vessels 62`
        （另有项目图库 13 / `custom` 1 / 页面 1）
      And 第二批的 45 度弯头、90 度弯头、COD 在线仪、EDI 装置、MBR 膜箱、MVR 蒸发器、ORP 计、SBR 序批池、
        TOC 分析仪、Y 型过滤器，第三批的鹅颈通气帽、耙式流量计、齿轮传动闸阀、集水坑、锥形底、
        雷达液位变送器等均渲染成可辨认的工程图形；只有 10 个 `custom_*`/HTML 图元没有 SVG（预期）
      # 证据：`artifacts/symbols-batch3/live-workshop{,-top,-mid,-bottom}.png` + `live-workshop-cards.json`
      # 批 2 的同类证据在 `artifacts/symbols-batch2/`；画布放置/连线/导出见 R2.2e

    Scenario: R2.2e 第二批进画布：放置、按端口连线、导出 SVG、浏览器成像
      Given 夹具里的 108 条第二批图元与生产导出引擎 `scada-kernel/frontend/graphics/scene-core.mjs`
      When 逐条调 `exportSymbolSvg`、再把 108 条一起放进 1500×1800 场景过 `validateScene`
      Then 108 条单图导出全部合法：有 `viewBox`、无 `undefined`/`NaN` 泄漏、path 数 = 几何部件数、
        text 数 = 文本部件数、`data-scada-id` 数 = 部件数（983 个部件对应 969 path + 14 text）
      And 108 条同场景放置后无一条被 `validateScene` 夹取坐标（越界即判红，不静默吸回画布内）
      And 76 条带 in/out 端口的图元按 `out→in` 连成 19 条链、57 条连线，导出后节点与连线共 **803** 个唯一 `data-scada-id`
      And 108 条声明的 **239** 个端口（含 `suction`/`discharge`/`feed`/`cake` 这类专用端口）逐个建两节点场景求锚点，
        239 个全部可解析、失败 0
      And 负样本三条（坏端口名 / 自连 / 未知图元）都被 `validateScene` 拒绝
      And 真实 Chrome 渲染管线图，按每个图元的 bbox 区域采样：76 条全部有着色，覆盖率最小 0.132、中位 0.327
      # 证据：`node studio/scripts/scada-symbols/audit-batch2-canvas-export.mjs` EXIT=0
      # 产物：`artifacts/symbols-batch2/canvas-export-20261118.json` + `canvas-pipeline.png`（1440×3810，19 条链）
      # 走生产导出引擎，不另写几何实现；端口锚点必须用真定义对象做负样本，深拷贝会让负样本假绿

    Scenario: R2.2e2 第三批进画布：同一套判据，另一批数据
      Given 夹具里的 108 条第三批图元与同一个生产导出引擎
      When 跑 `node studio/scripts/scada-symbols/audit-batch-canvas-export.mjs --batch 3`
      Then 108 条单图导出全部合法，`data-scada-id` 合计 = **973** 个部件（955 path + 18 text），
        单图字节 946–2573 B
      And 108 条同进 1500×1800 场景无一条被夹取坐标
      And 92 条带 in/out 连成 **23 条链 / 69 条连线**，导出 **984** 个唯一 id（163632 B）
      And 108 条声明的 **272** 个端口全部可解析、失败 0（16 条图元按设计没有 in/out）
      And 三条负样本均被拒；Chrome 按 bbox 采样 92 条全着色，覆盖率最小 0.165、中位 0.413
      # 证据：`artifacts/symbols-batch3/canvas-export-20261117.json`（verdict PASS）+ `canvas-pipeline.png`（1440×4570）
      # 脚本与判据和批 2 完全是同一份实现，只有 `--batch` 不同 —— 这正是把脚本参数化的目的

    Scenario: R2.2f 图元工坊的两条浏览器套件（182，当前源码）
      Given 182 的临时检出 `/root/wt-scada`（保留 `node_modules`，源码用 rsync 覆盖到当前提交）
      When 跑 `node scripts/verify-symbol-library.mjs` 与 `node scripts/verify-global-symbols.mjs`
      Then `verify-symbol-library` 七条全 PASS：页头无解释段落、卡片只有「编辑 / 归档」、
        编辑器含元数据（标识只读 + 名称 + 分类 + 宽高数字输入）与五种模式、一次保存只发一条写入、
        新建走同一对话框并落模板配方、变更历史读全局端点、无未捕获异常
      And `verify-global-symbols` 九条全 PASS：菜单目录登记图元角色权限、授权前不挂编辑器也不请求图元、
        保存失败保留草稿可重试、历史与回收站走图元端点、归档恢复保持同一资产身份、身份切换隔离晚到结果
      And 两条套件都只打 `/iot/scada-asset/symbols*`，不带 `tenant-id`（整租户端点会覆盖画面与变量）
      # 证据：`artifacts/symbols-batch2/browser/{symbol-library,global-symbols}/`（results.json / checks.json + 8 张截图）
      # 与原始退出码日志：`artifacts/symbols-batch2/browser/182-{symlib,globalsym,pagecat}-20261118.log`
      # 环境：`LANG=C.UTF-8 LC_ALL=C.UTF-8` + `PLAYWRIGHT_MODULE=playwright-core` + `CHROMIUM_PATH=/usr/bin/chromium`
      # 陷阱：Vite 冷启动预打包 monaco 会重载页面并丢 `__probe`，首跑红属缓存未热，热后重跑即可；
      # `studio/node_modules` 需可见 `crypto-js`（pnpm store 不提升），缺了 `ui-kit/account/captcha.mjs` 解析失败、页面超时
    Scenario: R2.3 SQLite 种子真执行一遍（三批共存）
      Given `node:sqlite` 的内存库，只建种子用到的列
      When 在同一个连接里按 Flyway 版本序跑三批 SQLite 迁移，再把每批重复执行三次
      Then 全库资产与历史各 470 条，行内容与修订号不变（幂等不是「不报错」）
      And 每条历史的 `digest` 与 `content_bytes` 都能从 `content_snapshot` 复算出来
      And 470 条内容全部通过 `validateSymbolDefinition`，`tenant_id=0` / `revision=1` / 历史 id = 资产 id + 1
      And 每批条数落在自己的 id 区间内，三批区间互不重叠、跨批 code 不撞车
      # 证据：`node studio/scripts/scada-symbols/verify-seed-sqlite.mjs`
      # 陷阱：18 位 id 超出 JS number 精度，区间条件必须内联进 SQL 文本或用 CAST(... AS TEXT) 比较

    Scenario: R2.3b 后端五例证明种子幂等与只读（SQLite 真执行）
      Given `IndustrialSymbolSeedMigrationTest` 用 `@TempDir` 建临时 SQLite，并按 Flyway 版本序跑全部迁移
      When 执行 `./kotlin test -m iot-scada`
      Then 五例全绿：各批身份与字节可复算、三批共存且身份区间不重叠、重复执行不新增资产也不补写历史、
        同 code 已有图元时保留原身份与内容、内置图元拒绝改写与归档且不进工程包
      And 同一轮里 Flyway 把 `20261118.010000 - seed industrial symbols batch2` 与
        `20261118.020000 - seed industrial symbols batch3` 都作为真实迁移应用（SQLite 侧各落一行）
      # 证据：`artifacts/symbols-batch3/kotlin-test-iot-scada-20261118.log`（176/176 通过，0 失败；
      # 批 2 的同名日志在 `artifacts/symbols-batch2/`）
      # 环境：182 上独立检出 `/root/wt-kotlin`；必须显式 `LANG=C.UTF-8 LC_ALL=C.UTF-8` 与
      # `-Dsun.jnu.encoding=UTF-8`，否则中文测试方法名写 class 文件时报 InvalidPathException

    Scenario: R2.4 第二批从 SVG 源编译并按清单合并
      Given 第二批拆成 6 组 SVG 源（`fixtures/src/batch2/<group>.json`，尺寸统一 128×128）
      When 跑 `node studio/scripts/scada-symbols/compile-symbol-sources.mjs --all`
      Then 每组编译成功、逐条通过 `validateSymbolDefinition`，并用真实 Chrome 画出 4 列联系表做像素验收
      And 判据是着色面积 5.5%–92%、外框长边 ≥50% 画布、短边 ≥18% 画布、离边 <2px 报红、部件数 <2 报红
      And 每组 18 条（合计 108 条），编译出 983 个部件
      # 证据：`CHROME_PATH=… node studio/scripts/scada-symbols/compile-symbol-sources.mjs --batch 2 --all` EXIT=0
      # 形状证据：`artifacts/symbols-batch2/{machines,vessels,valves,pipes,instruments,treatment}.png`

    Scenario: R2.4b 第三批同样从 SVG 源编译（判据收紧到 6%–90%）
      Given 第三批 6 组 SVG 源（`fixtures/src/batch3/<group>.json`，128×128）
      When 跑 `compile-symbol-sources.mjs --batch 3 --all`
      Then 每组编译成功、逐条通过 `validateSymbolDefinition`，真实 Chrome 联系表逐格可辨认
      And 判据：着色 6%–90%、外框长边 ≥64px、短边 ≥24px、留边 ≥2px、部件 3–14
      And 每组 18 条（合计 108 条），编译出 **973** 个部件、72 条带 `equipmentType`
      # 证据：`artifacts/symbols-batch3/compile-report.json` + 6 张 `<group>.png`
      # 编译脚本按 `--batch N` 读 `fixtures/src/batch<N>/`，并每组各写 `<group>.report.json`（聚合读目录）

    Scenario: R2.5 合并按清单顺序固定资产 id
      Given 6 组编译产物与 `scripts/scada-symbols/batch2-plan.json` 的 `[code, 中文名]` 清单
      When 跑 `node studio/scripts/scada-symbols/merge-symbol-batch2.mjs`
      Then 按 `machines → vessels → valves → pipes → instruments → treatment` 顺序、组内按清单顺序合并出 108 条
      And 校验条数与清单一致、code 与第一批 254 条及组间均不撞车、`category` 落在协议枚举
      And 设备族规则：`pipes` / `instruments` **必须没有** `equipmentType`，其余组必须在各自允许集合内
      And 合并结果为 108 条 / 983 部件 / 72 条带设备族
      # 证据：`node studio/scripts/scada-symbols/merge-symbol-batch.mjs --batch 2 --check`
      # 顺序即身份：重排清单等于重排资产 id，会让已发布的图元引用指向另一条图元

    Scenario: R2.5b 第三批按 batch3-plan.json 合并
      Given 6 组编译产物与 `scripts/scada-symbols/batch3-plan.json`
      When 跑 `merge-symbol-batch.mjs --batch 3`
      Then 合计 **108 条 / 973 部件 / 72 条带设备族**，六分类各 18；code 与批 1、批 2 均不撞车
      And 合并产物 md5 为 `a11d799d0a47aeffc99ba83465863dfe`；改几何后必须重新核对这一条
      # 证据：`node studio/scripts/scada-symbols/merge-symbol-batch.mjs --batch 3 --check` EXIT=0
      # 血泪教训：批 3 的子代理在合并后仍改了两组 16 条，产物过期 → 生产库需按单事务重装（见 R2.2c2）

  Rule: 内置图元只读，工程包不搬它们
    Scenario: R3.1 非 custom_ 前缀一律拒绝写入
      Given 一条内置图元（`code` 不以 `custom_` 开头）
      When 保存、归档、删除或从归档恢复它
      Then 抛「内置图库图元只读，请复制为项目图元后再修改」
      And `SYMBOL` 的 code 允许短横线（`[A-Za-z_][A-Za-z0-9_-]{0,79}`），其它资产仍不允许
      # 证据：`cd studio && ./kotlin test -m iot-scada` 的 IndustrialSymbolSeedMigrationTest 第四例

    Scenario: R3.2 工程包导出过滤、导入拒绝
      Given 当前租户有内置图元与 `custom_*` 图元
      When 导出工程包
      Then 包里只有 `custom_*`，内置图元的 520 KB 几何不被复制
      And 导入一个含内置图元的包时 `planBundle()` 返回 `canImport=false` 并逐条报冲突，
        `importBundle()` 直接抛 `ValidationException`（预览与提交结论必须一致）
      # 证据：ScadaBundleTest（182）

    Scenario: R3.3 画面只对 custom_ 图元硬失败
      Given 一张画面引用了 `fbd-*` / `button-*` / `page-*` 等插件图元和 `custom_*` 图库图元
      Then 插件图元由前端插件注册表提供，库里本来没有行，不参与库校验
      And 缺失的 `custom_*` 才报「画面引用了不存在或不属于当前租户的图库图元」
      # 证据：ScadaAssetStoreTest / ScadaPageStoreTest（182）

  Rule: 读开放、写收敛
    Scenario: R4.1 图元对登录用户可读
      Given 一个没有 `scada:symbol:access` 的登录用户
      Then `state()` / `ensureDefaultApis()` / `exportBundle()` 仍返回 SYMBOL 资产
      And 原因：图纸按 `code` 引用图元，查看者读不到就等于画面画不出来
      # 证据：ScadaAssetStoreTest 的权限用例（182）

    Scenario: R4.2 写入仍需权限且总数有上限
      Given 用户没有 `scada:symbol:access` / `scada:engineering:access` / `*:*` 中任一个
      When 调用图元保存接口
      Then 抛「需要图元菜单权限」
      And 全局目录上限 1000 条（内置 470 + 项目图元余量 530），超出报「全局目录最多保存 1000 个图库图元」
      # 证据：ScadaAssetStoreTest（182）

  Rule: 发布快照要能画出旧页面
    Scenario: R5.1 旧快照缺内置图元时读取补齐
      Given 一个在「图元还写在前端代码里」时期发布的页面快照
      When 读取该发布版本
      Then `enrichRelease()` 按图纸引用的 `code` 从库里补齐缺失的内置图元
      And 已存 payload **不被改写**（发布是不可变追溯链，改写历史会让回滚失效）
      And 补齐后超过 16 MiB 直接报错，不静默截断
      # 证据：ScadaPageStoreTest（182）

    Scenario: R5.2 回滚产生的新版本带上补齐结果
      Given 回滚到第 N 版
      Then 产生的是第 N+1 版，`enrichRelease()` 同样生效，补齐的图元随新快照落库
      # 证据：ScadaPageStoreTest（182）

  静态验收命令（仓库根，本机可跑，均不连数据库、不装依赖）：
  ```bash
  # 夹具与迁移：三批共用同一套参数化入口，`--batch N` 换批不换实现
  for B in 2 3; do node studio/scripts/scada-symbols/merge-symbol-batch.mjs --batch $B --check; done
  node studio/scripts/scada-symbols/build-seed-migrations.mjs --check
  node studio/scripts/scada-symbols/check-seed-migrations.mjs
  node studio/scripts/scada-symbols/verify-seed-sqlite.mjs
  for B in 2 3; do node studio/scripts/scada-symbols/audit-batch-fixture.mjs --batch $B; done
  # ↑ 两层判据：夹具层永远判；证据层在无 artifacts/symbols-batch<N>/ 时标 `evidence: "skipped"`，不假装验过
  node --test studio/packages/common/components/canvas-kernel/frontend/catalog/catalog.test.mjs
  node docs/tools/check-feature-docs.mjs

  # 画布装配（放置 → 逐端口连线 → 导出 SVG → Chrome 区域采样），需要本机 Chrome
  for B in 2 3; do
    CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
      node studio/scripts/scada-symbols/audit-batch-canvas-export.mjs --batch $B
  done
  ```
  `merge-symbol-batch2.mjs` / `audit-batch2-fixture.mjs` / `audit-batch2-canvas-export.mjs` 三个旧名字仍在，
  只是钉住 `--batch 2` 的薄壳（保留旧文档、CI、人工脚本的调用点），实现在 `*-batch.mjs` 那一份里，不要各写一套。
  以上静态命令（合并两批 + 两份审计各两批 + 四条全局）与画布装配两条，于 2026-11-18 本机全绿：
  第二批 108 条与第三批 108 条各自 6 组 SVG 源编译通过、迁移可回放、SQLite 幂等、画布管线成像 PASS，
  全部 EXIT=0（两条 `audit-batch-canvas-export.mjs` 的 `verdict` 均为 `PASS`）；细节见 R2.2e / R2.2e2。
  182 侧同日补齐：`./kotlin test -m iot-scada` **176/176 通过**（含本文件五例），公网浏览器验收
  见 R2.2d，图元工坊两条浏览器套件见 R2.2f（7 + 9 条全 PASS）。
  `verify:page-catalog` 已在 182 跑通（真实工作树 **274** 条 = 目录 8 / 页面 46 / 按钮 220，诊断 29 条，
  `✓ 页面目录验收通过`）—— 与本规格无直接关系，仅记录同一轮构建机状态。
