import { resolve } from 'path'
import type { ConfigEnv, UserConfig } from 'vite'
import { loadEnv } from 'vite'
import {createVitePlugins} from './build/vite'
import {exclude, include} from "./build/vite/optimize"

// 当前执行 Node 命令时的工作目录
const root = process.cwd()

// 路径查找
function pathResolve(dir: string) {
    return resolve(root, '.', dir)
}

// https://vitejs.dev/config/
export default ({ mode }: ConfigEnv): UserConfig => {
    const env = loadEnv(mode, root)
    const backendOrigin = env.VITE_BACKEND_ORIGIN?.trim()
    const proxyPrefix = env.VITE_PROXY_PREFIX?.trim() || '/iot-app'

    return {
        base: env.VITE_BASE_PATH || '/',
        root: root,
        server: {
            port: Number(env.VITE_PORT || 5173),
            host: env.VITE_HOST || '0.0.0.0',
            strictPort: true,
            open: env.VITE_OPEN === 'true',
            proxy: backendOrigin
                ? {
                    [proxyPrefix]: {
                        target: backendOrigin,
                        ws: true,
                        changeOrigin: true
                    }
                }
                : undefined,
            fs: {
                allow: [root, pathResolve('../../..')]
            }
        },
        plugins: createVitePlugins(),
        css: {
            preprocessorOptions: {
                scss: {
                    additionalData: '@use "@/styles/variables.scss" as *;',
                    javascriptEnabled: true,
                    silenceDeprecations: ["legacy-js-api"],
                }
            }
        },
        resolve: {
            dedupe: ['vue', 'vue-router', 'element-plus'],
            extensions: ['.mjs', '.js', '.ts', '.jsx', '.tsx', '.json', '.scss', '.css'],
            alias: [
                {
                    find: '@element-plus/icons-vue',
                    replacement: `${pathResolve('node_modules/@element-plus/icons-vue')}`
                },
                {
                    find: '@system-user-ui',
                    replacement: `${pathResolve('../../../packages/system-user/src/views')}`
                },
                {
                    find: 'vue-i18n',
                    replacement: 'vue-i18n/dist/vue-i18n.cjs.js'
                },
                {
                    find: /\@\//,
                    replacement: `${pathResolve('src')}/`
                }
            ]
        },
        build: {
            minify: 'terser',
            outDir: env.VITE_OUT_DIR || 'dist',
            sourcemap: env.VITE_SOURCEMAP === 'true' ? 'inline' : false,
            // brotliSize: false,
            terserOptions: {
                compress: {
                    drop_debugger: env.VITE_DROP_DEBUGGER === 'true',
                    drop_console: env.VITE_DROP_CONSOLE === 'true'
                }
            },
            rollupOptions: {
                output: {
                    manualChunks: {
                      echarts: ['echarts'],
                      'form-create': ['@form-create/element-ui'],
                      'form-designer': ['@form-create/designer'],
                    }
                },
            },
        },
        optimizeDeps: {include, exclude}
    }
}
