import {
  createApp,
  defineComponent,
  h,
  markRaw,
  onUnmounted,
  ref,
  type App,
  type Component,
  type ObjectPlugin,
} from "vue";
import ElementPlus from "element-plus";
import zhCn from "element-plus/es/locale/lang/zh-cn";
import "element-plus/dist/index.css";
import "element-plus/theme-chalk/dark/css-vars.css";
import { createI18n } from "vue-i18n";
import { createMemoryHistory, createRouter } from "vue-router";
import {
  createHostContainer,
  type DiContainerHandle,
} from "@zjarlin/cordis-ext/container";
import {
  createVueDiPlugin,
  useResolverScope,
} from "@zjarlin/cordis-ext/frontend/vue";
import { HOST_DICT, type DictDataType } from "@zjarlin/system-dict-ui/shared";
import { installDictPageComponents } from "@zjarlin/system-dict-ui/page-components";
import { HOST_PERMISSION } from "@zjarlin/system-permission/shared";
import { HOST_I18N } from "@zjarlin/i18n/shared";
import { HOST_VIEWPORT } from "@zjarlin/ui-ports/shared/viewport";
import { UploadFileApi } from "@zjarlin/ui-ports/shared/upload";
import { copyMessages } from "@zjarlin/i18n/messages";
import { installPageComponents } from "@zjarlin/ui-compose/page-components";
import {
  ContractFormService,
  type ContractFormOption,
} from "@zjarlin/runtime-crud-ui/shared";
import {
  IOT_DEVICE_SERVICE_TOKEN,
  type IotDeviceService,
} from "../shared/index.ts";
import {
  buildCategoryTree,
  createBrowserStore,
  createMemoryStore,
  emptySnapshot,
  type CategoryRecord,
  type IotDeviceSnapshot,
  type IotDeviceStore,
} from "./store.ts";
import { LocalIotDeviceService } from "./service.ts";
import DeviceWorkspace from "../frontend/views/iot/assets/DeviceWorkspace.vue";

export type {
  CategoryRecord,
  IotDeviceSnapshot,
  IotDeviceStore,
} from "./store.ts";
export {
  buildCategoryTree,
  createBrowserStore,
  createMemoryStore,
  emptySnapshot,
} from "./store.ts";
export { LocalIotDeviceService } from "./service.ts";

/** 字典项：只需渲染下拉与标签，`colorType` 缺省当无色。 */
export interface StandaloneDictItem {
  readonly label: string;
  readonly value: string | number;
  readonly colorType?: string;
}

/**
 * 独立形态的装配参数：**全部可选**。
 *
 * 「引入就能用」的意思是 `app.use(createIotDeviceWorkspace())` 一行就够 —— 那时数据存在
 * `localStorage`、文案用中文、权限全放行。只有当消费方自己已经有存储或字典时，
 * 才需要填下面这些：这不是「必须先配置」，而是「有就给，没有也能跑」。
 */
export interface IotDeviceWorkspaceOptions {
  /**
   * 数据落点。给一个 `{ load, save }` 就能接自己的数据库（IndexedDB / SQLite WASM /
   * 一个后端接口都行）；不给则用 `localStorage`，再不可用就退化为内存。
   */
  readonly store?: IotDeviceStore;
  /** 直接给一份初始快照（演示数据、服务端预取的结果）；给了就优先于 `storageKey`。 */
  readonly initial?: IotDeviceSnapshot;
  /** 存储键，只在用默认 `localStorage` 适配器时生效。 */
  readonly storageKey?: string;
  /** 替换整个数据实现（例如接自己的后端）。给了就不再使用 `store` / `initial`。 */
  readonly service?: IotDeviceService;
  /** 文案键的兜底翻译：默认取共享壳的中文词表，查不到时原样返回键名。 */
  readonly translate?: (key: string) => string;
  /**
   * 字典：设备状态下拉这类选项的来源。
   *
   * 不传就内置 `common_status` 的启用 / 停用两项 —— 「不配置也能跑」靠的就是这条兜底；
   * 消费方要把字典接到自己的后端时，只需实现这一个函数。
   */
  readonly dict?: (dictType: string) => readonly StandaloneDictItem[];
  /** 视口是否移动端：默认桌面端版式。 */
  readonly mobile?: boolean;
}

