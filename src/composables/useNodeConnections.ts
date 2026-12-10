import { computed, ref } from 'vue'

export type NodeConnection = { from: string; to: string; description?: string }

export function useNodeConnections() {
  const connections = ref<NodeConnection[]>([])
  const sourceId = ref<string | null>(null)
  const selectedConnection = ref<NodeConnection | null>(null)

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
    if (selectedConnection.value?.from === nodeId || selectedConnection.value?.to === nodeId) {
      selectedConnection.value = null
    }
  }

  function removeSelected() {
    connections.value = connections.value.filter((connection) => connection !== selectedConnection.value)
    selectedConnection.value = null
  }

  function describeSelected(description: string) {
    if (selectedConnection.value) selectedConnection.value.description = description.trim()
  }

  function reset() {
    connections.value = []
    selectedConnection.value = null
    cancel()
  }

  return {
    connections,
    selectedConnection,
    removeSelected,
    describeSelected,
    sourceId: computed(() => sourceId.value),
    start: (nodeId: string) => { sourceId.value = nodeId },
    canConnect,
    connect,
    cancel,
    removeNode,
    reset,
  }
}
