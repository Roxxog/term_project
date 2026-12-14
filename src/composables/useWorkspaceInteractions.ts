import { computed, onMounted, onUnmounted, ref, watch, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useNodeConnections } from './useNodeConnections'
import type { NodeConnection } from '../models/nodeConnectionRepository'
import { currentUser } from '../auth'
import type { Node, NodeColor, NodeTitleColor } from '../models/Node'
import type { TextBox } from '../models/TextBox'
import { DeleteNodeCommand } from '../models/DeleteNodeCommand'
import { UndoHistory } from '../models/UndoHistory'
import { createTextBox } from '../models/textBoxRepository'
import { createNode, removeNode, saveNode } from '../models/nodeRepository'

import { useCanvasViewport } from './useCanvasViewport'
import { useWorkspaceData } from './useWorkspaceData'
import { useCanvasItemMovement } from './useCanvasItemMovement'
import { useWorkspaceConnectionWrites } from './useWorkspaceConnectionWrites'

export function useWorkspaceInteractions(
  workspace: Readonly<Ref<HTMLElement | null>>,
  canvas: Readonly<Ref<HTMLElement | null>>,
) {
  const selectedNodeId = ref<string | null>(null)
  const dropTargetId = ref<string | null>(null)
  const reparenting = ref<string | null>(null)
  const undoHistory = UndoHistory.getInstance()
  const uid = computed(() => currentUser.value?.uid)
  const nodeConnections = useNodeConnections()
  const { connections, sourceId, selectedConnection } = nodeConnections
  const connectionWrite = ref<symbol | null>(null)
  const pointerOffset = ref<{ x: number; y: number } | null>(null)
  const {
    viewX, viewY, zoom, isPanning, startPan: startViewportPan, pan, stopPan, shouldIgnoreClick, zoomAtCenter, fitNodes,
  } = useCanvasViewport(workspace, canvas)
  const {
    nodes, textBoxes, nodesByParent, nodesById, loading, loadFailed, textBoxesLoading,
    textBoxesLoadFailed, writeError, deleting, savedNodeIds, pendingNodeWrites,
    persistNode, persistTextBox, addToParentGroup, removeFromParentGroup,
  } = useWorkspaceData(uid, connections, () => {
    undoHistory.clear()
    nodeConnections.reset()
    connectionWrite.value = null
    selectedNodeId.value = null
    dropTargetId.value = null
  })
  const {
    moveNode, finishNodeMove, moveNodeUp, trackTextBoxDrop, finishTextBoxMove, moveTextBoxUp,
  } = useCanvasItemMovement({
    canvas, uid, nodesById, selectedNodeId, dropTargetId, reparenting, connectionWrite,
    connectedNodeIds: nodeConnections.connectedNodeIds, deleting, savedNodeIds, writeError,
    persistNode, persistTextBox, addToParentGroup, removeFromParentGroup,
  })
  const { connectNode, saveConnectionDescription, deleteConnection } = useWorkspaceConnectionWrites({
    uid, nodes, nodeConnections, connectionWrite, deleting, savedNodeIds, writeError, persistNode,
    finishEditing: finishEditingOnWorkspaceClick,
  })
  const route = useRoute()
  const router = useRouter()
  const currentNodeId = computed(() => {
    const nodeId = route.params.nodeId
    return typeof nodeId === 'string' ? nodeId : null
  })
  const visibleNodes = computed(() => nodesByParent.value.get(currentNodeId.value) ?? [])
  const visibleTextBoxes = computed(() => textBoxes.value.filter(({ parentId }) => parentId === currentNodeId.value))
  const isNodeDetail = computed(() => route.name === 'node-detail')
  const missingNode = computed(() =>
    !!uid.value && !loading.value && !loadFailed.value && isNodeDetail.value &&
    (!currentNodeId.value || !nodesById.value.has(currentNodeId.value)),
  )
  const canAddCanvasItem = computed(() => {
    if (!uid.value || loading.value || loadFailed.value) return false
    const parentId = currentNodeId.value
    return parentId === null ? !isNodeDetail.value : nodesById.value.has(parentId)
  })
  const canAddTextBox = computed(() => canAddCanvasItem.value && !textBoxesLoading.value && !textBoxesLoadFailed.value)
  const parents = computed(() => {
    const currentId = currentNodeId.value
    if (currentId === null) return []

    const path: string[] = []
    const visited = new Set([currentId])
    let parentId = nodesById.value.get(currentId)?.getParentId()
    while (parentId != null) {
      if (visited.has(parentId)) return []
      const parent = nodesById.value.get(parentId)
      if (!parent) break
      path.push(parent.id)
      visited.add(parent.id)
      parentId = parent.getParentId()
    }
    return path.reverse()
  })
  const parentNode = computed(() => {
    const path = parents.value
    const parentId = path[path.length - 1]
    return parentId === undefined ? undefined : nodesById.value.get(parentId)
  })
  const parentTitle = computed(() => parentNode.value ? parentNode.value.title || '제목 없는 노드' : '홈')

  const connectionPointer = computed(() => {
    const offset = pointerOffset.value
    return offset && {
      x: (offset.x - viewX.value) / zoom.value,
      y: (offset.y - viewY.value) / zoom.value,
    }
  })

  function updateConnectionPointer(event: MouseEvent) {
    if (!sourceId.value || !workspace.value) return
    const bounds = workspace.value.getBoundingClientRect()
    pointerOffset.value = {
      x: event.clientX - bounds.left - bounds.width / 2,
      y: event.clientY - bounds.top - bounds.height / 2,
    }
  }

  function startConnection(node: Node, event: MouseEvent) {
    if (connectionWrite.value || deleting.size) return
    finishEditingOnWorkspaceClick()
    pointerOffset.value = null
    nodeConnections.start(node.id)
    if (event.detail !== 0) updateConnectionPointer(event)
  }

  function handleEscape(event: KeyboardEvent) {
    if (connectionWrite.value || event.key !== 'Escape' || (!sourceId.value && !selectedConnection.value)) return
    event.preventDefault()
    nodeConnections.cancel()
    selectedConnection.value = null
  }

  function undoLastNodeChange() {
    if (!reparenting.value && !connectionWrite.value && !deleting.size) void undoHistory.undo()
  }

  function selectConnection(connection: NodeConnection) {
    finishEditingOnWorkspaceClick()
    selectedConnection.value = connection
  }

  onMounted(() => window.addEventListener('keydown', handleEscape))
  onUnmounted(() => {
    window.removeEventListener('keydown', handleEscape)
    undoHistory.clear()
  })
  watch(currentNodeId, () => {
    selectedNodeId.value = null
    dropTargetId.value = null
    nodeConnections.cancel()
    selectedConnection.value = null
  })

  function confirmTitle(node: Node) {
    if (!node.isEditingTitle) return
    node.confirmTitle()
    void persistNode(node, { title: node.title })
  }

  function changeColor(node: Node, color: NodeColor) {
    node.setColor(color)
    void persistNode(node, { color })
  }

  function changeTitleColor(node: Node, color: NodeTitleColor) {
    node.setTitleColor(color)
    void persistNode(node, { titleColor: color })
  }

  function addNode() {
    const owner = uid.value
    if (!owner || !canAddCanvasItem.value) return
    selectedNodeId.value = null
    selectedConnection.value = null
    const node = createNode(owner, currentNodeId.value)
    node.moveTo(-viewX.value / zoom.value, -viewY.value / zoom.value)
    nodes.value.push(node)
    addToParentGroup(node)
    undoHistory.record(async () => Boolean(await deleteNode(node.id)))
  }

  function addTextBox() {
    const owner = uid.value
    if (!owner || !canAddTextBox.value) return
    finishEditingOnWorkspaceClick()
    const textBox = createTextBox(owner, currentNodeId.value)
    textBox.moveTo(-viewX.value / zoom.value - textBox.width / 2, -viewY.value / zoom.value - textBox.height / 2)
    textBoxes.value.push(textBox)
    void persistTextBox(textBox)
  }

  async function executeDeleteNode(id: string) {
    const owner = uid.value
    const command = new DeleteNodeCommand(id, deleteNode)
    if (await command.execute() && uid.value === owner) {
      undoHistory.record(() => command.undo())
    }
  }

  async function deleteNode(id: string): Promise<(() => Promise<boolean>) | null> {
    const owner = uid.value
    const node = nodesById.value.get(id)
    if (!owner || !node || connectionWrite.value || reparenting.value || deleting.has(id)) return null

    deleting.add(id)
    try {
      await pendingNodeWrites.get(node)
      if (uid.value !== owner || nodesById.value.get(id) !== node) return null
      const wasSaved = savedNodeIds.has(id)
      if (wasSaved) await removeNode(owner, id)
      if (uid.value !== owner || nodesById.value.get(id) !== node) return null
      savedNodeIds.delete(id)
      removeFromParentGroup(node)
      nodes.value = nodes.value.filter((node) => node.id !== id)
      nodeConnections.removeNode(id)
      if (selectedNodeId.value === id) selectedNodeId.value = null
      return () => restoreDeletedNode(owner, node, wasSaved)
    } catch {
      if (uid.value === owner) writeError.value = '노드를 삭제하지 못했습니다. 다시 시도해 주세요.'
      return null
    } finally {
      deleting.delete(id)
    }
  }

  async function restoreDeletedNode(owner: string, node: Node, wasSaved: boolean) {
    if (uid.value !== owner || nodesById.value.has(node.id)) return false
    reparenting.value = node.id
    try {
      if (wasSaved) await saveNode(owner, node, {})
      if (uid.value !== owner) return false
      nodes.value.push(node)
      addToParentGroup(node)
      if (wasSaved) savedNodeIds.add(node.id)
      return true
    } catch {
      if (uid.value === owner) writeError.value = '삭제한 노드를 복원하지 못했습니다. 다시 시도해 주세요.'
      return false
    } finally {
      reparenting.value = null
    }
  }

  function finishEditingOnWorkspaceClick() {
    const focusedElement = document.activeElement
    if (focusedElement instanceof HTMLElement &&
      workspace.value?.contains(focusedElement) &&
      focusedElement.closest('.canvas-text-box, .box-node')) {
      focusedElement.blur()
    }

    for (const node of nodes.value) {
      confirmTitle(node)
    }
    selectedNodeId.value = null
    selectedConnection.value = null
  }

  function openNode(node: Node) {
    finishEditingOnWorkspaceClick()
    void router.push({ name: 'node-detail', params: { nodeId: node.id } })
  }

  function openParent() {
    const parent = parentNode.value
    if (parent) {
      openNode(parent)
    } else {
      finishEditingOnWorkspaceClick()
      void router.push('/')
    }
  }

  const connectionTargetIds = computed(() => new Set(
    visibleNodes.value.filter((node) => nodeConnections.canConnect(node.id)).map((node) => node.id),
  ))
  const canUndo = computed(() => undoHistory.canUndo && reparenting.value === null)

  function startPan(event: PointerEvent) {
    startViewportPan(event, sourceId.value === null)
  }

  function handleWorkspaceClick() {
    if (shouldIgnoreClick()) return
    finishEditingOnWorkspaceClick()
    if (!connectionWrite.value) nodeConnections.cancel()
  }

  function selectNode(node: Node) {
    selectedConnection.value = null
    selectedNodeId.value = node.id
  }

  function updateDraftTitle(node: Node, title: string) {
    node.draftTitle = title
  }

  function editTitle(node: Node) {
    node.startTitleEditing()
  }

  return {
    visibleNodes, visibleTextBoxes, connections, sourceId, selectedConnection, connectionPointer,
    connectionTargetIds, connectionWrite, selectedNodeId, dropTargetId, reparenting, viewX, viewY, zoom,
    isPanning, isNodeDetail, missingNode, parentTitle, loading, loadFailed, writeError, textBoxesLoadFailed,
    canAddCanvasItem, canAddTextBox, canUndo, startPan, updateConnectionPointer, pan, stopPan,
    handleWorkspaceClick, zoomAtCenter, fitNodes, openParent, addNode, addTextBox, undoLastNodeChange,
    saveConnectionDescription, selectConnection, deleteConnection, selectNode, startConnection,
    connectNode, openNode, moveNodeUp, executeDeleteNode, updateDraftTitle, editTitle, confirmTitle,
    changeColor, changeTitleColor, moveNode, finishNodeMove, trackTextBoxDrop, finishTextBoxMove,
    moveTextBoxUp, persistTextBox,
  }
}
