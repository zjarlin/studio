/**
 * 数据库连接设置的 HTTP 默认实现。
 *
 * 传输层从容器取（`HOST_REQUEST_CLIENT`），不 import `@zjarlin/http` 单例：
 * 应用壳与独立预览是两个宿主，各自绑一份请求客户端；页面因此完全不用知道
 * 请求是 axios、fetch 还是内存桩。
 *
 * 与配置中心环境键值的 CRUD（`../api.ts`）分开两个文件：那一份写 `/infra/config`，
 * 这一份读写「下次启动连哪个库」的覆盖文件。两者的写入面、失败模式与生效时机
 * 都不同，合成一个实现只会让页面按 `mode` 分支。
 */
import { inject, Single } from "@zjarlin/cordis-ext/backend";
import {
  HOST_REQUEST_CLIENT,
  type RequestClient,
} from "@zjarlin/http/contract";
import {
  DATABASE_CONNECTION_PATH,
  DatabaseConnectionService,
  type ConnectionInput,
  type ConnectionSettings,
} from "../index.ts";

@Single(DatabaseConnectionService)
export class HttpDatabaseConnectionServiceImpl extends DatabaseConnectionService {
  constructor(
    @inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient,
  ) {
    super();
  }

  load(signal?: AbortSignal) {
    return this.request.get<ConnectionSettings>({
      url: DATABASE_CONNECTION_PATH,
      mode: "api",
      ...(signal === undefined ? {} : { signal }),
    });
  }

  save(input: ConnectionInput, signal?: AbortSignal) {
    return this.request.put<ConnectionSettings>({
      url: DATABASE_CONNECTION_PATH,
      mode: "api",
      ...(signal === undefined ? {} : { signal }),
      data: input,
    });
  }

  reset(signal?: AbortSignal) {
    return this.request.delete<ConnectionSettings>({
      url: DATABASE_CONNECTION_PATH,
      mode: "api",
      ...(signal === undefined ? {} : { signal }),
    });
  }
}
