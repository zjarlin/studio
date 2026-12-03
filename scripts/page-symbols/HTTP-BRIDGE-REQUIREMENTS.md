# 原页面残余 HTTP 能力

2026-11-14，命令：`node studio/scripts/page-symbols/http-blockers.mjs "$PWD" "$PWD/output"`，环境为182隔离目录 `/opt/page-symbol-assets-20261113`。这只是静态分析，不代表运行验收。

全405入口中，88入口闭包仍需HTTP门面，涉及26个去重源文件。没有仅类型导入的文件；真实request传给控制器、宿主configureHttpClient也计入能力依赖。分类保留173待编译、232阻塞。

| 能力 | 入口数（重叠） | 源文件数 | 残余直接调用数 |
| --- | ---: | ---: | ---: |
| 下载 | 75 | 17 | 18 |
| 上传 | 19 | 4 | 5 |
| 动态URL | 20 | 5 | 包含于下项 |
| 未映射JSON | 21 | 6 | 19 |
| 客户端传递/提供者注入 | 3 | 2 | 非直接调用 |

`output/http-blockers.json`保留入口→源文件→完整残余调用及原映射失败原因。未映射JSON共GET8、POST6、PUT2、DELETE3。动态URL外还有显式`mode:'api'`选项，不能默默丢掉选项。

## 下载最小语义

- 仍以已保存API code选取受控宿主路径，不接受沙箱任意origin/headers。
- 请求保留params，返回Blob或ArrayBuffer及MIME；现有页面`download.excel(...)`应继续消费该结果，不删除导出按钮或另造简化页面。
- 明确沙箱下载的宿主执行入口、文件名处理和生命周期；浏览器对象URL须回收。仅返回JSON成功不能算下载通过。
- 验收真实点击、实际下载内容与文件名、错误状态、取消/卸载，以及跨身份不可复用旧结果。

## 上传最小语义

- 保留FormData多值顺序、字符串、File/Blob字节、文件名和MIME；JSON.stringify(FormData)不可接受。
- 由宿主发送multipart并生成boundary，身份只在宿主注入，返回原业务JSON形状。
- 用户导入还需`params.updateSupport`；文件夹上传需要保留文件条目与业务路径字段。
- 聊天上传是额外协议：动态uploadUrl和onUploadProgress回调。需要受控目标绑定、请求ID关联进度/完成/失败/取消，不能把回调JSON化。
- 验收真实文件选择/上传字节、服务端解析结果、进度与错误、身份切换/卸载取消。

## 动态URL与客户端注入

动态路径前缀来自业务配置或函数参数，不能直接开放任意URL。需要将配置映射为有限API code集合，或由宿主受控provider解析；业务路由元数据仍完整保留。RuntimeCrud直接消费整个RequestClient，必须先核对控制器调用面；宿主装配入口（`ui/scripts/component-shots/` 的 `Harness.vue` 与 `fixtures/host.ts`）不能被注入空客户端来「假过编译」——编译期绿、运行期 404 是同一类事故。

上述是核心协议需求清单，本轮没有修改API/编译器/native核心，也没有把这些阻塞资产加入已运行集合。
