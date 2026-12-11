/**
 * 隧道门户的后端出口。页面只依赖 `shared`，不从这里 import。
 */

// 副作用 import：模块求值期注册 `TUNNEL_AGENT_*`。
import './environment.ts'

export { TunnelController } from './controller/tunnel-controller.ts'
export { TunnelService, TUNNEL_READ_PERMISSION } from './service/tunnel-service.ts'
export { TunnelEngineClient, type EngineResult } from './service/engine-client.ts'
export { engineConfigFromEnv, type EngineConfig } from './service/engine-config.ts'
export { tunnelPlugin, type TunnelRouteService } from './route.ts'
export { createTunnelApiApp, assertTunnelRoutes, type TunnelApiApp } from './app.ts'
