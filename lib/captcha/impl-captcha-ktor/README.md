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

启用后在宿主 `app.web.apiPrefix` 下安装：

- `POST /system/captcha/get`
- `POST /system/captcha/check`