/** 设备状态字典：与后端 `common_status` 同一套取值，独立形态下不依赖字典服务。 */
const DEFAULT_STATUS_DICT: readonly StandaloneDictItem[] = [
  { label: "启用", value: 1, colorType: "success" },
  { label: "停用", value: 0, colorType: "info" },
];

/**
 * 未登记字典类型共用的空数组。
 *
 * 共享壳的派生选项按「options 身份」缓存：每次新建 `[]` 会让缓存永远命中不了，
 * 依赖它的 computed 在每个 tick 都失效。
 */
const EMPTY_DICT: DictDataType[] = [];

/**
 * 独立形态的分类表单元数据。
 *
 * 分类表单在宿主里读 `/system/contract/form-option`，独立形态没有后端，但字段表
 * 只有三列（名称 / 命名空间 / 排序），照契约里的可见属性与标签给一份即可。
 * 消费方接了自己的契约端点时，可以覆写 `ContractFormService` 绑定。
 */
const CATEGORY_FORM_OPTIONS: Readonly<Record<string, ContractFormOption>> = {
  iotProductCategory: {
    modelCode: "iotProductCategory",
    displayName: "产品分类",
    option: {
      column: [
        {
          prop: "name",
          label: "分类名称",
          type: "input",
          order: 30,
          rules: [
            { required: true, message: "请输入分类名称", trigger: "blur" },
          ],
        },
        { prop: "namespace", label: "命名空间", type: "input", order: 20 },
        { prop: "sort", label: "排序值", type: "number", order: 10 },
      ],
    },
  },
  iotDeviceCategory: {
    modelCode: "iotDeviceCategory",
    displayName: "设备分类",
    option: {
      column: [
        {
          prop: "name",
          label: "分类名称",
          type: "input",
          order: 20,
          rules: [
            { required: true, message: "请输入分类名称", trigger: "blur" },
          ],
        },
        { prop: "namespace", label: "命名空间", type: "input", order: 10 },
      ],
    },
  },
};

/** 没有契约服务时的分类表单实现：只认识两张分类契约，其余模型码明确报错。 */
class StandaloneContractFormService extends ContractFormService {
  async formOption(modelCode: string): Promise<ContractFormOption> {
    const option = CATEGORY_FORM_OPTIONS[modelCode];
    if (option === undefined) {
      throw new Error(`独立模式未登记契约表单元数据：${modelCode}`);
    }
    return option;
  }
}

/**
 * 独立形态的版式变量。
 *
 * `DeviceWorkspace` 的根容器按 `--top-tool-height` 之类算高度：在宿主里这些变量由壳的
 * `tokens.css` 提供，独立挂载时没有壳，缺了它们 `calc()` 会把高度算成 0 ——
 * 表现是「组件挂上了但什么都看不见」，属于最难查的一类。这里给一组等价默认值，
 * 消费方在自己的样式表里覆盖即可（不要让本包去猜宿主的顶栏多高）。
 */
export const STANDALONE_STYLES = `
.zjarlin-iot-device-workspace {
  --top-tool-height: 0px;
  --tags-view-height: 0px;
  --app-content-padding: 16px;
  /* 没有壳可依附时按视口算高：这是「丢进任意容器就能用」的最小假设。 */
  height: calc(100vh - 32px);
  box-sizing: border-box;
}
`;

let styleInjected = false;

/** 注入版式变量；同一页面挂两处时只注入一次。 */
function injectStyles(): void {
  if (styleInjected || typeof document === "undefined") return;
  styleInjected = true;
  const style = document.createElement("style");
  style.dataset.zjarlin = "iot-device-workspace";
  style.textContent = STANDALONE_STYLES;
  document.head.append(style);
}

