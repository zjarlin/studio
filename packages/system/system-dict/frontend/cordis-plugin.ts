import type { Plugin } from '@deepseek-ai/cordis'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import { HOST_DICT, type HostDictPort } from '../shared/index.ts'
import { getDictMap, getDictOptions, setDictMap } from './dict-store.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    'host:dict': { readonly value: HostDictPort }
  }
}

/**
 * 把字典 store 绑成 `HOST_DICT` 端口，并在此处补上**取数那一跳**。
 *
 * 为什么取数在插件里而不在 store 里：store 是纯读模型（`setDictMap` 是唯一写入口），
 * 它不该知道自己是被 axios、fetch 还是内存桩喂的。插件本来就在装配期，天然能拿到
 * 容器里的 `HOST_REQUEST_CLIENT` —— 这是「端口由谁定义、就由谁绑定」的同一条规则。
 *
 * 演示模式照常走这一次请求：宿主的请求客户端在演示下是本地传输层
 * （`@ui-kit/config/axios` 的 demo transport），`/system/dict-data/simple-list`
 * 由它按种子数据作答 —— 于是演示与真实后端只有一次取数路径，没有第二份内置字典。
 */
export default {
  name: 'system-dict/options',
  inject: ['di'],
  apply(ctx) {
    // 请求端口**调用时**再取，不在 `apply` 时取：绑定的顺序由宿主决定
    // （请求端口在 `provide` 阶段绑，本插件可能先被求值）。取早一次拿到 `undefined`
    // 就会让字典永久为空，而症状只是「标签全是空的」—— 太难查。
    const loadDictOptions = async (): Promise<void> => {
      const request = ctx.di.useService(HOST_REQUEST_CLIENT, { optional: true }) as
        | RequestClient
        | undefined
      if (!request) {
        return
      }
      setDictMap(await request.get<unknown[]>({ url: '/system/dict-data/simple-list' }))
    }
    ctx.di.bindInstance(HOST_DICT, {
      getDictMap,
      getDictOptions,
      loadDictOptions,
      resetDict: loadDictOptions
    })
    // 装配期就拉一次：页面渲染时标签要能直接查到值，而不是等某个壳「顺手预热」。
    // 失败不抛 —— 字典不是启动前提（`DICT_TYPE` 的枚举值仍可用），
    // 抛出去只会让整个应用起不来。
    void loadDictOptions().catch((error: unknown) => {
      console.error('字典加载失败，保留空字典。', error)
    })
  }
} satisfies Plugin
