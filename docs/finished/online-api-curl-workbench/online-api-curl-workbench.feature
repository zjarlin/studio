@online-api-curl-workbench @owner-canvas @implemented-unverified
Feature: 在线接口工作台：curl 导入与画布取值绑定
  一条 curl 应当能在编辑器里原样变成「方法 + 地址 + 请求头 + 请求体」，
  反过来表单也要能渲染成可直接粘贴的 curl；接口存下来之后，
  画布图元要能点选响应里的字段（含根数组的 `[0].name`）并读到那一行的值。
  规则只有一份，在 `packages/common/components/online-openapi/frontend/curl.mjs` 与
  `packages/common/components/online-openapi/frontend/api-value.mjs`；本文件只描述可观察行为。

  Rule: R1 快捷键只在自己的页签、自己的时机响应
    Scenario: R1.1 ⌘O 打开、Esc 关闭、再打开
      Given 接口库页签在前台，且没有任何对话框
      When 按 `Meta+O`
      Then 出现标题为「粘贴 curl 新建接口」的对话框
      And 按 `Escape` 后对话框关闭
      And 再按 `Control+O` 仍能打开（关闭路径不得摘掉监听）
      # 证据：`cd ui && CHROME_EXECUTABLE=/usr/bin/chromium xvfb-run -a node scripts/verify-api-curl.mjs`

    Scenario: R1.2 不在前台就把快捷键让给浏览器
      Given 页签已切走（宿主传 `:shortcut-active="false"`），或面板被 `v-show` 隐藏，或已有对话框打开
      When 按 `Meta+O`
      Then 不打开对话框、也不 `preventDefault`
      And 原因分别落在 `shortcutBlocked()` 的短路条件上，不是靠事件没绑上
      # 证据：`node scripts/verify-api-curl-negative.mjs`（去掉 `shortcutActive` 判断后该条必须变红）

    Scenario: R1.3 单按字母、带 Shift、输入法合成、按住重复都不响应
      Given 焦点在页面上（非输入控件）
      When 分别按 `o`、`Meta+Shift+O`
      Then 都不打开对话框
      And 单按 `o` 的字符不会漏进试读变量框（值仍是 `{}`）
      # 证据：`node scripts/verify-api-curl.mjs` 用例「不按快捷键不会打开对话框」

  Rule: R2 curl 与表单是同一份请求的两种写法
    Scenario: R2.1 用户原始 curl 逐项落进表单
      Given 粘贴 `curl --request GET \ --url https://jsonplaceholder.typicode.com/users`（含续行反斜杠）
      Then 预览显示方法与地址
      And 点「填入表单」后「方法」是 `GET`、「URL」是 `https://jsonplaceholder.typicode.com/users`
      And 请求头行数为 0、「请求体」为空（不凭空造 `Content-Type`）
      # 证据：`node scripts/verify-api-curl.mjs` 用例「粘贴用户原始 curl → 填入表单」

    Scenario: R2.2 表单改动立即重算 curl
      Given 「原始 curl」面板已展开
      When 加一条 `Authorization: Bearer sk-test-123` 请求头
      Then 文本变成 `curl --request GET 'https://jsonplaceholder.typicode.com/users' \ --header 'Authorization: Bearer sk-test-123'`
      And 再把值改成 `sk-test-456` 后文本跟着变，不是打开那一刻的快照
      # 证据：`node scripts/verify-api-curl.mjs` 用例「编辑请求头与请求体后，原始 curl 跟着重算」

    Scenario: R2.3 手改 curl 要人确认才回写
      Given 用户直接编辑 curl 文本
      Then 面板提示「已手工修改，还没应用」
      When 点「应用到表单」
      Then 只覆盖方法、地址、请求头、请求体
      And 「名称」仍是 `用户列表`、「标识」仍是 `api_1`
      # 证据：`node scripts/verify-api-curl.mjs` 用例「curl 手改后回写表单，只覆盖请求四件套」

    Scenario: R2.4 隐藏凭据只打码值，且禁止回写
      Given curl 面板里有一条 `Authorization` 请求头
      When 勾上「隐藏凭据」
      Then 文本里是 `--header 'Authorization: ***'`，头名与其它头原样保留
      And 输入框 `readonly`、「应用到表单」禁用
      And 取消勾选后原文恢复
      # 证据：`node scripts/verify-api-curl.mjs` 用例「隐藏凭据只打码值，取消后恢复原文」

  Rule: R3 落库形状是协议字段，不是编辑器状态
    Scenario: R3.1 保存后请求头是对象
      Given 表单里有一条 `X-Trace: demo`
      When 点「保存」
      Then 落库 `content` 是 `{"method":"GET","url":"https://jsonplaceholder.typicode.com/users?_limit=1","headers":{"X-Trace":"demo"}}`
      And 对话框不关闭，用户能接着「保存并测试」
      # 证据：`node scripts/verify-api-curl.mjs` 用例「保存后资产落库为一份可调用的 GET，编辑器留在原地」

    Scenario: R3.2 落库前的形状校验
      Then `validateApiContent` 与 JVM 侧 `OnlineOpenApiContent.validate` 同一套规则
      And 方法不在 `GET/POST/PUT/PATCH/DELETE/HEAD` 内、地址为空都报中文原因
      # 证据：`node --test studio/packages/common/components/online-openapi/test/api-content.test.mjs`

  Rule: R4 画布绑定：点字段、读那一行
    Scenario: R4.1 试读把根数组拆成「整包 + 行模板」
      Given 组态图元选了接口资产 `用户列表`，响应根是数组
      When 点「试读并选字段」
      Then 列出 `$ 整个响应体`（2 项）与 `[0]` 第一行整包
      And 行模板列出 `[0].name`、`[0].address.city` 这类可点路径
      And 不可表达成路径的键（如 `odd key`）仍列出但 `disabled`
      # 证据：`node scripts/verify-api-binding.mjs` 用例「组态选接口资产后试读，根数组按「整包 + 行模板」列出字段」

    Scenario: R4.2 点选 `[0].name` 后运行态读到那一行
      Given 试读已列出 `[0].name`
      When 点它并点「保存」
      Then 落库 `bindings.first.api = {code:'users', path:'[0].name', maxAgeMillis:30000}`
      And 运行态 `readings.first.value === 'Ada Lovelace'`、`status === 'good'`
      # 证据：`artifacts/api-binding/checks.json` 的 `state.readings`；负样本把响应倒序后该条必须变红

    Scenario: R4.3 两个图元绑同一接口只请求一次
      Given 图元 `first` 绑 `[0].name`、图元 `second` 绑 `$`
      Then 本轮 `rounds` 是 `{invokes:1, codes:['users','users']}`
      And `readings.second.value` 是 2 项数组、`status === 'good'`
      # 证据：`node scripts/verify-api-binding.mjs` 用例「第二个图元绑同一接口绑整包 $，一次请求喂两个读数」

    Scenario: R4.4 非法路径显式拒收并回填原值
      Given 已保存路径是 `$`
      When 在路径框里填 `a-b` 再失焦
      Then 提示「路径只支持 a.b 与 [0] 下标，不能写表达式；「a-b」未保存，取值路径仍是原值」
      And 输入框恢复成 `$`
      And 点保存后 `bindings.second.api.path` 仍是 `$`
      # 证据：`node scripts/verify-api-binding.mjs` 用例「取值路径非法时拒收并回填原值，不写进绑定」

    Scenario: R4.5 过期读数变 stale 而不是一直 good
      Given 绑定的 `maxAgeMillis` 是 30000
      When 把时钟推后 10 分钟
      Then `readings.first.status === 'stale'`、`state === 'offline'`
      And 时钟拨回后恢复 `good`
      # 证据：`node scripts/verify-api-binding.mjs` 用例「负样本口径：越过分页有效期后读数变 stale」

  Rule: R5 服务端是白名单代理，不是任意地址转发器
    Scenario: R5.1 origin 与方法白名单
      Then 只接受精确 origin（`scheme://host:port`），未登记的 origin 拒绝并提示配置 `app.onlineOpenApi.allowedOrigins`
      And 本站 `app.publicBaseUrl` 的 origin 天然可信，不需要抄进白名单
      And 方法只允许 `GET/POST/PUT/PATCH/DELETE/HEAD`，请求与响应各最多 64 KiB
      # 证据：`lib/common/online-openapi/impl-online-openapi-ktor/src/main/kotlin/site/addzero/starter/onlineopenapi/JvmOnlineOpenApiGateway.kt`

    Scenario: R5.2 配置来自 YAML，环境变量优先
      Then `app.onlineOpenApi.allowedOrigins` 可被 `ONLINE_OPENAPI_ALLOWED_ORIGINS` 覆盖（逗号分隔）
      And `app.onlineOpenApi.timeoutMillis` 可被 `ONLINE_OPENAPI_TIMEOUT_MILLIS` 覆盖，必须大于 0
      # 证据：`OnlineOpenApiConfig.kt` 的 `raw()`（环境变量 → YAML 标量 → YAML 列表）

  Rule: R6 验收口径
    Scenario: R6.1 只验被挂载的组件和拦截的请求
      Then 验收页只挂 `Probe` 与被测组件，后端契约全是被拦截的 `/admin-api` 夹具
      And 未跑真实网关与真实部署，结论不得外推到「线上可用」
      # 证据：`ui/scripts/verify-api-binding.mjs` 里的 `createServer` 端口注入与本脚本的 `page.route`

  静态验收命令（仓库根，本机可跑，不装依赖、不连库、不起 dev server）：
  ```bash
  # 纯函数：curl 解析/回写、取值路径语法与读取、资产内容校验
  node --test studio/packages/common/components/online-openapi/test/curl.test.mjs
  node --test studio/packages/common/components/online-openapi/test/api-value.test.mjs
  node --test studio/packages/common/components/online-openapi/test/*.test.mjs
  # 取值路径在前端读取 / 组态绑定 / 后端校验 / 契约四处必须同一套语法（走别名加载器）
  cd ui && node scripts/scada/run-tests.mjs '../studio/packages/biz/scada/scada-kernel/tests/api-binding.test.mjs'
  ```
  浏览器与会话级验收只能在 182 执行（本机没有 Chrome 依赖）：命令与逐项结果见
  [README](./README.md) 的「验收命令」与「验收结果」两节，证据目录
  `ui/artifacts/api-curl/`、`ui/artifacts/api-binding/` 及各自 `-negative`。
