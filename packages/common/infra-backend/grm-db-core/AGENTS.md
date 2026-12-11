# grm-db-core Agent 使用指南

`@zjarlin/grm-db-core` 只放**实体公共形状**：`EntityId`、`EntityInput`、`PageResult`。
纯类型包（`shared/index.ts` 零 import、零运行期代码），页面、功能包 `shared/` 与后端半边都从这里取。

## 边界

- **不要**在 `shared/index.ts` 里 import 任何东西：它会被浏览器图引用，引入 `pg` / Cordis / Vue
  就把驱动与宿主带进产物。
- **不要**在这里定义业务记录形状（`EntityRecord` / `XxxVO`）：它们属于各自功能包；本包只回答
  「主键是什么类型」「一页长什么样」「动态查询条件怎么透传」。
- **不要**把数据库端口的分页结果（`rows` + 十进制字符串 `total`，见 `@zjarlin/tgm-ext` 的
  `backend/page.ts`）搬进来：那是库层端口，本包的 `PageResult` 是给页面的已归一响应。
- 独立 npm 形态的包（例如 `@zjarlin/iot-data-ui` 的 `./standalone`）**不得** import 本包：
  它的 tarball 只允许 `vue` 一个外链，类型声明里出现 `@zjarlin/*` 会让独立消费方解析不到。
  那类包保留结构相同的本地镜像声明。
