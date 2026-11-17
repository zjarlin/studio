@industrial-symbol-catalog @owner-canvas @implemented-unverified
Feature: 工业图元目录存数据库
  工业图元的几何是数据，不是代码：254 条定义随迁移种入 `iot_scada_asset`（`kind='SYMBOL'`，tenant 0），
  前端与画布内核只按 `code` 引用。代码里只剩协议（分类/状态常量、校验、查找）。
  事实源是夹具 `packages/common/canvas-kernel/src/catalog/fixtures/industrial-symbols.json`，两份 SQL 由生成器产出。

  Rule: 定义只有一个来源，代码里不再有几何
    Scenario: R1.1 品类只剩协议，没有任何图元几何
      Given 画布内核的 `src/catalog/catalog.mjs`
      Then 它导出 `SYMBOL_CATEGORIES` / `SYMBOL_STATES` / `validateSymbolDefinition` / `symbolPalette` /
        `validateDefinition` / `EQUIPMENT_TYPES` / `findSymbol`
      And 文件里不存在任何 `parts` 字面量或设备几何；`findSymbol(code, catalog)` 找不到图元或没传 `catalog` 时直接抛错
      # 证据：`node --test studio/packages/common/canvas-kernel/src/catalog/catalog.test.mjs`（13/13，数据全取自夹具）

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
      # 证据：`node --test studio/packages/biz/scada-kernel/src/graphics/decoration.test.mjs`（显式传夹具）

  Rule: 两份迁移由夹具生成，可独立复算
    Scenario: R2.1 生成器与产物字节一致
      Given 夹具 254 条图元
      When 跑 `node studio/scripts/scada-symbols/build-seed-migrations.mjs --check`
      Then 两份迁移与夹具同源，EXIT=0；产物被手改过则 EXIT=1 并点名文件
      And 产出行写着 `图元 254 条 / 原文 284142 字节 / 资产 id 681511170000000001…681511170000000507`
      # 证据：`node studio/scripts/scada-symbols/build-seed-migrations.mjs --check`

    Scenario: R2.2 内容、摘要、字节数能脱离生成器独立复算
      Given 只读 SQL 文本、不执行数据库
      When 跑 `node studio/scripts/scada-symbols/check-seed-migrations.mjs`
      Then 逐条比对 `code` / `name` / `digest` / `bytes` / 内容原文，任一处不同即报红并给出第一个差异位置的片段
      And 同时核对幂等守卫：PG 用 `IF inserted_rows = 1 THEN`、SQLite 用历史的 `NOT EXISTS`
      # 负样本：改 1 个 digest → 报「digest 与夹具不一致」；改 1 个端口坐标 →
      # 报「第 799 个字符起不同」；删 1 条 → 报「解析到 253 条，夹具是 254 条」

    Scenario: R2.3 SQLite 种子真执行一遍
      Given `node:sqlite` 的内存库，只建种子用到的列
      When 连续执行三次同一份 SQLite 迁移
      Then 资产与历史各 254 条，行内容与修订号不变（幂等不是「不报错」）
      And 每条历史的 `digest` 与 `content_bytes` 都能从 `content_snapshot` 复算出来
      And 254 条内容全部通过 `validateSymbolDefinition`，`tenant_id=0` / `revision=1` / 历史 id = 资产 id + 1
      # 证据：`node studio/scripts/scada-symbols/verify-seed-sqlite.mjs`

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
      Then 包里只有 `custom_*`，内置图元的 284 KB 几何不被复制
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
      And 全局目录上限 1000 条（内置 254 + 项目图元余量），超出报「全局目录最多保存 1000 个图库图元」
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
  node studio/scripts/scada-symbols/build-seed-migrations.mjs --check
  node studio/scripts/scada-symbols/check-seed-migrations.mjs
  node studio/scripts/scada-symbols/verify-seed-sqlite.mjs
  node --test studio/packages/common/canvas-kernel/src/catalog/catalog.test.mjs
  node docs/tools/check-feature-docs.mjs
  ```
  以上五条于 2026-11-17 本机全绿；182 上的 Kotlin 与浏览器验收尚未执行，故本规格标
  `@implemented-unverified`，不得据此声称已交付通过。
