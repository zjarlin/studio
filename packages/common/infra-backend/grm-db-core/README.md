# @zjarlin/grm-db-core

实体公共契约的唯一一份声明：

| 导出            | 含义                                                                             |
| --------------- | -------------------------------------------------------------------------------- |
| `EntityId`      | 业务主键：后端雪花 ID 以字符串下发，历史接口有数字形态（`string \| number`）。   |
| `EntityInput`   | 动态查询条件：页面与 SPI 都只把它当「键值对」透传（`Record<string, unknown>`）。 |
| `PageResult<T>` | 已归一的分页响应：`list` 必然是数组，`total` 已转成数字。                        |

纯类型、零运行时依赖、零 import：浏览器页面、功能包 `shared/` 的 SPI 与后端半边都能直接
`import type`，不会把 Cordis / HTTP / Vue / 数据库驱动带进任何一侧。

## 为什么单独成包

这三份类型曾经各写各的：`@zjarlin/ui-foundation/types` 一份 `EntityId` / `PageResult`，
`iot-data` 与 `iot-device` 又各自声明一遍 `EntityInput` / `PageResult`。同名不同源带来两个
真实问题：

- **口径漂移**：`EntityInput` 一处写 `Record<string, any>`、另一处写 `Record<string, unknown>`；
  改一处忘另一处时类型检查全绿，直到某个页面把拼错的字段名放过去。
- **不该有的依赖**：`ui-foundation` 是前端组件底座，后端半边与独立消费入口都不该为了
  一个 `type` 去依赖它。

`grm-db-core` 只回答「主键是什么类型」「一页长什么样」「动态查询条件怎么透传」；
业务记录形状（`EntityRecord` / `XxxVO`）仍留在各自功能包。

## 边界

- 数据库端口的分页结果（`rows` + 十进制字符串 `total`）不在这里，它是
  `@zjarlin/tgm-ext` 的 `backend/page.ts`；本包的 `PageResult` 是给页面的已归一响应。
- 独立 npm 形态的包（例如 `@zjarlin/iot-data-ui` 的 `./standalone`）不得 import 本包：
  它的 tarball 只允许 `vue` 一个外链，声明文件里出现 `@zjarlin/*` 会让独立消费方解析不到。
  那类包保留结构相同的本地镜像声明。
