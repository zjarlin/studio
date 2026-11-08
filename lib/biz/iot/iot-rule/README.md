# iot-rule

负责 IoT rule 功能。源码包名保持兼容，实体、DTO 和接口由 `../iot-contracts` 统一生成。

使用和维护见 [AGENTS.md](AGENTS.md)。本模块尚未独立发布，使用仓库路径 `lib/biz/iot/iot-rule`。


规则能力与待实现的方程/绑定模型见
[src/main/kotlin/site/addzero/biz/iot/rule/RULE_ENGINE_TECHNICAL_DESIGN.md](src/main/kotlin/site/addzero/biz/iot/rule/RULE_ENGINE_TECHNICAL_DESIGN.md)。
默认目录只包含设备基础事实，不注册行业 Provider；新增目录来源不代表已有取数支持。
