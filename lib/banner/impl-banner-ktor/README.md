# Banner Starter

Maven 坐标：`site.addzero:starter-banner`

该模块在 Ktor 应用启动时安装 ASCII Banner。横幅开关、主标题和副标题通过
`BannerConfigSpi` 暴露；默认实现读取宿主 `ApplicationConfig`，宿主也可以替换 SPI。

支持的配置项：

```yaml
app:
  name: Application
  banner:
    enabled: true
    text: Application
    subtitle: ""
```
