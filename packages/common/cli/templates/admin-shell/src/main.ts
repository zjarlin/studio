import { createApp } from 'vue'
import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import './styles/theme.css'
import 'virtual:uno.css'
import { installPageHost } from './compat'
import { appConfig } from './config'
import { router } from './router'
import App from './App.vue'

// 标签页标题来自 app.config.json：模板 index.html 的 <title> 是空的，
// 不设置就会出现「浏览器标签页没有名字」。
document.title = appConfig.title

const app = createApp(App)
app.use(ElementPlus, { locale: zhCn })
installPageHost(app)
app.use(router)
app.mount('#app')
