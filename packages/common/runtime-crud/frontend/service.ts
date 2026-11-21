/**
 * 运行期数据页取服务的地方——**页面里唯一一处**。
 *
 * 为什么单独一个文件：源码图元沙箱（`ui/scripts/runtime-crud-symbol`）把本包
 * 的 `.vue`/`.mjs` 编进 iframe，那里没有 Cordis Fiber、也不该把 Inversify
 * 打进图元包。沙箱在打包时只替换这一个文件的导入（换成静态绑定），
 * 页面与控制器一行不用改——这比在每个文件里塞 `if (sandbox)` 干净得多。
 */
import { requireService } from '@zjarlin/cordis-ext/frontend/vue'
import { RuntimeCrudService } from '../shared/index.ts'

export function useRuntimeCrudService(): RuntimeCrudService {
  return requireService(RuntimeCrudService)
}
