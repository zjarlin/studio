/**
 * **一条请求上挂着的、平台自己的事实**（符号位）。
 *
 * ## 为什么单独一个文件
 *
 * 这些符号有**两个**消费者：`route-app.ts`（写入方）与 `route-log.ts`（读取方）。
 * 放在 `route-app.ts` 里会让 `route-log.ts` 反向 import 它，而 `route-app.ts` 又要
 * import `route-log.ts` 去装钩子 —— 一个模块环。环在 ESM 下通常「碰巧能跑」，
 * 但只要有一处改成在模块求值期读这些符号，就变成 TDZ 崩溃，而那种崩溃只在
 * 「某个包先被 import」时才出现。
 *
 * 所以「请求上挂什么」这一层知识单独住在这里，两个文件都只向下依赖它。
 *
 * `route-app.ts` 仍然 `export` 这些符号与读取函数 —— 功能包一直是从
 * `@zjarlin/platform-http/backend` 取它们的，那个出口不能变。
 */

/**
 * 适配器把 `HEAD` 重派成 `GET` 之后，**原始方法**记在这个符号上。
 *
 * ## 为什么必须有这一位
 *
 * Ktor 的 `AutoHeadResponse` 把 `HEAD` 重派给那条 `GET` 的处理器，最后再把正文
 * 丢掉。适配器照做了（`system-api/backend/legacy-app.ts` 的 `handleRequest`：
 * `new Request(request, { method: 'GET' })` 再分发），于是处理器看到的
 * `request.method` 恒为 `GET` —— HEAD 与 GET 在语义上**不同**的地方就再也判不出来。
 *
 * 而它确实不同：`/infra/file/content/{id}` 带 `Range: bytes=0-4` 时，JVM 上
 * **GET 是 206、HEAD 是 200**（段头照带，`/root/wt-probe/f18.py` 实测）。
 * 没有这一位，HEAD 会拿到 206 —— 而 206 的语义是「正文是这一段」，
 * 探测续传的客户端会据此认为响应体不完整。
 *
 * 不用请求头传：那是**可被客户端伪造**的通道（`x-original-method: HEAD` 会让
 * 一条 GET 变成「无正文的 200」），而且「请求头里有、转发出去却没了」这类事故
 * 排查起来要跨两层。符号只在本进程的路由层之间传递，出不了这个进程。
 */
export const ROUTE_ORIGINAL_METHOD: unique symbol = Symbol.for(
  "zjarlin.platform-http.original-method",
)

/**
 * 客户端的**套接字对端地址**（Kotlin `call.request.origin.remoteHost` 的同义词）。
 *
 * ## 为什么它必须是一条独立通道，不能从请求头拼
 *
 * JVM 侧的取法只有一处，三次实测（`/root/wt-probe/sms/p4.py`）：
 *
 * | 客户端发的头 | JVM 落库的 `used_ip` |
 * | --- | --- |
 * | 什么都不带 | `172.16.1.1` |
 * | `X-Forwarded-For: 9.9.9.9` | `172.16.1.1` |
 * | `X-Real-IP: 8.8.8.8` | `172.16.1.1` |
 * | 两个都给 | `172.16.1.1` |
 *
 * `172.16.1.1` 是 docker 网桥（socket 对端），四个头一个都没被采信 ——
 * `impl-web-ktor` 没装 `XForwardedHeaders`（全仓 grep 为零命中）。
 * 所以这里**也不能**退回到「`X-Forwarded-For` → `X-Real-IP` → 对端」那条链：
 * 那条链是 `SystemLogStarter.userIp()` 的取法（日志模块自己的口径），
 * 与认证模块的 `origin.remoteHost` 是**两套**判据。混用时，一个能伪造的头会让
 * 「验证码风控」看到攻击者填的 IP。
 *
 * ## 为什么要带上「这是 JVM 的缺陷」这句话
 *
 * 反代（Caddy）后面，socket 对端恒为代理地址，JVM 与这里都会记成同一个值。
 * 那是 Kotlin 的既有行为，本轮照抄而不是顺手修 —— 「修」在这里等于给风控换一套
 * 数据来源，而风控阈值是按旧口径定的。台账按「有意保留」记账。
 *
 * ## 通道
 *
 * 值由**监听器**（`Bun.serve` 的 `fetch(request, server)` 里 `server.requestIP(request)`）
 * 取得，经 `app.http.handleRequest(request, clientIp)` → 适配器 →
 * `HttpPluginRequest.clientIp` 一路传到本符号，处理器用 {@link clientIpOf} 取。
 * 不走请求头：那是客户端能伪造的通道，而这一位的全部用途是「这条请求从哪来」。
 */
export const ROUTE_CLIENT_IP: unique symbol = Symbol.for("zjarlin.platform-http.client-ip")

/** 原始方法：没被改写时等于 `request.method`。 */
export function originalMethodOf(request: Request): string {
  const original = (request as unknown as Record<symbol, unknown>)[ROUTE_ORIGINAL_METHOD]
  return typeof original === "string" ? original : request.method
}

/**
 * 这条请求的客户端**套接字对端地址**。
 *
 * 两个可能的来源，按可信度排：
 *
 * 1. {@link ROUTE_CLIENT_IP} 符号（监听器给的真值）；
 * 2. `null` —— 「这个宿主拿不到」。
 *
 * **没有第三条**「从请求头猜」：见 {@link ROUTE_CLIENT_IP} 里那四条实测，
 * 从头上读等于让客户端决定「我看起来从哪来」。
 */
export function clientIpOf(request: Request): string | null {
  const value = (request as unknown as Record<symbol, unknown>)[ROUTE_CLIENT_IP]
  return typeof value === "string" ? value : null
}

/**
 * 原始方法是不是 `HEAD`。
 *
 * 与 `request.method === "HEAD"` **不等价**：后者在本层恒为假（适配器已经重派成
 * `GET`）。要用哪一个取决于「问的是这一次 Elysia 调用，还是客户端发的那条请求」——
 * 协议语义一律用这个。
 */
export function isHeadRequest(request: Request): boolean {
  return originalMethodOf(request).toUpperCase() === "HEAD"
}
