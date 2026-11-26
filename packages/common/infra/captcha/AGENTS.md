# 验证码插件

- `shared/index.ts` 是页面唯一依赖的业务入口；用 `useService(CaptchaService, { optional: true })` 获取可选能力，渲染其 `dialog`，监听无参数的 `verified` 和 `cancel`。
- `./di` 指向 `frontend/di.ts`：它由宿主编译进浏览器，通过 `@Single(CompiletimePlugin)` 与 `getAll` 装配；服务绑定随根上下文释放。没有服务端进程或全局挑战缓存。
- 本包没有 `backend/di.ts`：`backend/` 只放纯算法（`challenge.ts`，无副作用、单测直接调用），API 默认实现与提供者一律住 `frontend/di.ts`。
- `frontend/SliderDialog.vue` 用注入的服务出题；每次换题、失败或重开都会创建独立挑战。不要把浏览器结果当作可信身份凭证。
- 在 182 的本目录执行 `node --experimental-strip-types --test backend/challenge.test.mjs`；用实际宿主验证取消、换题及禁止验证码网络请求时弹窗仍可用。
