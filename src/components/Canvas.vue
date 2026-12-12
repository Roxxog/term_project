<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BoxNode from './BoxNode.vue'
import TextBoxView from './TextBox.vue'
import NodeConnectionsLayer from './NodeConnectionsLayer.vue'
import { useNodeConnections } from '../composables/useNodeConnections'
import { removeConnection, saveConnection, updateConnectionDescription, type NodeConnection } from '../models/nodeConnectionRepository'
import { currentUser } from '../auth'
import type { Node, NodeColor, NodeTitleColor } from '../models/Node'
import type { TextBox } from '../models/TextBox'
import { DeleteNodeCommand } from '../models/DeleteNodeCommand'
import { UndoHistory } from '../models/UndoHistory'
import { createTextBox, saveTextBox } from '../models/textBoxRepository'
import { groupNodesByParent } from '../models/groupNodesByParent'
import { getPlacement, placeAtCenter, placeBesideParent } from '../models/placementStrategy'
import { createNode, moveNodesBetweenGroups, removeNode, saveNode, updateNode, type NodeChanges } from '../models/nodeRepository'
import { loadWorkspace } from '../models/workspaceFacade'

defineOptions({ name: 'WorkspaceCanvas' })

const nodes = ref<Node[]>([])
const textBoxes = ref<TextBox[]>([])
const textBoxesLoading = ref(false)
const textBoxesLoadFailed = ref(false)
const nodesByParent = ref(new Map<string | null, Node[]>())
const nodesById = computed(() => new Map(nodes.value.map((node) => [node.id, node])))
const selectedNodeId = ref<string | null>(null)
const dropTargetId = ref<string | null>(null)
const reparenting = ref<string | null>(null)
const undoHistory = UndoHistory.getInstance()
const uid = computed(() => currentUser.value?.uid)
const loading = ref(false)
const loadFailed = ref(false)
const writeError = ref('')
const deleting = new Set<string>()
const savedNodeIds = new Set<string>()
const pendingNodeWrites = new WeakMap<Node, Promise<boolean>>()
const workspace = ref<HTMLElement | null>(null)
const canvas = ref<HTMLElement | null>(null)
const nodeConnections = useNodeConnections()
const { connections, sourceId, selectedConnection } = nodeConnections
const connectionWrite = ref<symbol | null>(null)
const pointerOffset = ref<{ x: number; y: number } | null>(null)
const viewX = ref(0)
const viewY = ref(0)
const zoom = ref(1)
const panStart = ref<{ pointerId: number; x: number; y: number } | null>(null)
const isPanning = ref(false)
const route = useRoute()
const router = useRouter()
const currentNodeId = computed(() => {
  const nodeId = route.params.nodeId
  return typeof nodeId === 'string' ? nodeId : null
})
const visibleNodes = computed(() => nodesByParent.value.get(currentNodeId.value) ?? [])
const visibleTextBoxes = computed(() => textBoxes.value.filter(({ parentId }) => parentId === currentNodeId.value))
const isNodeDetail = computed(() => route.name === 'node-detail')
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

watch(uid, async (owner, _previous, onCleanup) => {
  let active = true
  onCleanup(() => { active = false })
  undoHistory.clear()
  nodes.value = []
  textBoxes.value = []
  textBoxesLoading.value = !!owner
  textBoxesLoadFailed.value = false
  nodesByParent.value.clear()
  nodeConnections.reset()
  connectionWrite.value = null
  savedNodeIds.clear()
  selectedNodeId.value = null
  dropTargetId.value = null
  loadFailed.value = false
  writeError.value = ''
  loading.value = !!owner
  if (!owner) return

  const workspace = loadWorkspace(owner)

  void workspace.textBoxes.then((savedTextBoxes) => {
    if (active) textBoxes.value = savedTextBoxes
  }).catch(() => {
    if (active) textBoxesLoadFailed.value = true
  }).finally(() => {
    if (active) textBoxesLoading.value = false
  })

  try {
    const [savedNodes, savedConnections] = await workspace.nodesAndConnections
    if (active) {
      for (const node of savedNodes) savedNodeIds.add(node.id)
      nodes.value = savedNodes
      nodesByParent.value = groupNodesByParent(savedNodes)
      connections.value = savedConnections.filter(({ from, to }) => savedNodeIds.has(from) && savedNodeIds.has(to))
    }
  } catch {
    if (active) loadFailed.value = true
  } finally {
    if (active) loading.value = false
  }
}, { immediate: true })

function persistNode(node: Node, changes: NodeChanges) {
  const owner = uid.value
  if (!owner || deleting.has(node.id)) return Promise.resolve(false)
  const previous = pendingNodeWrites.get(node) ?? Promise.resolve()
  const write = previous.then(() => writeNode(owner, node, changes))
  pendingNodeWrites.set(node, write)
  void write.finally(() => {
    if (pendingNodeWrites.get(node) === write) pendingNodeWrites.delete(node)
  })
  return write
}

