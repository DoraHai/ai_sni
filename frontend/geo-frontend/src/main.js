import { createApp } from 'vue'
import ElementPlus, { ElMessage } from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import 'element-plus/dist/index.css'
import '../../src/style.css'
import '../../src/styles/geo-page.css'
import './standalone.css'
import App from './App.vue'
import router, { revalidateSessionRoute } from './router'
import { installGeoAuthContextRouting } from './authRouteDecision'
import axios from 'axios'
import client from '../../src/api/client'
import { testWorkspaceInterceptor } from '../../src/api/gsnipersAdapter'
import { session, AUTH_CONTEXT_EVENT } from '../../src/store/session'
import { installGeoChunkReload } from './chunkReload'

client.interceptors.request.use(testWorkspaceInterceptor(session, async (url, token, pagination) => {
  const response = await axios.get(url, {
    params: { ...pagination, tenant_id: 15 }, headers: { Authorization: `Bearer ${token}` }, timeout: 30000,
  })
  return response.data
}))

installGeoChunkReload(window, router, (message) => {
  ElMessage({ message, type: 'warning', duration: 0, showClose: true })
})

installGeoAuthContextRouting(window, {
  eventName: AUTH_CONTEXT_EVENT,
  revalidate: revalidateSessionRoute,
  reload: () => window.location.reload(),
})

const app = createApp(App).use(ElementPlus, { locale: zhCn }).use(router)
// Resolve the identity route before App can start customer bootstrap requests.
void router.isReady().then(() => app.mount('#app'))