/**
 * 默认存储：`localStorage` + 首次种子。
 *
 * `initial` 的语义是「第一次打开看到的数据」，**不是**「永远是这份数据」：
 * 用内存存储会让用户改完刷新一次就回到演示数据，那种「保存成功、刷新丢了」
 * 是独立形态最容易被当成「包坏了」的失败。存储不可用时才退化为内存。
 */
function resolveDefaultStore(
  options: IotDeviceWorkspaceOptions,
): IotDeviceStore {
  return createBrowserStore(options.storageKey, options.initial);
}

/**
 * 把宿主端口绑进本包自己的容器。
 *
 * 这些端口在共享壳里由宿主插件绑定；独立形态没有宿主，所以就地给最小实现 ——
 * 消费方**不需要**先装 `@zjarlin/cordis-ext`、`system-dict`、`system-permission`。
 * 每个端口都留了覆写口子，默认值则必须真的能跑起来：「先跑起来看效果」
 * 不该以先读完五个包的文档为前提。
 */
function bindPorts(
  di: DiContainerHandle,
  options: IotDeviceWorkspaceOptions,
): void {
  const translate =
    options.translate ?? ((key: string) => copyMessages()[key] ?? key);
  di.bindInstance(HOST_DICT, {
    getDictOptions: (dictType: string) => {
      const items =
        options.dict?.(dictType) ??
        (dictType === "common_status" ? DEFAULT_STATUS_DICT : []);
      if (items.length === 0) return EMPTY_DICT;
      return items.map<DictDataType>((item) => ({
        dictType,
        label: item.label,
        value: item.value,
        colorType: item.colorType ?? "",
        cssClass: "",
      }));
    },
    getDictMap: () => ({}),
    loadDictOptions: async () => {},
    resetDict: async () => {},
  });
  // 独立形态没有宿主词表：`registerMessages` 是空实现。装了装配包之类会合并词条的功能包时
  // 它们照常调用、不报错，只是文案回落到组件自带的中文兜底。
  di.bindInstance(HOST_I18N, {
    translate,
    locale: () => "zh-CN",
    registerMessages: () => {},
  });
  // 独立形态没有登录态，也没有「谁能看这一页」的判定：权限一律放行。
  // 要按角色收敛，消费方在外层套自己的守卫，而不是在这里伪造一套权限。
  di.bindInstance(HOST_PERMISSION, {
    checkPermi: () => true,
    checkRole: () => true,
  });
  di.bindInstance(HOST_VIEWPORT, { mobile: ref(options.mobile ?? false) });
  // 分类维护表单读契约字段表；独立形态给一份本地投影，避免打开面板就抛「未装配服务」。
  di.bindInstance(ContractFormService, new StandaloneContractFormService());
  // 上传控件要一个文件接口：独立形态没有后端，给一个会明确失败的实现。
  // 点上传时用户看到「独立模式暂不支持上传」，而不是按钮毫无反应。
  const unsupported = async (): Promise<never> => {
    throw new Error(
      "独立模式未配置文件上传：请填图片地址，或在容器中绑定 UploadFileApi",
    );
  };
  const uploadPort = {
    getFilePresignedUrl: unsupported,
    updateFile: unsupported,
  };
  di.bindInstance(UploadFileApi, uploadPort);
}

/**
 * 一份「产品与设备」的运行时：容器 + 服务 + 版式变量。
 *
 * `app.use()` 形态与 `<ZjarlinIotDeviceWorkspace />` 组件形态共用它，
 * 差别只在「谁负责安装 Element Plus / i18n / 路由」。
 */
interface WorkspaceRuntime {
  readonly di: DiContainerHandle;
  readonly service: IotDeviceService;
}

