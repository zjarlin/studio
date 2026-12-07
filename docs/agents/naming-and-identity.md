# 标识由名称派生（studio 侧）

> 从 `studio/AGENTS.md` 迁出（判据与措辞沿用原文件；相对链接已按新位置改写，个别过期数字已按 2026-12-05 的仓库现状核实更新）。studio 是独立 git 子仓，它的 `AGENTS.md`
> 与包级 `AGENTS.md` 共用同一份 32768 字节项目指令预算，超出的尾部会被静默丢弃；
> 本文件不计入预算，按需打开。

## 标识由名称派生

- **凡是「xx 标识」的字段，都由同一张表里的名称字段派生，不接受手输**：中文转拼音 + camelCase
  （`设备模型` → `sheBeiMoXing`、`1号泵` → `_1HaoBeng`）。标识是点位、告警、组态、采集绑定的对齐键，
  写进数据库后再改名会让这些引用集体失联，所以表单上只读、接口侧不采信客户端传值。
- 派生规则**只有一份**：`@zjarlin/ui-foundation/value/name-identifier`（`identifierFromName` /
  `uniqueIdentifierFromName`），拼接规则在同包 `value/identifier`（`IDENTIFIER_MAX_LENGTH`、
  `uniqueIdentifier`）。禁止在业务包里再写一份 `toPinyinIdentifier`、手写字符表或另一套切词参数 ——
  两套规则会生成**两个不同的标识**，而标识一旦落库就无法纠正。
- 实现位置固定：前端显示用派生值（跟着名称实时变，保存后不再变）。**落库口径默认在后端**：
  `insert` 时按名称派生、`update` 时该列不出现在可写列清单里 —— 两处都要有，绕过表单直接
  打接口也必须改不动。**迁移期的例外**是 `iot-device` 的旧协议写侧：它是 JVM 的翻译层，
  判据是「同一请求两端同结果」，而 JVM 不派生，所以那里两列可写、原样透传
  （见 `packages/biz/iot/iot-device/AGENTS.md` 与宿主 `AGENTS.md`）。别把这个例外
  推广到别的资源：SCADA 资产那一族的「后端拒改」没变。
- 同表重名按 `uniqueIdentifier` 加序号（`wenDu2`、`_1HaoBeng2`），不生成 `xxxCopy` / `xxx_2` 这类形状；
  序号规则同样只有一份，界面预期与落库值必须一致。
- 名称里没有任何可转成字母/数字的字符时（纯符号），不要编造 `untitled` 之类回退名：
  报「请填写名称」，让脏数据进不来。
- 适用范围是本仓**自有的业务资源标识**：名称字段存在、且标识被点位/告警/组态引用的那一层
  （产品 / 设备 / 物模型及其属性·动作·事件 / SCADA 变量与函数 / 设备工作台发布的 WoT 模型键 /
  图元工坊的项目图元）。
  组件标识由「协议码 + 模型键」拼出，没有独立名称；SCADA 变量与函数的 `code` 由 `asset-key.mjs`
  （`frontend/project-assets/asset-key.mjs`）按名称派生，上限 80 对齐后端 `PLAIN_CODE`，
  且与「画面之外的一切」共用撞名命名空间（后端 `validateIdentity()` 的 `kind !== 'SCREEN'`）。
  复合图元标识同样派生（`scada-editor/frontend/graphics/composition/symbol-code.mjs` 的
  `compositionCodeFromName`，`custom_` 前缀 + 名称拼音，主体上限 73 = 后端 `SYMBOL_CODE` 的 80 减前缀）；
  流程标识（`scada-flow/frontend/flow/flow-code.mjs`）与接口资产标识
  （`online-openapi/frontend/api-code.mjs`）同理，上限都取 80 对齐后端 `PLAIN_CODE`。
  **图元工坊**（`scada-symbols/frontend/graphics/symbol-editor/symbol-code.mjs` 的
  `symbolCodeFromName`）同样是 `custom_` + 名称拼音、主体上限 73，与复合图元同形：
  两者的标识都是「项目图元」标识，落库后共用同一条拒改判据；早先这里是 `custom_1` 序号，
  和名称无关、事后既猜不出也找不回。
  **唯一例外**是 OpenAPI / curl 导入：文档自带 `operationId` 时按文档标识落库，否则同一份文档重导入会
  生成第二批接口。画面 / 页面 / 大屏的 `code` 仍由作者填但后端拒改 —— 改成派生要先评估
  `iot_scada_asset` 唯一索引与跨租户工程包按 code 引用，需另立规格。
  **系统管理域的 `code`（角色、岗位、短信模板这类）不在范围内**：
  它们与既有后端契约逐字对齐、被外部系统按值引用，改造要另立规格，别顺手「统一」成拼音。
  `iot_rule` 的 `ruleCode` 也不在范围内：它要打的 `general-rule-engine` 端点在本仓 TS 后端不存在。
