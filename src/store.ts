import { defineStore } from 'pinia'
import { shallowRef } from 'vue'
import { workspace } from './core/state'
import { stateKey } from './core/storage'

export const useWorkspace = defineStore('workspace', () => {
  const state = shallowRef(workspace.state())
  workspace.subscribe(() => { state.value = workspace.state() })

  // 同一浏览器的其他标签页写入工作台存储时，本页立即重载协同看板。
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', event => {
      if (event.key === stateKey) workspace.reload()
    })
    window.addEventListener('focus', () => workspace.reload())
  }

  return { state }
})

export { workspace }