function createRuntime(options: IotDeviceWorkspaceOptions): WorkspaceRuntime {
  const di = createHostContainer();
  const service: IotDeviceService =
    options.service ??
    new LocalIotDeviceService(options.store ?? resolveDefaultStore(options));
  di.bindInstance(IOT_DEVICE_SERVICE_TOKEN, service);
  bindPorts(di, options);
  return { di, service };
}

/**
 * 独立形态补上页面直接依赖的运行时能力。
 *
 * 页面里有 `import { useI18n } from 'vue-i18n'`、`useMessage()` 的自动导入，
 * 也有 `useRouter()`（详情页的关闭动作）。这些在宿主里由 `main.ts` 装一次，
 * 独立挂载时没人替我们装 —— 缺一个就是渲染期 `xxx is not a function`。
 *
 * 规则是「消费方没装才装」：已经有 vue-i18n 时不去改它的 locale 与词条，
 * 已经有路由时不再挂第二个 history。
 */
function installSupport(app: App): void {
  if (!app.config.globalProperties.$i18n) {
    app.use(
      createI18n({
        legacy: false,
        globalInjection: true,
        locale: "zh-CN",
        fallbackLocale: "zh-CN",
        // 必须传副本：`flatJson` 会原地把 'app.home' 摊成嵌套对象。
        messages: { "zh-CN": copyMessages() },
        flatJson: true,
        missingWarn: false,
        fallbackWarn: false,
      }),
    );
  }
  if (!app.config.globalProperties.$router) {
    app.use(
      createRouter({
        // 内存历史：独立形态没有地址栏语义，也不该改写消费方的 URL。
        history: createMemoryHistory(),
        routes: [
          { path: "/:pathMatch(.*)*", component: { render: () => null } },
        ],
      }),
    );
  }
}

/**
 * `app.use(...)` 的入参形状：Vue 的 `ObjectPlugin`。
 *
 * 不能 `extends Plugin`：那是「函数插件 | `{ install }` 对象插件」的联合类型，
 * 接口去继承联合类型直接是不可表达的（TS2312）。消费方写 `app.use(createIotDeviceWorkspace())`
 * 需要的正是 `{ install }` 这一支，所以这里就是它。
 */
export interface IotDeviceWorkspacePlugin extends ObjectPlugin {
  readonly service: IotDeviceService;
  /** 自己建应用并挂载（不依赖任何外部应用）。 */
  mount(target: string | Element): App;
  /** 释放容器里的端口绑定；`unmount()` 之后调用，或由消费方在应用销毁时调用。 */
  dispose(): void;
}

/**
 * 绑定了某一份运行时（容器 + 服务）的组件。
 *
 * 组件形态与 `app.use()` 形态共用它：差别只在「谁负责安装 Element Plus / i18n / 路由」。
 * 容器通过 `useResolverScope` 只挂到**本组件子树**，
 * 所以消费方应用自己的 `@zjarlin/ui-ports/host` 读到的仍是它自己的绑定。
 */
function createBoundComponent(runtime: WorkspaceRuntime): Component {
  return markRaw(
    defineComponent({
      name: "ZjarlinIotDeviceWorkspace",
      props: {
        store: { type: Object, default: undefined },
        initial: { type: Object, default: undefined },
        storageKey: { type: String, default: undefined },
      },
      setup(props) {
        injectStyles();
        // 组件形态允许从 props 覆盖数据落点：给了 `store` / `initial` 就为这个实例单独建容器。
        const own =
          props.store || props.initial || props.storageKey
            ? createRuntime({
                store: props.store as IotDeviceStore | undefined,
                initial: props.initial as IotDeviceSnapshot | undefined,
                storageKey: props.storageKey as string | undefined,
              })
            : runtime;
        useResolverScope(own.di.container);
        if (own !== runtime) onUnmounted(() => own.di.dispose());
        return () => h(DeviceWorkspace);
      },
    }),
  );
}

