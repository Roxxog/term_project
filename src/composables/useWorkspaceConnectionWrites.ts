import type { Ref } from 'vue'
import { removeConnection, saveConnection, updateConnectionDescription } from '../models/nodeConnectionRepository'
import type { Node } from '../models/Node'
import type { useNodeConnections } from './useNodeConnections'
import type { useWorkspaceData } from './useWorkspaceData'

type ConnectionWriteOptions = Pick<ReturnType<typeof useWorkspaceData>,
  'nodes' | 'deleting' | 'savedNodeIds' | 'writeError' | 'persistNode'> & {
  uid: Readonly<Ref<string | undefined>>
  nodeConnections: ReturnType<typeof useNodeConnections>
  connectionWrite: Ref<symbol | null>
  finishEditing: () => void
}

export function useWorkspaceConnectionWrites({
  uid, nodes, nodeConnections, connectionWrite, deleting, savedNodeIds, writeError, persistNode,
  finishEditing,
}: ConnectionWriteOptions) {
  const { connections, selectedConnection } = nodeConnections

  async function writeConnection<T>(
    write: (owner: string) => Promise<T>,
    apply: (result: T) => void,
  ) {
    const owner = uid.value
    if (!owner || connectionWrite.value || deleting.size) return false

    const operation = Symbol()
    connectionWrite.value = operation
    try {
      const result = await write(owner)
      if (uid.value !== owner || connectionWrite.value !== operation) return false
      apply(result)
      return true
    } catch {
      if (uid.value === owner && connectionWrite.value === operation) {
        writeError.value = '연결선 변경을 저장하지 못했습니다. 다시 시도해 주세요.'
      }
      return false
    } finally {
      if (connectionWrite.value === operation) connectionWrite.value = null
    }
  }

  function connectNode(target: Node) {
    const connection = nodeConnections.prepareConnection(target.id)
    const source = nodes.value.find((node) => node.id === connection?.from)
    if (!connection || !source) return

    finishEditing()
    void writeConnection(async (owner) => {
      for (const node of [source, target]) {
        if (uid.value !== owner) throw new Error('Connection owner changed')
        if (!savedNodeIds.has(node.id) && !await persistNode(node, {})) {
          throw new Error('Connection endpoint could not be saved')
        }
      }
      if (uid.value !== owner) throw new Error('Connection owner changed')
      return saveConnection(owner, connection)
    }, (saved) => {
      connections.value.push(saved)
      nodeConnections.cancel()
    })
  }

  function saveConnectionDescription(description: string) {
    const connection = selectedConnection.value
    if (!connection) return Promise.resolve(false)
    const value = description.trim()
    return writeConnection(
      (owner) => updateConnectionDescription(owner, connection, value),
      () => { connection.description = value },
    )
  }

  function deleteConnection() {
    const connection = selectedConnection.value
    if (!connection) return
    void writeConnection(
      (owner) => removeConnection(owner, connection),
      () => nodeConnections.remove(connection),
    )
  }

  return { connectNode, saveConnectionDescription, deleteConnection }
}
