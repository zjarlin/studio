/** `/admin-api/tunnel/**` 的路径常量（前后端共用一份）。 */
export const TUNNEL_PATH = '/tunnel'

export const TUNNEL_ROUTES = {
  overview: `${TUNNEL_PATH}/overview`,
  health: `${TUNNEL_PATH}/health`,
  list: `${TUNNEL_PATH}/list`,
} as const
