// R6 存储层合并: 实现已移至 @claw/data-access (三服务共用同一份 IStore)。
// 本文件保留为 shim, 让服务内上百处 `from '../storage/store.interface'` 导入无需改动。
export { IStore } from '@claw/data-access'
