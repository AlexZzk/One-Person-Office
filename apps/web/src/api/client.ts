import axios, { type AxiosRequestConfig } from 'axios'
import { ElMessage } from 'element-plus'

const client = axios.create({
  baseURL: '/api',
  timeout: 30000, // 30s，给 LLM 调用留充足时间
  headers: { 'Content-Type': 'application/json' },
})

// 统一错误处理
// 单个请求可在 config 上传 `silent: true` 跳过全局 toast (例如 PR 详情
// 遇到已删除公司, 或加载失败时由调用方自行处理 UI 提示).
client.interceptors.response.use(
  (res) => res,
  (err) => {
    const cfg = err.config as (AxiosRequestConfig & { silent?: boolean }) | undefined
    if (!cfg?.silent) {
      const msg =
        err.response?.data?.message ||
        err.response?.data?.error ||
        err.message ||
        '请求失败'
      ElMessage.error(typeof msg === 'string' ? msg : JSON.stringify(msg))
    }
    return Promise.reject(err)
  },
)

export default client
