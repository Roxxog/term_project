import { computed, ref } from 'vue'

import type { NodeConnection } from '../models/nodeConnectionRepository'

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

  function prepareConnection(targetId: string) {
    const source = sourceId.value
    if (source === null || !canConnect(targetId)) return
    return { from: source, to: targetId }
  }

  function connectedNodeIds(nodeId: string) {
    const ids = new Set<string>()
    for (const { from, to } of connections.value) {
      if (from === nodeId) ids.add(to)
      if (to === nodeId) ids.add(from)
    }
    return ids
  }

  function removeNode(nodeId: string) {
    connections.value = connections.value.filter(({ from, to }) => from !== nodeId && to !== nodeId)
    if (sourceId.value === nodeId) cancel()
    if (selectedConnection.value?.from === nodeId || selectedConnection.value?.to === nodeId) {
      selectedConnection.value = null
    }
  }

  function remove(connection: NodeConnection) {
    connections.value = connections.value.filter((item) => item !== connection)
    if (selectedConnection.value === connection) selectedConnection.value = null
  }

  function reset() {
    connections.value = []
    selectedConnection.value = null
    cancel()
  }

  return {
    connections,
    selectedConnection,
    remove,
    sourceId: computed(() => sourceId.value),
    start: (nodeId: string) => { sourceId.value = nodeId },
    canConnect,
    prepareConnection,
    connectedNodeIds,
    cancel,
    removeNode,
    reset,
  }
}
