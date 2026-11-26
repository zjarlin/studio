@api-call-logic @owner-canvas @implemented-unverified
Feature: 接口调用逻辑
  接口资产可以带一段 TypeScript：保存前编译，运行期在 opaque origin 的 iframe 里执行，
  产出的变量表取代响应体，成为节点 `path` / `script` 的数据源。
  规则与常量只有一份，在 `packages/common/components/online-openapi/frontend/logic.mjs`；本文件只描述可观察行为。

  Rule: 逻辑是资产的一部分，坏逻辑不进库
    Scenario: L1.1 保存前编译，通过才落库
      Given 接口编辑器里写了一段调用逻辑
      When 点「保存」
      Then 先把源码交给宿主编译器（`io.ports.prepareLogic`）
      And 编译通过才写资产，`content.logic = { language: 'ts', source }`
      And 源码先 `trim()`，字段里不留首尾空白
      # 证据：`cd ui && npm run test:api-library:browser`
      # 对应用例：「调用逻辑保存前编译并按logic字段落库，试运行回显变量与日志」

    Scenario: L1.2 编译失败不落库，草稿保留
      Given 逻辑有语法错误
      When 点「保存」
      Then 提示「调用逻辑语法错误：…」，资产内容保持原样
      And 编辑器里的源码不被清空，用户改完还能再存
      # 证据：`cd ui && npm run test:api-library:browser`
      # 对应用例：「逻辑编译失败不落库并保留编辑内容」

    Scenario: L1.3 空逻辑不写字段
      Given 逻辑页签内容为空或只有空白
      Then 资产的 `content` 里没有 `logic` 字段
      # 证据：`node --test studio/packages/common/components/online-openapi/test/api-content.test.mjs`

    Scenario: L1.4 形状与长度上限
      Given 声明不是 `{ language: 'ts', source }`、语言不是 `ts`、源码为空或超过 `LOGIC_SOURCE_MAX`
      Then `parseApiLogic` 直接抛中文原因，不做自动修正
      # 证据：`node --test studio/packages/common/components/online-openapi/test/logic.test.mjs`（8 条全绿）

  Rule: 执行在沙箱，能力与预算都是硬的
    Scenario: L2.1 opaque origin，只认自己的消息通道
      Given 宿主创建逻辑执行器
      Then iframe 只有 `sandbox="allow-scripts"`，没有 `allow-same-origin`
      And 文档 CSP 关掉网络，父页面只处理通道 `zjarlin-api-logic` 的消息
      And 请求标识必须匹配 `^[A-Za-z0-9_-]{1,64}$`，否则丢弃
      # 证据：`node --test studio/packages/common/components/online-openapi/test/logic.test.mjs`
      # 对应用例：「logicDocument：CSP 关掉网络，握手脚本自带 ready 与调用上限」

    Scenario: L2.2 单次预算
      Then 单次执行超时 `LOGIC_TIMEOUT`（5000ms）即失败
      And 一次执行里 `api()` 最多 `LOGIC_MAX_CALLS`（8）次
      And 日志最多 `LOGIC_LOG_MAX`（20）条、每条截到 500 字符
      And 返回值序列化后不超过 `LOGIC_RESULT_MAX_BYTES`（65536 字节）
      # 证据：`packages/common/components/online-openapi/frontend/logic.mjs` 常量与 `logic.test.mjs`
      # 对应用例：「logicResultVariables：先按字节数拒绝，再解析、再查层级」

    Scenario: L2.3 编译器只去类型，模块语法直接拒绝
      Given 源码里有 `import` 或 `export`
      When 编译
      Then 报「调用逻辑不能使用 import 或 export，需要的能力请从 input / api / log 取」
      And 类型标注被剥掉后仍是可执行 JS
      # 证据：`node --test studio/packages/common/components/online-openapi/test/logic.test.mjs`
      # 对应用例：「createLogicCompiler：去类型后可执行，语法错误与 import/export 明确拒绝」

    Scenario: L2.4 宿主没接执行器要说出来
      Given 绑定里写了 `logic`，但宿主没注入 `io.logic`
      Then 该节点读数的 `error` 是「当前宿主不支持接口调用逻辑」
      And 不静默退回读响应体（那会让取值看起来成功但全是错的）
      # 证据：`packages/common/components/online-openapi/frontend/runtime/api-polling.ts` 的 `executeLogic`

  Rule: 变量表是节点取值的数据源
    Scenario: L3.1 返回值归一
      Then 返回对象即变量表；返回标量或数组归一成 `{ value }`
      And 字段名须匹配 `^[A-Za-z_$][A-Za-z0-9_$]{0,63}$`，`__proto__` / `prototype` / `constructor` 拒绝
      And 层级超过 `LOGIC_RESULT_MAX_DEPTH`（8）或对象字段超过 `LOGIC_RESULT_MAX_ENTRIES`（200）拒绝
      # 证据：`node --test studio/packages/common/components/online-openapi/test/logic.test.mjs`

    Scenario: L3.2 取值优先级
      Given 接口声明了逻辑，节点上又写了 `script` 与 `path`
      Then 先跑逻辑得到变量表，再按节点 `script` 取值
      And 没写 `script` 时按 `path` 从变量表取值
      And 两者都没有时报「缺少取值配置」
      # 证据：`node --test studio/packages/common/components/online-openapi/test/api-value.test.mjs`
      # 对应用例：「单条取值：脚本优先于路径，缺配置直接报错」

    Scenario: L3.3 逻辑失败只影响挂它的节点
      Then 逻辑错误写进该节点读数的 `error`，同一轮里其它节点照常出值
      And 同一份「接口 + 源码」在一轮取值里只执行一次，多个节点共享同一份冻结的变量表
      # 证据：`packages/common/components/online-openapi/frontend/runtime/api-polling.ts`（按 `code\0source` 去重）

  Rule: 试运行能在保存前验证草稿
    Scenario: L4.1 草稿试运行回显变量与日志
      Given 逻辑还没保存，接口资产已存在
      When 点「试运行逻辑」
      Then 用已保存的接口发一次真实请求，把 `{ data, body, vars }` 交给沙箱
      And 面板先显示变量表 JSON，有日志时再接一段 `--- 日志 ---`
      # 证据：`cd ui && npm run test:api-library:browser`
      # 对应用例断言回显含 `"total": 3`、`--- 日志 ---`、`fixture log`，且 `logicError` 为空

    Scenario: L4.2 试运行的前置校验
      Given 接口标识非法、草稿为空，或宿主没注入 `runLogic`
      Then 分别是「接口标识需使用字母、数字和下划线…」「先写一段调用逻辑再试运行」「当前宿主不支持在编辑器里试运行调用逻辑」
      And 三种情况都不发请求
      # 证据：`packages/common/components/online-openapi/frontend/composables/use-api-library.ts` 的 `runLogicTest`

## 验收证据（一次跑完）

```bash
node --test studio/packages/common/components/online-openapi/test/logic.test.mjs
node --test studio/packages/common/components/online-openapi/test/api-content.test.mjs
node --test studio/packages/common/components/online-openapi/test/api-value.test.mjs
cd ui && npm run test:api-library:types && npm run test:api-library:browser
```
