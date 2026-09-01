# 文本加密

Maven 坐标：`site.addzero:crypto`。

提供基于标准 JWE 的文本加解密薄层，调用方只需提供宿主安全密钥并调用
`encrypt` 或 `decrypt`，无需接触算法参数、盐值、迭代次数和序列化细节。
