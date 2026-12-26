import type { Plugin } from "@deepseek-ai/cordis";
import { createVueEffectPlugin } from "@zjarlin/cordis-ext/frontend/vue-app";
import { EDEN_CLIENT, type RequestClient } from "@zjarlin/http/contract";
import { watch } from "vue";
import { HOST_DICT, type HostDictPort } from "../shared/index.js";
import {
  clearDictMap,
  getDictMap,
  getDictOptions,
  setDictMap,
} from "./dict-store.js";
import { installDictPageComponents } from "./page-components.js";

/**
 * 「有会话吗」在 Cordis 上的服务名。
 *
 * 用**服务名**而不是 `HOST_AUTH` 符号：本包只用到「一个布尔 + 一个修订号」，
 * 为此和 `@zjarlin/system-auth` 建立一条包边不值得 —— 更何况那条边现在
 * 由 `system-auth → system-sms-ui → system-dict-ui` 反向占着，两边都写就是一条环。
 * 名字与 `system-auth` 的 `BrowserAuthBean`（`@Single(HOST_AUTH)`，
 * `Symbol.keyFor` 得 `host:auth`）逐字相同；宿主换实现时只要求它仍然投影成这个名字。
 *
 * 形状 `{ value: HostAuthPort }` 来自 `bindValue` 的默认投影
 * （`cordis-ext/backend/bridge.ts` 的 `BindOptions.cordisValue`），与
 * `system-permission` / `scada-ui` 读 `ctx.get('host:auth').value` 是同一个约定。
 */
const HOST_AUTH_SERVICE = "host:auth";

/**
 * 本包只用到会话的两件事，所以按**结构**声明，不 import `@zjarlin/system-auth`。
 *
 * `import type` 也算一条包边（`feature-package-check` 的成环判定把它们一起算），
 * 而 `system-auth` 已经通过 `system-sms-ui` 依赖到本包 —— 为两个字段引一条类型，
 * 换来的是一条环。结构类型在这里更准确：本包确实不需要 `HostAuthPort` 的其余部分。
 */
interface SessionLike {
  readonly hasSession: () => boolean;
  readonly sessionRevision: { readonly value: number };
}

interface HostAuthService {
  readonly value: SessionLike;
}

declare module "@deepseek-ai/cordis/lib/types/context" {
  interface Context {
    "host:dict": { readonly value: HostDictPort };
  }
}

/**
 * 把字典 store 绑成 `HOST_DICT` 端口，并在此处补上**取数那一跳**。
 *
 * 为什么取数在插件里而不在 store 里：store 是纯读模型（`setDictMap` 是唯一写入口），
 * 它不该知道自己是被 axios、fetch 还是内存桩喂的。插件本来就在装配期，天然能拿到
 * 容器里的 `EDEN_CLIENT` —— 这是「端口由谁定义、就由谁绑定」的同一条规则。
 *
 * 演示模式照常走这一次请求：宿主的请求客户端在演示下是本地传输层
 * （系统演示包的 `HOST_DEMO_TRANSPORT`），`/system/dict-data/simple-list`
 * 由它按种子数据作答 —— 于是演示与真实后端只有一次取数路径，没有第二份内置字典。
 */