async function writeNode(owner: string, node: Node, changes: NodeChanges) {
  if (uid.value !== owner || deleting.has(node.id)) return false

  try {
    if (savedNodeIds.has(node.id)) await updateNode(owner, node.id, changes)
    else await saveNode(owner, node, changes)

    if (uid.value === owner) {
      savedNodeIds.add(node.id)
    }
    return true
  } catch {
    if (uid.value === owner) writeError.value = '노드를 저장하지 못했습니다. 네트워크와 접근 권한을 확인한 뒤 변경을 다시 시도해 주세요.'
    return false
  }
}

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

  finishEditingOnWorkspaceClick()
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

async function persistTextBox(textBox: TextBox) {
  const owner = uid.value
  if (!owner || !textBoxes.value.includes(textBox)) return
  try {
    await saveTextBox(owner, textBox)
  } catch {
    if (uid.value === owner && textBoxes.value.includes(textBox)) {
      writeError.value = '텍스트 상자를 저장하지 못했습니다. 네트워크와 접근 권한을 확인해 주세요.'
    }
  }
}

function addToParentGroup(node: Node) {
  const parentId = node.getParentId()
  const siblings = nodesByParent.value.get(parentId)
  if (siblings) siblings.push(node)
  else nodesByParent.value.set(parentId, [node])
}

