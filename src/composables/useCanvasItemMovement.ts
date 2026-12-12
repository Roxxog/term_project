import type { Ref } from 'vue'
import type { Node } from '../models/Node'
import { moveNodesBetweenGroups } from '../models/nodeRepository'
import { getPlacement, placeAtCenter, placeBesideParent } from '../models/placementStrategy'
import type { TextBox } from '../models/TextBox'
import type { useWorkspaceData } from './useWorkspaceData'
import type { useNodeConnections } from './useNodeConnections'

type MovementOptions = Pick<ReturnType<typeof useWorkspaceData>,
  'nodesById' | 'deleting' | 'savedNodeIds' | 'writeError' | 'persistNode' | 'persistTextBox' |
  'addToParentGroup' | 'removeFromParentGroup'> & {
  canvas: Readonly<Ref<HTMLElement | null>>
  uid: Readonly<Ref<string | undefined>>
  selectedNodeId: Ref<string | null>
  dropTargetId: Ref<string | null>
  reparenting: Ref<string | null>
  connectionWrite: Readonly<Ref<symbol | null>>
  connectedNodeIds: ReturnType<typeof useNodeConnections>['connectedNodeIds']
}

export function useCanvasItemMovement({
  canvas, uid, nodesById, selectedNodeId, dropTargetId, reparenting, connectionWrite,
  connectedNodeIds, deleting, savedNodeIds, writeError, persistNode, persistTextBox,
  addToParentGroup, removeFromParentGroup,
}: MovementOptions) {
  function findDropTarget(draggedNodeId: string | null, { clientX, clientY }: PointerEvent) {
    for (const element of document.elementsFromPoint(clientX, clientY)) {
      const card = element.closest<HTMLElement>('[data-node-id]')
      const targetId = card?.dataset.nodeId
      if (!card || !targetId || targetId === draggedNodeId || deleting.has(targetId) ||
        !canvas.value?.contains(card)) continue

      const { left, right, top, bottom } = card.getBoundingClientRect()
      if (clientX >= left && clientX <= right && clientY >= top && clientY <= bottom) {
        return targetId
      }
    }
    return null
  }

  function moveNode(node: Node, x: number, y: number, event: PointerEvent) {
    node.moveTo(x, y)
    dropTargetId.value = findDropTarget(node.id, event)
  }

  function trackTextBoxDrop(event: PointerEvent) {
    dropTargetId.value = findDropTarget(null, event)
  }

  function finishTextBoxMove(textBox: TextBox, event: PointerEvent) {
    dropTargetId.value = null
    const targetId = event.type === 'pointerup' ? findDropTarget(null, event) : null
    const target = targetId === null ? undefined : nodesById.value.get(targetId)
    if (target && target.getParentId() === textBox.parentId) {
      const { x, y } = getPlacement(textBox, target, placeAtCenter)
      textBox.moveToNodeGroup(target.id, x, y)
    }
    void persistTextBox(textBox)
  }

  function moveTextBoxUp(textBox: TextBox) {
    if (textBox.parentId === null) return
    const parent = nodesById.value.get(textBox.parentId)
    if (!parent) return

    const { x, y } = getPlacement(textBox, parent, placeBesideParent)
    textBox.moveToNodeGroup(parent.getParentId(), x, y)
    void persistTextBox(textBox)
  }

  async function finishNodeMove(node: Node, event: PointerEvent, origin: { x: number; y: number }) {
    dropTargetId.value = null
    const targetId = event.type === 'pointerup' ? findDropTarget(node.id, event) : null
    const target = targetId ? nodesById.value.get(targetId) : undefined
    if (!target || target.getParentId() !== node.getParentId()) {
      await persistNode(node, { x: node.x, y: node.y })
      return
    }
    node.moveTo(origin.x, origin.y)
    const position = getPlacement(node, target, placeAtCenter)
    await moveNodesWithConnections(node, target, { parentId: target.id, ...position })
  }

  function moveNodeUp(node: Node) {
    const parentId = node.getParentId()
    const parent = parentId === null ? undefined : nodesById.value.get(parentId)
    if (!parent) return
    const position = getPlacement(node, parent, placeBesideParent)
    void moveNodesWithConnections(node, parent, { parentId: parent.getParentId(), ...position })
  }

  function moveNodesWithConnections(node: Node, anchor: Node, destination: Pick<Node, 'parentId' | 'x' | 'y'>) {
    const { parentId, x, y } = destination
    const moves = [{ node, x, y }]
    for (const id of connectedNodeIds(node.id)) {
      const connected = nodesById.value.get(id)
      if (connected && connected.id !== anchor.id && connected.getParentId() === node.getParentId()) {
        moves.push({ node: connected, x: x + connected.x - node.x, y: y + connected.y - node.y })
      }
    }
    return reparentNodes(moves, anchor, parentId)
  }

  async function reparentNodes(
    moves: { node: Node; x: number; y: number }[],
    anchor: Node,
    parentId: string | null,
  ) {
    const owner = uid.value
    const first = moves[0]?.node
    const endpoints = [anchor, ...moves.map(({ node }) => node)]
    if (!owner || !first || reparenting.value || connectionWrite.value ||
      endpoints.some(({ id }) => deleting.has(id))) return

    const previousParentId = first.getParentId()
    const isCurrent = () => uid.value === owner &&
      endpoints.every((endpoint) => nodesById.value.get(endpoint.id) === endpoint)
    reparenting.value = first.id
    try {
      for (const endpoint of endpoints) {
        if (uid.value !== owner || nodesById.value.get(endpoint.id) !== endpoint) return
        if (!savedNodeIds.has(endpoint.id)) {
          if (endpoint.isEditingTitle) endpoint.confirmTitle()
          if (!await persistNode(endpoint, {})) return
        }
      }
      if (!isCurrent()) return
      const placements = moves.map(({ node, x, y }) => ({ id: node.id, x, y }))
      await moveNodesBetweenGroups(owner, placements, anchor.id, previousParentId, parentId)
      if (!isCurrent()) return

      for (const { node, x, y } of moves) {
        removeFromParentGroup(node)
        node.moveToNodeGroup(parentId, x, y)
        addToParentGroup(node)
        if (selectedNodeId.value === node.id) selectedNodeId.value = null
      }
    } catch {
      if (isCurrent()) {
        writeError.value = '노드를 이동하지 못했습니다. 다시 시도해 주세요.'
      }
    } finally {
      reparenting.value = null
    }
  }

  return { moveNode, finishNodeMove, moveNodeUp, trackTextBoxDrop, finishTextBoxMove, moveTextBoxUp }
}
