import { computed, ref } from 'vue'

export function useNodeConnections() {
  const connections = ref<{ from: string; to: string }[]>([])
  const sourceId = ref<string | null>(null)

  function canConnect(targetId: string) {
    const source = sourceId.value
    return source !== null && source !== targetId && !connections.value.some(
      ({ from, to }) => (from === source && to === targetId) || (to === source && from === targetId),
    )
  }

  function cancel() {
    sourceId.value = null
  }

  function connect(targetId: string) {
    const source = sourceId.value
    if (source === null || !canConnect(targetId)) return
    connections.value.push({ from: source, to: targetId })
    cancel()
  }

  function removeNode(nodeId: string) {
    connections.value = connections.value.filter(({ from, to }) => from !== nodeId && to !== nodeId)
    if (sourceId.value === nodeId) cancel()
  }

  function reset() {
    connections.value = []
    cancel()
  }

  return {
    connections,
    sourceId: computed(() => sourceId.value),
    start: (nodeId: string) => { sourceId.value = nodeId },
    canConnect,
    connect,
    cancel,
    removeNode,
    reset,
  }
}