function removeFromParentGroup(node: Node) {
  const parentId = node.getParentId()
  const siblings = nodesByParent.value.get(parentId)
  const index = siblings?.indexOf(node) ?? -1
  if (!siblings || index === -1) return
  siblings.splice(index, 1)
  if (!siblings.length) nodesByParent.value.delete(parentId)
}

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
  for (const id of nodeConnections.connectedNodeIds(node.id)) {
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

function startPan(event: PointerEvent) {
  if (sourceId.value || event.button !== 0 || panStart.value || !workspace.value) return

  event.preventDefault()
  workspace.value.setPointerCapture(event.pointerId)
  panStart.value = { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
}

function pan(event: PointerEvent) {
  const start = panStart.value
  if (!start || start.pointerId !== event.pointerId) return

  const dx = event.clientX - start.x
  const dy = event.clientY - start.y
  if (!isPanning.value && Math.hypot(dx, dy) < 4) return

  isPanning.value = true
  viewX.value += dx
  viewY.value += dy
  start.x = event.clientX
  start.y = event.clientY
}

function stopPan(event: PointerEvent) {
  if (panStart.value?.pointerId !== event.pointerId) return

  if (event.type === 'pointerup' && !isPanning.value) finishEditingOnWorkspaceClick()
  panStart.value = null
  isPanning.value = false
}

function zoomAtCenter(event: WheelEvent) {
  if (!workspace.value || event.buttons !== 0) return

  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? workspace.value.clientHeight : 1
  const requestedZoom = zoom.value * Math.exp(-event.deltaY * unit * 0.0015)
  const nextZoom = Math.min(3, Math.max(Math.min(0.15, zoom.value), requestedZoom))
  const ratio = nextZoom / zoom.value
  viewX.value *= ratio
  viewY.value *= ratio
  zoom.value = nextZoom
}

function fitNodes() {
  if (!workspace.value || !canvas.value || !visibleNodes.value.length) return

  const bounds = workspace.value.getBoundingClientRect()
  const origin = canvas.value.getBoundingClientRect()
  const boxes = Array.from(canvas.value.querySelectorAll('.box-node'), (element) => element.getBoundingClientRect())
  const left = Math.min(...boxes.map((box) => box.left))
  const right = Math.max(...boxes.map((box) => box.right))
  const top = Math.min(...boxes.map((box) => box.top))
  const bottom = Math.max(...boxes.map((box) => box.bottom))
  const nextZoom = Math.min(
    1,
    (bounds.width * 0.85 * zoom.value) / (right - left),
    (bounds.height * 0.7 * zoom.value) / (bottom - top),
  )
  const ratio = nextZoom / zoom.value

  viewX.value = (origin.left - (left + right) / 2) * ratio
  viewY.value = (origin.top - (top + bottom) / 2) * ratio
  zoom.value = nextZoom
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
    focusedElement.closest('.canvas-text-box')) {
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
</script>

<template>
  <main
    ref="workspace"
    class="workspace"
    :class="{ 'workspace--panning': isPanning, 'workspace--connecting': sourceId }"
    aria-label="학습 작업 공간"
    @pointerdown.self="startPan"
    @pointermove="sourceId ? updateConnectionPointer($event) : pan($event)"
    @click.self="!connectionWrite && nodeConnections.cancel()"
    @pointerup="stopPan"
    @pointercancel="stopPan"
    @lostpointercapture="stopPan"
    @wheel.prevent="zoomAtCenter"
  >
    <span class="canvas-label">Canvas</span>
    <div class="workspace-tools">
      <button v-if="isNodeDetail && !loading" type="button" @click="openParent">
        ← {{ parentTitle }}
      </button>
      <button type="button" :disabled="!canAddCanvasItem" @click="addNode">노드 추가</button>
      <button type="button" :disabled="!visibleNodes.length" @click="fitNodes">모든 노드 보기</button>
      <button
        type="button"
        :disabled="!undoHistory.canUndo || reparenting !== null"
        @click="undoLastNodeChange"
      >실행 취소</button>
      <button type="button" :disabled="!canAddTextBox" @click="addTextBox">텍스트 추가</button>
    </div>
    <div
      ref="canvas"
      class="canvas"
      :style="{ transform: `translate(${viewX}px, ${viewY}px) scale(${zoom})` }"
    >
      <NodeConnectionsLayer
        :nodes="visibleNodes"
        :connections="connections"
        :selected="selectedConnection"
        :source-id="sourceId"
        :pointer="connectionPointer"
        :busy="connectionWrite !== null"
        :save-description="saveConnectionDescription"
        @select="selectConnection"
        @remove="deleteConnection"
      />
      <BoxNode
        v-for="node in visibleNodes"
        :key="node.id"
        :node="node"
        :data-node-id="node.id"
        :data-drop-target="dropTargetId === node.id ? '' : undefined"
        :zoom="zoom"
        :move-disabled="reparenting !== null"
        :selected="selectedNodeId === node.id"
        :connecting="sourceId !== null"
        :connection-source="sourceId === node.id"
        :connection-target="nodeConnections.canConnect(node.id)"
        @select="selectedConnection = null; selectedNodeId = node.id"
        @start-connection="startConnection(node, $event)"
        @connect="connectNode(node)"
        @open="openNode(node)"
        @move-up="moveNodeUp(node)"
        @delete="executeDeleteNode(node.id)"
        @update:draft-title="node.draftTitle = $event"
        @edit-title="node.startTitleEditing()"
        @confirm-title="confirmTitle(node)"
        @change-color="changeColor(node, $event)"
        @change-title-color="changeTitleColor(node, $event)"
        @move="(x, y, event) => moveNode(node, x, y, event)"
        @move-end="(event, origin) => finishNodeMove(node, event, origin)"
      />
      <TextBoxView
        v-for="textBox in visibleTextBoxes"
        :key="textBox.id"
        :text-box="textBox"
        :zoom="zoom"
        @move="trackTextBoxDrop"
        @move-end="finishTextBoxMove(textBox, $event)"
        @move-up="moveTextBoxUp(textBox)"
        @save="persistTextBox(textBox)"
      />
    </div>
  </main>
  <!-- 기존 설명 화면은 텍스트 객체 기능을 추가할 때까지 숨깁니다. -->
  <!-- <RouterView /> -->
  <p v-if="loadFailed" class="storage-status" role="alert">노드와 연결선을 불러오지 못했습니다. 설정을 확인하고 새로고침해 주세요.</p>
  <div v-else-if="writeError" class="storage-status" role="alert">
    {{ writeError }} <button type="button" @click="writeError = ''">닫기</button>
  </div>
  <p v-else-if="textBoxesLoadFailed" class="storage-status" role="alert">
    텍스트 상자를 불러오지 못했습니다. Firestore 접근 규칙을 확인하고 새로고침해 주세요.
  </p>
</template>

<style scoped>
.workspace {
  position: fixed;
  inset: 3rem 0 0;
  background: #f8f9fa;
  overflow: hidden;
  cursor: grab;
  touch-action: none;
}

.workspace--panning {
  cursor: grabbing;
}

.workspace--connecting {
  cursor: crosshair;
}

.canvas {
  position: absolute;
  top: 50%;
  left: 50%;
  transform-origin: 0 0;
  pointer-events: none;
}

.canvas-label {
  position: absolute;
  top: 0.125rem;
  left: 1rem;
  font-size: 0.75rem;
  line-height: 1;
  color: #475569;
  pointer-events: none;
  z-index: 1;
}

.workspace-tools {
  position: absolute;
  top: 1rem;
  left: 1rem;
  z-index: 1;
  display: flex;
  gap: 0.5rem;
  pointer-events: auto;
}

.workspace-tools button {
  padding: 0.5rem 0.75rem;
}

.storage-status {
  position: fixed;
  right: 1rem;
  bottom: 1rem;
  z-index: 2;
  max-width: calc(100vw - 4rem);
  padding: 0.75rem;
  background: white;
}
</style>