export default {
  name: "system-dict/options",
  inject: ["di", "vue-app"],
  apply(ctx) {
    // 请求端口**调用时**再取，不在 `apply` 时取：绑定的顺序由宿主决定
    // （请求端口在 `provide` 阶段绑，本插件可能先被求值）。取早一次拿到 `undefined`
    // 就会让字典永久为空，而症状只是「标签全是空的」—— 太难查。
    const loadDictOptions = async (): Promise<void> => {
      const request = ctx.di.get(EDEN_CLIENT, { optional: true }) as
        | RequestClient
        | undefined;
      if (!request) {
        return;
      }
      setDictMap(
        await request.get<unknown[]>({ url: "/system/dict-data/simple-list" }),
      );
    };
    ctx.di.bindInstance(HOST_DICT, {
      getDictMap,
      getDictOptions,
      loadDictOptions,
      resetDict: loadDictOptions,
    });
    /**
     * 拉取时机：**有会话之后**，而不是装配期。
     *
     * 本插件在 `final` 阶段装配，那时登录页已经在渲染 —— 还没有令牌。装配期硬拉一次
     * 只会得到 `{"code":401,"msg":"未登录或令牌已失效"}`，并在登录页弹一条红条
     * （实测与插件注册表那批 401 一起刷满屏）。字典数据本来就要登录权限，
     * 所以「没有会话」不是失败，是**还没到该拉的时候**。
     *
     * 登录不是重新装配：`final` 阶段的插件一共只 `apply` 一次。所以这里订阅会话修订号，
     * 从「无会话」跨到「有会话」时补拉一次 —— 否则用户登录后字典一直是空的
     * （症状：`/system/user` 的类型/性别列全是空白标签，只有手动进一次字典数据页才好）。
     *
     * 演示模式同样走这条：宿主的请求客户端在演示下是本地传输层，
     * `/system/dict-data/simple-list` 由它按种子数据作答，「有没有令牌」无从判断，
     * 因此有 `HOST_AUTH` 就按它回答，没有就按「可以拉」处理（独立预览/沙箱）。
     */
    // `ctx.get(name)` 在未提供时返回 `undefined`（不是抛错），见 Cordis 的
    // `ReflectService.get`：`strict` 为真时只认「提供者 fiber 当前 active」的实现。
    const auth = (): SessionLike | undefined =>
      (ctx.get(HOST_AUTH_SERVICE) as HostAuthService | undefined)?.value;
    const canLoad = (): boolean => {
      const port = auth();
      // 没有认证端口（独立预览、夹具、别的宿主）：拉一次是唯一的选择，
      // 由那一侧的请求实现自行决定要不要真的打网络。
      return port === undefined || port.hasSession();
    };
    const pull = (): void => {
      if (!canLoad()) return;
      // 失败不抛 —— 字典不是启动前提（`DICT_TYPE` 的枚举值仍可用），
      // 抛出去只会让整个应用起不来。
      void loadDictOptions().catch((error: unknown) => {
        console.warn("字典加载失败，保留空字典。", error);
      });
    };
    pull();

    // 会话从「无」跨到「有」时补拉、从「有」落到「无」时清空。
    //
    // 只在**跨过**的那一次动作：令牌续期不递增 `sessionRevision`，换租户会递增 ——
    // 换租户确实该重拉（可见字典随租户不同），但重拉路径是 `pull()`，
    // 与「跨过边界」分开写会让一次换租户触发两次取数。所以这里把两种边界
    // 各判一次，中间态（有→有）什么都不做。
    let hadSession = canLoad();
    ctx.effect(() => {
      const port = auth();
      // 没有认证端口（独立预览/沙箱）就**不订阅**：effect 体必须返回 disposer，
      // `return`/`return undefined` 会让 Cordis 的 `SyncEffect` 类型不成立。
      if (port === undefined) return () => {};
      const stop = watch(
        () => port.sessionRevision.value,
        () => {
          const now = canLoad();
          if (now && !hadSession) pull();
          if (!now && hadSession) clearDictMap();
          hadSession = now;
        },
        { flush: "sync" },
      );
      return stop;
    }, "system-dict/options-session");

    /**
     * `<dict-tag>` 的全局注册。
     *
     * 它以前在 `ui-kit` 的 `installPageComponents` 里，与通用组件一起注册；包拆分时
     * 组件搬到了本包，注册动作也跟着搬到了 `./page-components`，但**没有任何调用点**——
     * 症状极其隐蔽：字典数据全都加载好了（`getDictTypes()` 有 19 个类型），页面里
     * `<dict-tag :type="common_status" :value="1" />` 却渲染成空行，只有 Vue 在 dev 下
     * 打一行 "Failed to resolve component: dict-tag"。所以注册挂在**本包自己的插件**上：
     * 「装不装字典」与「装不装 ui-kit 的通用组件」仍然是两个独立决定。
     *
     * 用 `createVueEffectPlugin` 而不是在这里直接 `app.component(...)`：它是本仓
     * 「把一次 `app.use()` / 全局注册变成可卸载 effect」的唯一写法（`vue-app` 的 inject
     * 与卸载清理都在那一层）。本插件因此在装配期就能挂上，不必等挂载。
     */
    ctx.plugin(
      createVueEffectPlugin(
        `${ctx.fiber.name ?? "system-dict"}/page-components`,
        (runtime) => installDictPageComponents(runtime.app),
      ),
    );
  },
} satisfies Plugin;