/**
 * 创建一个可挂到任意 Vue 应用里的「产品与设备」。
 *
 * ```ts
 * // 最小用法：一行，数据存 localStorage
 * app.use(createIotDeviceWorkspace())
 *
 * // 接自己的数据库
 * app.use(
 *   createIotDeviceWorkspace({
 *     store: {
 *       load: () => db.get('iot-snapshot'),
 *       save: (snapshot) => db.put('iot-snapshot', snapshot)
 *     }
 *   })
 * )
 * ```
 *
 * 它自带一个**只服务于本功能的** DI 容器（`createHostContainer()`）：不去碰消费方应用里
 * 那套端口绑定，也不要求消费方先装 `@zjarlin/cordis-ext` 的桥。
 */
export function createIotDeviceWorkspace(
  options: IotDeviceWorkspaceOptions = {},
): IotDeviceWorkspacePlugin {
  const runtime = createRuntime(options);
  const BoundWorkspace = createBoundComponent(runtime);
  const plugin: IotDeviceWorkspacePlugin = {
    service: runtime.service,
    /** 自己建应用并挂载：连 `createApp` 都不用写。 */
    mount(target: string | Element): App {
      const app = createApp({
        name: "ZjarlinIotDeviceStandaloneRoot",
        render: () => h(BoundWorkspace),
      });
      app.use(plugin);
      app.mount(target);
      return app;
    },
    dispose: () => runtime.di.dispose(),
    install(app: App) {
      injectStyles();
      // 全局组件：页面模板直接写 `<DictTag>` / `<Pagination>` / `<ContentWrap>`，
      // 不 import 也不注册就渲染成未解析标签（页面一片空白，控制台只有一行 warn）。
      installPageComponents(app);
      // `DictTag` 在字典包自己的注册入口里（状态标签读 HOST_DICT，不属 ui-kit 通用件）。
      installDictPageComponents(app);
      installSupport(app);
      // Element Plus 的 `install` 自带幂等（`INSTALLED_KEY`）：重复安装不会顶掉消费方的 locale。
      app.use(ElementPlus, { locale: zhCn });
      app.use(createVueDiPlugin(runtime.di.container));
      app.component("ZjarlinIotDeviceWorkspace", BoundWorkspace);
      // 存储是异步的：页面首次渲染不等它，由服务内部 `ensureLoaded()` 保证首次读之前加载完成。
    },
  };
  return plugin;
}

/**
 * 可单独使用的组件形态：`<ZjarlinIotDeviceWorkspace />` 或 `h(IotDeviceWorkspace)`。
 *
 * ```vue
 * <script setup>
 * import { IotDeviceWorkspace } from '@zjarlin/iot-device-ui/standalone'
 * </script>
 * <template><IotDeviceWorkspace /></template>
 * ```
 *
 * 它是一个**自足的实例**：自己建容器、自己释放，挂两次就是两份互不干扰的数据。
 * 但它不安装 Element Plus / vue-i18n / 路由 —— 那三样是应用级决定（locale、history），
 * 一个页面组件不能替消费方拍；要「一行搞定」的宿主用 `app.use(createIotDeviceWorkspace())`。
 */
export const IotDeviceWorkspaceComponent: Component = markRaw(
  defineComponent({
    name: "ZjarlinIotDeviceWorkspace",
    props: {
      store: { type: Object, default: undefined },
      initial: { type: Object, default: undefined },
      storageKey: { type: String, default: undefined },
    },
    setup(props) {
      injectStyles();
      const runtime = createRuntime({
        store: props.store as IotDeviceStore | undefined,
        initial: props.initial as IotDeviceSnapshot | undefined,
        storageKey: props.storageKey as string | undefined,
      });
      useResolverScope(runtime.di.container);
      onUnmounted(() => runtime.di.dispose());
      return () => h(DeviceWorkspace);
    },
  }),
);

export { DeviceWorkspace as IotDeviceWorkspace };
