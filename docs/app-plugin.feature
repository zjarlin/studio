@plugin-platform @todo
Feature: 应用插件体系
  需求来源：用户会话需求（2026-10-15 起）。一个功能插件 = 后端 + 前端 + 清单，
  按功能切分，而不是按技术层切分。

  适用范围：studio/lib/common/plugin/*（宿主无关契约）与 backend（唯一宿主的装配与消费）。

  参照物：DSH 的宿主/客户端双半与 slots；Grafana 的前后端双半插件；hashicorp go-plugin 的进程握手图案；
  Extism + Chicory 的纯 JVM Wasm 边界。

  明确不借鉴：把 Java/Kotlin 编译为 Wasm；服务网格网关；第二套应用壳。

  Background:
    Given 平台唯一宿主是 backend
    And 宿主持有唯一用户会话、唯一权限判定与唯一数据范围计算
    And 禁止新建第二套 Vue 壳、Electron 宿主、sidecar 桥或 JVM 入口
    And 桌面 JRE 由 jlink 精简产出并打进 Electron 包

  Rule: 插件清单与包格式是唯一事实源（阶段一）

    @contract @phase-1
    Scenario: T1.1 清单声明完整元数据
      Given 一个待装载的插件包
      When 读取其 plugin.yaml
      Then 必须包含 id、name、version、runtime、dependsOn
      And runtime 只能是 in-process、wasm、process 三者之一
      And 必须声明提供的权限码、菜单、路由、健康检查与数据范围需求
      And 任一必需字段缺失或取值非法时，宿主以中文错误立即失败

    @contract @phase-1
    Scenario: T1.2 插件包固定为三合一形状
      Given 一个已发布的插件包
      Then 目录必须包含清单、后端产物与前端产物三部分
      And 前端产物必须是宿主可直接装载的中立模块，不得自带应用壳
      And 包内不得包含品牌名、公司名、服务器地址或凭据

    @contract @phase-1
    Scenario: T1.3 清单校验复用既有失败语义
      Given 一组声明了重复标识、缺失依赖或循环依赖的插件
      When 调用 resolveEnabledPluginOrder()
      Then 立即抛出异常并列出全部冲突项
      And 错误信息为中文且不吞掉首个错误之后的冲突

    @contract @phase-1
    Scenario: T1.4 lib/common/plugin 具备 Agent 接入入口
      Given 一个新的维护者或 Agent 进入 lib/common/plugin
      Then 存在模块根 AGENTS.md，说明职责边界、公共 API、最小示例与验证命令
      And README.md 指向该 AGENTS.md，不复制易失效的大段内容

  Rule: 插件运行时分为三档，调用方不感知差异（阶段一、四、五）

    @contract @phase-1
    Scenario: T2.1 三档共用同一运行时契约
      Given 任一一档的插件实现
      When 宿主调用其运行时接口
      Then 必须支持 start、stop、health、describe
      And 档位差异只体现在实现内部，不出现在调用方代码

    @contract @phase-1
    Scenario: T2.2 同进程档复用既有装配链路
      Given 一个用 Kotlin 编写的 JVM 插件
      When 宿主装配该插件
      Then 由 Koin 完成依赖注入
      And 其常规业务端点复用元数据生成的 Controller 与 OpenAPI 契约
      And 插件不得自建第二套路由装配或第二个 HTTP 入口

    @runtime @phase-4
    Scenario: T2.3 运行时宿主按语言承载多个插件
      Given 同一语言下存在多个进程档插件
      When 宿主启动运行时宿主层
      Then 一个进程承载该语言的多个插件，而不是每个插件独占一个进程
      And 进程档复用既有 sidecar 生命周期管理，不新建第二套桥

    @runtime @phase-4
    Scenario: T2.4 进程档使用动态端口与进程凭据
      Given 宿主启动一个进程档插件
      Then 端口由宿主动态分配或在启动后回传
      And 进程凭据经环境变量或标准输入传入，不得出现在命令行参数中
      And 插件声明监听方式与健康检查路径

    @security @phase-4
    Scenario: T2.5 进程凭据与用户身份严格分离
      Given 一个已启动的进程档插件
      Then 进程凭据只能证明请求来自宿主
      And 用户身份只能由宿主另行注入
      And 插件不得把进程凭据当作登录态使用

    @runtime @phase-4
    Scenario: T2.6 进程档崩溃后重建并重注入身份
      Given 一个进程档插件在运行中退出
      When 宿主检测到退出并重启该插件
      Then 宿主重建进程凭据并重新注入当前用户身份
      And 插件不得沿用重启前的身份缓存

    @wasm @phase-5
    Scenario Outline: T2.7 引入纯 JVM 的 Wasm 运行时
      Given 候选运行时 <artifact>
      Then 选型结论为 <verdict>
      And 结论必须能解释为什么满足或不满足 jlink 桌面打包约束

      Examples:
        | artifact                                   | verdict                                           |
        | org.extism.sdk:chicory-sdk-core:0.3.0      | 采用：纯 JVM、零原生依赖、不走 JNI，跨平台同构    |
        | com.dylibso.chicory:runtime:1.4.0          | 采用：随 chicory-sdk-core 传递引入                |
        | com.dylibso.chicory:wasi:1.4.0             | 采用：随 chicory-sdk-core 传递引入                |
        | com.dylibso.chicory:compiler:1.4.0         | 采用：随 chicory-sdk-core 传递引入                |
        | org.extism.sdk:extism:1.1.0                | 不采用：JNA 版，需随包分发各平台原生 libextism    |
        | io.github.kawamuray.wasmtime:wasmtime-java | 不采用：原生绑定，最后提交 2023-10-07，已停止维护 |
        | org.pf4j:pf4j:3.16.0                       | 不采用：仅支持 JVM 插件，无法承载跨语言           |

    @wasm @phase-5
    Scenario: T2.8 Wasm 档 ABI 固定
      Given 一个编译到 Wasm 的插件
      When 宿主调用其导出函数
      Then 入参与出参按字节流传递，并以约定的 JSON 编码
      And 错误以非零返回码与可读消息表达
      And 超时语义由宿主定义且可配置

    @wasm @security @phase-5
    Scenario: T2.9 宿主函数暴露受控能力
      Given 一个 Wasm 插件
      Then 身份声明、数据范围、日志、配置与受控 HTTP 只能通过宿主函数获得
      And 插件无法自行读取宿主环境变量、用户令牌或数据库连接
      And 未声明的宿主函数不可调用

    @wasm @runtime @phase-5
    Scenario: T2.10 Wasm 档具备资源上限与熔断
      Given 一个 Wasm 插件实例
      When 单次调用超过内存、时间或调用次数上限
      Then 宿主中止该次调用并返回可读错误
      And 其他插件与宿主不受影响
      And 插件卸载时释放全部实例与缓存

    @wasm @acceptance @phase-5
    Scenario: T2.11 至少两种语言的 Wasm 最小插件端到端通过
      Given Rust、Go、JS 中至少两种语言的 hello 级插件
      When 宿主启动并装载它们
      Then 宿主启动后即可枚举到这些插件
      And 插件能经宿主函数取得当前身份声明
      And 调用导出函数返回预期结果
      And 该结果作为 Wasm 档能否落地的唯一判据，未通过前不得宣称该档可用

  Rule: 应用级界面贡献由宿主注册表装配（阶段二）

    @ui @phase-2
    Scenario: T3.1 画布插槽范式上收为通用契约
      Given canvas-kernel 已实现的 slot、注册表、冲突校验与 setup/dispose 生命周期
      When 上收为宿主无关的界面贡献契约
      Then 画布域改为该契约的消费者
      And 既有画布行为与验收结果不回退

    @ui @phase-2
    Scenario: T3.2 定义应用级插槽
      Given 宿主渲染主界面
      Then 至少提供主面板、侧栏入口、设置页、会话内工具视图四类插槽
      And 插槽缺失或重复注册时立即失败

    @ui @phase-2
    Scenario: T3.3 前端半边使用中立边界
      Given 一个插件的前端产物
      When 宿主挂载它
      Then 通过 mount(container, props) 或等价的 Web Component 边界完成挂载
      And 不要求插件与宿主使用同一 Vue 版本或同一组件库

    @ui @phase-2
    Scenario: T3.4 菜单与路由由清单驱动注册
      Given 清单中声明的菜单与路由
      Then 宿主按声明注册，路径前缀冲突时拒绝装载
      And 插件不得直接改写宿主路由表

    @security @phase-2
    Scenario: T3.5 插件前端只走同源代理
      Given 插件前端需要访问其后端
      Then 唯一入口是 /plugin-api/<pluginId>/*
      And 宿主完成鉴权与身份注入后再转发
      And 插件前端不得持有用户令牌

    @ui @phase-2
    Scenario: T3.6 插件样式只消费宿主设计系统
      Given 一个插件的前端产物
      Then 只能使用宿主暴露的设计变量
      And 不得携带全局 reset 或独立样式体系覆盖宿主

  Rule: 身份只有一份，在宿主（阶段二）

    @security @phase-2
    Scenario: T4.1 身份声明可序列化且不含凭据
      Given 当前登录用户
      Then 插件收到的声明包含用户标识、名称、租户、有效权限码、各资源数据范围、语言与宿主版本
      And 声明中不含任何令牌、密码或 cookie

    @security @phase-2
    Scenario: T4.2 三档共用同一身份注入入口
      Given 同进程档、Wasm 档与进程档插件
      Then 三者通过同一入口取得身份声明
      And 同进程插件不得直接读取全局安全上下文
      And 否则插件无法在档位之间迁移

    @security @phase-2
    Scenario: T4.3 生命周期事件广播给所有插件
      Given 已装载的插件集合
      When 发生登录、登出、令牌刷新、切换用户或切换租户
      Then 全部插件都收到通知
      And 插件不得缓存身份

    @security @phase-2
    Scenario: T4.4 登出与切租户清理插件侧身份
      Given 用户在同一设备上登出或切换租户
      Then 宿主主动清理插件侧身份
      And 下一个用户打开插件时看不到前一用户的数据

    @security @phase-2
    Scenario: T4.5 外部身份源只在宿主接入
      Given 平台接入 OIDC、LDAP 或 CAS
      Then 回调、会话与登出只在宿主完成
      And 插件不得自行发起身份认证

    @security @phase-2
    Scenario: T4.6 功能权限双保险
      Given 一次插件请求
      Then 宿主在代理层判定权限并作为权威结论
      And 插件内部可再判一次作为纵深
      And 插件不得自建权限表

  Rule: 行级数据权限按资源下发并在执行点强制（阶段三）

    @security @phase-3
    Scenario: T5.1 数据范围按资源声明
      Given 同一用户访问不同资源
      Then 每个资源各自拥有数据范围
      And 不得用单一全局 deptIds 表达所有资源

    @security @phase-3
    Scenario: T5.2 多角色数据范围取并集
      Given 用户拥有多个角色
      Then 数据范围按并集计算
      And 该语义写入契约文档且所有插件一致实现

    @security @phase-3
    Scenario: T5.3 读、写、归属三件事同时覆盖
      Given 一个受行级权限约束的资源
      Then 查询必须过滤越权行
      And 更新与删除只能作用于范围内的行
      And 新增必须自动写入归属字段
      And 只做查询过滤视为未完成

    @security @phase-3
    Scenario: T5.4 提供范围转查询条件的执行辅助
      Given 插件作者需要实现范围过滤
      Then 平台提供各语言的辅助方法
      And 辅助方法覆盖查询、更新、删除与新增归属

    @security @phase-3
    Scenario: T5.5 生产端与桌面端分别落实范围执行
      Given 生产使用 PostgreSQL、桌面使用 SQLite
      When 评估数据库强制方案
      Then 生产端可评估行安全策略并与租户及业务项目成员范围统一表达
      And 桌面端明确退化为应用层执行
      And 差异写入文档，不得默认两端等价

    @security @phase-3
    Scenario: T5.6 范围缓存必须失效
      Given 角色、部门或项目成员关系发生变更
      Then 相关范围缓存立即失效并广播
      And 禁止长期缓存导致调岗后仍可见旧部门数据

    @security @acceptance @phase-3
    Scenario: T5.7 越权用例作为验收证据
      Given 两个数据范围不相交的账号
      When 二者分别请求同一接口
      Then 返回集合不相交
      And 越权写操作被拒绝
      And 不得用界面过滤或前端隐藏作为通过证据

    @security @phase-3
    Scenario: T5.8 非 JVM 档的数据访问统一经宿主
      Given 一个 Wasm 档或进程档插件
      Then 读写数据只能经宿主接口
      And 数据范围由宿主在执行点施加
      And 插件不得自带数据库连接或拼装绕过范围的查询

  Rule: 插件准入是安全边界（阶段六）

    @acceptance @phase-6
    Scenario: T6.1 上架校验覆盖清单、权限与样式
      Given 一个待上架插件
      Then 校验清单合法性
      And 校验权限码归属
      And 校验路由前缀不冲突
      And 校验只使用宿主设计变量
      And 校验无品牌名与业务环境硬编码

    @acceptance @phase-6
    Scenario: T6.2 越权一致性测试是上架门槛
      Given 一个待上架插件
      Then 必须通过越权测试集
      And 宿主升级后该测试集持续复跑

    @tooling @phase-6
    Scenario: T6.3 提供插件工具链
      Given 插件作者开始新插件
      Then 提供脚手架、清单校验命令、本地装载与卸载
      And 工具行为与宿主实际装载一致

    @tooling @phase-6
    Scenario: T6.4 提供插件作者指南
      Given 插件作者需要接入宿主
      Then 提供形态对齐 canvas-kernel/skills/symbol-plugin-authoring/ 的 skill
      And 指南指向真实源码与验证命令

  Rule: 交付门禁

    @acceptance
    Scenario: 不得用弱证据宣称完成
      Given 任一 TODO 标记为完成
      Then 必须记录基线提交、执行命令与结果
      And 不得用界面过滤、夹具或单元测试冒充行级权限与跨进程身份验收
