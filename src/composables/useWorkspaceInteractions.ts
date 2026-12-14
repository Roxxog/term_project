import { computed, nextTick, onMounted, onUnmounted, ref, watch, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useNodeConnections } from './useNodeConnections'
import type { NodeConnection } from '../models/nodeConnectionRepository'
import { currentUser } from '../auth'
import { collectTree, missingParents } from '../models/nodeTree'
import { deleteTree, recoverParents } from '../models/treeRepository'
import { Node, type NodeColor, type NodeTitleColor } from '../models/Node'
import type { TextBox } from '../models/TextBox'
import { DeleteNodeCommand } from '../models/DeleteNodeCommand'
import { UndoHistory } from '../models/UndoHistory'
import { createTextBox, removeTextBox } from '../models/textBoxRepository'
import { createNode } from '../models/nodeRepository'

import { useCanvasViewport } from './useCanvasViewport'
import { useWorkspaceData } from './useWorkspaceData'
import { useCanvasItemMovement } from './useCanvasItemMovement'
import { useWorkspaceConnectionWrites } from './useWorkspaceConnectionWrites'

function treeError(error: unknown) {
  const reasons: Record<string, string> = {
    'Node list changed': '노드 목록이나 위치가 달라졌습니다.',
    'Text list changed': '텍스트 상자 목록이 달라졌습니다.',
    'Connection list changed': '연결선 목록이 달라졌습니다.',
    'Document changed': '처리 중 데이터가 변경되었습니다.',
    'Parent already restored': '이미 복구된 부모가 있습니다.',
    'Restore conflict': '같은 ID의 문서가 이미 있습니다.',
    'Cyclic node hierarchy': '노드가 자기 자신을 포함하고 있습니다.',
  }
  if (error instanceof Error && 'code' in error) return 'Firebase 오류 (' + String(error.code) + ')'
  if (error instanceof Error && reasons[error.message]) return reasons[error.message]
  return '작업 중 오류가 발생했습니다.'
}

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
    revealRecoveredLinks, pendingTextWrites, persistNode, persistTextBox, addToParentGroup, removeFromParentGroup,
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

  const treeBusy = ref(false)
  const orphanParents = computed(() =>
    loading.value || loadFailed.value || textBoxesLoading.value || textBoxesLoadFailed.value
      ? [] : missingParents(nodes.value, textBoxes.value),
  )

  async function recoverOrphans() {
    const owner = uid.value
    if (!owner || treeBusy.value || !orphanParents.value.length || reparenting.value) return
    if (!window.confirm('사라진 부모마다 홈에 복구용 노드를 만듭니다. 기존 하위 항목은 그대로 유지됩니다. 계속할까요?')) return
    const right = nodes.value.reduce((max, n) => n.parentId === null ? Math.max(max, n.x + 260) : max, 0)
    const parents = orphanParents.value.map((id, i) => {
      const parent = new Node(id)
      parent.draftTitle = '복구된 항목 ' + (i + 1)
      parent.confirmTitle()
      parent.moveTo(right, i * 180)
      return parent
    })
    treeBusy.value = true
    writeError.value = ''
    try {
      await recoverParents(owner, parents)
      if (uid.value !== owner) return
      for (const parent of parents) {
        nodes.value.push(parent)
        savedNodeIds.add(parent.id)
        addToParentGroup(parent)
      }
      revealRecoveredLinks()
      await nextTick()
      fitNodes()
    } catch (error) {
      if (uid.value === owner) writeError.value = '복구 실패. ' + treeError(error)
    } finally {
      treeBusy.value = false
    }
  }

  async function deleteNode(id: string) {
    const owner = uid.value
    const node = nodesById.value.get(id)
    if (!owner || !node || connectionWrite.value || reparenting.value || treeBusy.value) return null
    if (textBoxesLoading.value || textBoxesLoadFailed.value) {
      writeError.value = '텍스트 상자 조회가 완료되어야 삭제할 수 있습니다. 조회 실패 시 새로고침해 주세요.'
      return null
    }
    treeBusy.value = true
    writeError.value = ''
    try {
      const tree = collectTree(node, nodesByParent.value, textBoxes.value, connections.value)
      const { nodes: removed, boxes, links, ids } = tree
      if (removed.length > 1 || boxes.length > 0) {
        const detail = '선택한 노드 포함 노드 ' + removed.length + '개, 텍스트 상자 ' + boxes.length + '개, 연결선 ' + links.length + '개'
        if (!window.confirm(detail + '를 삭제할까요?')) return null
      }
      await Promise.all([...removed.map(n => pendingNodeWrites.get(n)), ...pendingTextWrites])
      if (uid.value !== owner || nodesById.value.get(id) !== node) return null
      for (const key of ids) deleting.add(key)
      const saved = new Set(removed.filter(n => savedNodeIds.has(n.id)).map(n => n.id))
      const restore = await deleteTree(owner, tree, saved)
      if (uid.value !== owner) return null
      for (const item of removed) {
        savedNodeIds.delete(item.id)
        removeFromParentGroup(item)
        nodeConnections.removeNode(item.id)
      }
      nodes.value = nodes.value.filter(n => !ids.has(n.id))
      textBoxes.value = textBoxes.value.filter(box => !boxes.includes(box))
      selectedNodeId.value = null
      return async () => {
        if (uid.value !== owner || treeBusy.value || removed.some(n => nodesById.value.has(n.id))) return false
        treeBusy.value = true
        writeError.value = ''
        try {
          await restore()
          if (uid.value !== owner) return false
          for (const item of removed) {
            nodes.value.push(item)
            addToParentGroup(item)
            if (saved.has(item.id)) savedNodeIds.add(item.id)
          }
          textBoxes.value.push(...boxes)
          connections.value.push(...links)
          return true
        } catch (error) {
          if (uid.value === owner) writeError.value = '복원 미완료. ' + treeError(error) + ' 실행 취소를 다시 눌러 주세요.'
          return false
        } finally {
          treeBusy.value = false
        }
      }
    } catch (error) {
      if (uid.value === owner) writeError.value = '삭제 실패. ' + treeError(error)
      return null
    } finally {
      deleting.clear()
      treeBusy.value = false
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

  async function deleteTextBox(box: TextBox) {
    const owner = uid.value
    if (!owner || treeBusy.value || reparenting.value || !visibleTextBoxes.value.includes(box)) return
    treeBusy.value = true
    writeError.value = ''
    try {
      await Promise.all(pendingTextWrites)
      if (uid.value !== owner || !textBoxes.value.includes(box)) return
      const restore = await removeTextBox(owner, box)
      if (uid.value !== owner) return
      const index = textBoxes.value.indexOf(box)
      if (index < 0) return
      textBoxes.value.splice(index, 1)
      undoHistory.record(async () => {
        if (uid.value !== owner || treeBusy.value) return false
        treeBusy.value = true
        writeError.value = ''
        try {
          await restore()
          if (uid.value !== owner) return false
          textBoxes.value.splice(index, 0, box)
          return true
        } catch (error) {
          if (uid.value === owner) writeError.value = '텍스트 상자 복원 실패. ' + treeError(error)
          return false
        } finally {
          treeBusy.value = false
        }
      })
    } catch (error) {
      if (uid.value === owner) writeError.value = '텍스트 상자 삭제 실패. ' + treeError(error)
    } finally {
      treeBusy.value = false
    }
  }

  return {
    deleteTextBox, treeBusy, orphanParents, recoverOrphans,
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
