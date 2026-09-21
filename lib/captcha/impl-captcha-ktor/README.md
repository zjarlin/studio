# Captcha Starter

Maven 坐标：`site.addzero:starter-captcha`

该模块提供 Anji 行为验证码的 Koin 自动装配、Ktor 路由和统一缓存适配。
宿主通过 `CaptchaConfigSpi` 替换配置来源，通过 `KeyValueCacheStore` 替换具体缓存实现。
启用时会作为 `AuthenticationRequestVerifier` 接入 `site.addzero:starter-security`。
默认使用 Anji 依赖中的图片资源，不要在通用库中放入宿主品牌水印。

主要配置项：

```yaml
app:
  captcha:
    enabled: true
    type: blockPuzzle
    waterMark: Application
    aesEnabled: true
    interferenceOptions: 0
    frequencyLimitEnabled: false
    getLockLimit: 5
    getLockSeconds: 10
    getMinuteLimit: 30
    checkMinuteLimit: 60
    verifyMinuteLimit: 60
```

`app.captcha.waterMark` 是后端绘制到验证码图片中的文案，支持中文；未配置时使用中性默认值
`Application`，显式配置 `waterMark: ""` 可关闭水印。生成的应用默认使用应用标题（缺省为应用标识），
可通过 `--captcha-watermark` 指定初始文案，并由 `CAPTCHA_WATERMARK` 环境变量覆盖；
将该环境变量设为空字符串同样关闭水印。修改后重启后端并重新获取验证码即可生效。

在宿主 `app.web.apiPrefix` 下始终提供匿名配置查询：

- `GET /system/captcha/config`：标准响应 `{ "code": 0, "data": { "enabled": true, "type": "blockPuzzle" } }`

登录页应读取服务端开关和类型；验证码关闭时仍能查询配置，且不会初始化 Anji 图片和缓存。
生成的应用默认使用 `CAPTCHA_ENABLED=true`、`CAPTCHA_TYPE=blockPuzzle`，可由宿主环境变量调整。

启用后额外安装匿名验证码操作：

- `POST /system/captcha/get`
- `POST /system/captcha/check`

这两个操作保留 Anji 原始响应 `{ "repCode": "0000", "repMsg": null, "repData": ... }`，
不包裹平台的 `code/data`。获取请求传入 `captchaType`；响应包含图片 Base64、`token`、
`secretKey`，点选类型另含 `wordList`。校验请求传入 `captchaType`、`token`、`pointJson`。

`secretKey` 非空时，`pointJson` 使用 UTF-8 密钥的 AES/ECB/PKCS7 加密并编码为 Base64；
无密钥时传原始 JSON。滑块坐标按底图 310 像素宽度缩放，格式为 `{ "x": 位置, "y": 5 }`；
点选坐标按 310×155 缩放并保持点击顺序。校验成功后，使用完全相同的坐标 JSON 构造
`token + "---" + pointJson明文`，按同一规则加密为 `captchaVerification`，提交现有登录接口。

Anji 1.4.0 的挑战有效期为 120 秒，首次 `/check` 即消费挑战，包括失败的校验；
成功后登录凭证有效期为 180 秒，登录二次校验后立即失效。登录先验证验证码，再验证密码，
因此密码错误后的下一次登录也必须重新完成验证码。响应没有有效期字段，失败或过期时重新获取挑战。
启用时直接登录或伪造凭证返回业务错误码 `1002000004`；前端显示配置不能关闭服务端验证。
