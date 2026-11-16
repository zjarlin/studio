# OPC UA 设备会话：Agent 使用指南

## 依赖与入口

宿主依赖 `//studio/lib/biz/iot/protocol-opcua`，通过 `site.addzero.iot.opcua.NodeDeviceClients.create()` 获取 `DeviceClient`。Eclipse Milo 版本以 module.yaml 为准，不让 SDK 类型进入业务模型。

## 使用

```kotlin
val client = NodeDeviceClients.create()
val session = client.connect(DeviceConnection("opc.tcp://127.0.0.1:4840"))
try {
    val values = session.read(listOf(DeviceAddress("temperature", "ns=2;s=Temperature")))
} finally {
    session.close()
}
```

当前地址使用 OPC UA NodeId；模拟器的 `opcua:tcp://` URL 同样可作为连接输入。协议地址解析交给 SDK。读取、写入、方法与事件都在同一 SDK 会话中进行。

生产链路建议启用签名/加密（`#` 必须写成 `%23` 才能留在 URL 参数里）。证书位置用
`cert://<key>` 引用：内容加密存在平台共享对象存储里，连接串不含任何机器路径：

```
opc.tcp://192.168.1.20:4840?security-policy=Basic256Sha256&security-mode=SignAndEncrypt&
client-keystore=cert%3A%2F%2Fopcua-cert-<uuid>&client-keystore-password=<secret>&
client-key-alias=iot-client&trust-certificates=cert%3A%2F%2Fopcua-cert-<uuid>
```

`cert%3A%2F%2F` 是 `cert://` 的 URL 编码写法（前端 `URLSearchParams` 自动编码，后端
`URLDecoder` 还原）；界面上看到编码串是正常的。**只有 `security-policy` 与 `security-mode`
同时切到签名/加密时证书才会被加载**：None 策略下 `loadOpcUaCredentials()` 直接返回 null，
连接串里的证书参数不会生效，也不会在建连时报错。

## 生命周期与错误

每个连接由调用者持有并关闭。Flow 取消必须释放监控项和订阅；原生事件不能转成轮询属性变化。
`observeNodes` / `observeEvents` 各带一条 250ms 的会话存活监视：Milo 断线后订阅可能既不推送
也不报错，监视发现 `onSessionInactive` 后立即以异常结束 Flow，让 `DeviceConnections` 失效并由
后续采集周期重连（与 PLC4X 侧 `isConnected` 监视一致），不会静默挂住。
连接配置中没有声明的安全模式不能自动降级；找不到匹配端点直接报错，绝不退回明文 None。
写入超时为未知结果，禁止自动重发。

## 安全策略与证书

- 参数由 `OpcUaSecurity.kt` 解析：`security-policy`（None / Basic128Rsa15 / Basic256 /
  Basic256Sha256 / Aes128_Sha256_RsaOaep / Aes256_Sha256_RsaPss，或完整策略 URI）与
  `security-mode`（None / Sign / SignAndEncrypt）。`None` 只能配 `None`；签名/加密策略必须配
  `Sign` 或 `SignAndEncrypt`。策略名写错、组合不合法都直接抛异常。
- 端点按 **策略 URI + 模式** 精确匹配 `GetEndpoints` 结果；不匹配时报错并列出服务器可用端点，
  不会自动降级。这是生产要求：配了加密却连成明文，界面上完全看不出来。
- `client-keystore`（PKCS12/JKS，默认 PKCS12）用 JDK `KeyStore` 读取客户端证书与私钥；
  `client-keystore-password`、`client-key-password`（留空同库密码）、`client-key-alias`
  （留空取第一个私钥条目）均为敏感/可选参数。证书位置支持三种来源：`cert://<key>`
  （推荐，`DeviceCredentialStore` SPI 从共享对象存储取回**加密字节**，由
  `ByteArrayInputStream` 喂给 `KeyStore`/`CertificateFactory`，全程不落盘）、升级前的
  `cert://<旧文件名>`（回退 `IOT_OPCUA_CERT_DIR` 本地目录）与旧的绝对路径（原样读取）。
  引用只允许纯 key，含路径分隔符或 `..` 会在离线 `validate()` 阶段被拒绝。
  私钥绝不写进连接串（连接串会进配置库与界面，且有 4096 字符上限）。
- 服务端证书校验：`trust-certificates`（PEM，可含多张证书）经 `MemoryTrustListManager` +
  `DefaultClientCertificateValidator` 做信任链校验；`trust-all=true` 用
  `InsecureCertificateValidator` 跳过校验，**仅限隔离测试环境**，与 `trust-certificates` 互斥。
  签名/加密策略下二者必须二选一，否则拒绝连接。
- `validate()` 只做字符串取值与组合校验，**不读证书文件**：产品模板的离线校验不能依赖后端
  文件系统。加载失败发生在 `connect()` 建连前，不会退化成不加密连接。
- `None` 策略保持原有行为：不选证书、不设置校验器，与历史配置兼容。

### 证书上传与共享存储（界面入口，不进驱动层）

- 连接参数里的 `client-keystore` / `trust-certificates` 既可手填，也可点「上传到服务器」：
  `POST /admin-api/iot/opcua/certificates/upload?kind=keystore|trust`，实现在
  `../iot-assembly/OpcUaCertificateController.kt`、`OpcUaCertificateStorage.kt` 与
  `OpcUaCredentialStoreImpl.kt`。服务端只校验 multipart（单文件、1 MiB 上限、扩展名白名单），
  把字节交给 `save()`：`SecretTextCipher`（PBES2-HS512-A256KW + A256GCM）加密 base64 后的
  证书，写入平台 `ObjectStorage`（`platform_object_storage` 表的 BYTEA，也可切 MinIO），
  返回 `cert://opcua-cert-<uuid>`。前端只回填这个引用，服务端不落任何证书文件。
- 分层：`device-api` 定义 `DeviceCredentialStore` SPI + 进程级 `DeviceCredentialStores`
  注册表；`iot-assembly` 的 `@Single OpcUaCredentialStoreImpl` 注入 `ObjectStorage` 并在
  init 时注册。`protocol-opcua` 只依赖 `device-api`，不碰存储、不启 Koin——CLI 与纯 JVM
  单测未注册存储时自动回退本地文件。`cert://` 前缀常量在两个模块各写一份（`internal`
  对 `iot-assembly` 不可见），修改时必须同步。
- 加密密钥复用已有的 `JWT_SECRET`（`deploy.sh` 强校验必填，所有实例本就必须一致）：
  **不新增环境变量、不需要证书目录、不需要挂载卷**。
- 该端点**不匿名开放**：复用平台登录态（部署模板里 `REST_PERMISSION_VALIDATION=false` 时无需
  额外授权，开启校验的环境要给 `POST:/iot/opcua/certificates/upload` 授权）。通用
  `/infra/file/upload` 匿名且返回访问 URL，不能拿来传私钥；上传端点也不提供列举/删除。
- **旧配置兼容**：升级前上传的 `cert://opcua-trust-xxx.pem` 在共享存储里没有对应 key，
  `load()` 返回 null 后回退 `IOT_OPCUA_CERT_DIR` 本地目录；若该变量也没配，报错并提示
  重新上传证书。旧的手填绝对路径连接串同样原样读取。

### 多实例部署

证书进共享库后天然共享，不再需要 NFS / RWX PVC / 共享文件系统，也不用关心
`ATOMIC_MOVE` 在 NFS 上的语义。宿主 `backend/src/main/resources/config/common.yaml`
默认就是 `app.objectStorage.type: "pg"`（provider id 为 `pg`，对应
`impl-object-storage-postgresql` 的 `platform_object_storage` 表），线上与本地 dev
**零配置即可共享**；`minio` 同样可用。只有 `local` 是各实例各写各的本地磁盘，问题原样
存在——单机版模板（Windows/macOS 安装包）明确配成 `local`，因为它用 SQLite 且本来就是单实例。

- 所有实例的 `JWT_SECRET` 必须一致，且**不能在证书有效期内轮换**：换密钥会让已存密文
  全部解不开，报「证书 … 无法解密」。要轮换密钥必须重新上传全部证书。
- 证书轮换：上传新文件 → 改连接串引用 → 确认各实例可读 → 再清理旧 key（当前端点不提供
  删除接口，需运维在对象存储层处理）。
- 私钥以密文进 `platform_object_storage.content`，但数据库备份、只读副本仍会带密文；
  库权限与备份加密仍按机密数据处理。

### 运行态配置

证书上传**没有任何专用配置项**：`.app.env` / `.env` / `local-env.*` / 单机版 `conf/app.env`
都不需要 `IOT_OPCUA_CERT_DIR`，compose 也不再挂 `certs/opcua` 卷。已部署环境里若还留着
这个变量，留着无害（仅作为旧引用的回退路径）；删掉后必须把升级前的证书重新上传一次，
否则旧 `cert://...pem` 引用会报「不在共享凭证存储中」。

- **未解决**：`client-keystore-password` / `client-key-password` 仍是连接串里的明文参数
  （界面只是密码框遮挡），会随连接配置入库并在「连接地址」里回显；上传端点也仍不提供
  列举/删除与操作审计。

## 验证

宿主根目录执行 `./studio/kotlin build -m protocol-opcua`；真实协议验收使用独立部署的 ProtoForge 模拟服务，不需要 Python 协议 SDK；虚拟串口在其他串口验收中按需安装 socat。

- `validate()` 校验策略/模式的取值与组合、拒绝未知策略，不读证书文件；目录公开用户名、密码、安全策略与证书参数，密码类选项标为敏感项。关闭会话会完成观察流并注销会话活动监听器；整数写入拒绝小数和溢出，数组保留服务器节点的元素类型。

写入按节点读回的 SDK 类型保留 Byte/UInt16/UInt32/UInt64 与数组元素类型；无符号整数必须使用 Milo Unsigned 的范围校验，禁止直接写 JSON Int/Double 导致 Bad_TypeMismatch。完整 HTTP 到 PostgreSQL 验收需覆盖原生 opcua 和 plc4x:opcua 两个驱动。

## 与 plc4x:opcua 的分工（不要混用）

| | 原生 `opcua`（本模块） | `plc4x:opcua` |
| --- | --- | --- |
| 点位地址 | 标准 NodeId（`ns=2;s=Temperature`） | `;a=属性;类型` 后缀方言 |
| 能力 | 读/写/方法调用/原生事件/订阅，类型保真 | 读/写/轮询 |
| 安全 | None 及签名/加密、客户端证书库、服务端证书校验 | 依 PLC4X 驱动自身配置 |
| 断线发现 | 会话活动事件 + 250ms 订阅存活监视 | `isConnected` 250ms 监视 |
| 首选场景 | 方法调用、事件订阅、无符号/数组类型、生产加密 | 简单点位读取且已按 PLC4X 方言配好 |

前端 `ConnectionOptions` 的安全策略/模式下拉**只对 `driverId=opcua` 生效**：PLC4X 的 opcua
驱动同名参数接受的是另一套取值，不能共用选项。地址方言也按 driver 分别渲染，切换驱动必须
同时改点位地址。边界总表见 `../protocol-reader/AGENTS.md`。
