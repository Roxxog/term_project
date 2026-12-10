<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BoxNode from '../components/BoxNode.vue'
import NodeConnectionsLayer from '../components/NodeConnectionsLayer.vue'
import { useNodeConnections, type NodeConnection } from '../composables/useNodeConnections'
import { currentUser } from '../auth'
import type { Node, NodeColor, NodeTitleColor } from '../models/Node'
import { createNode, loadNodes, removeNode, saveNode, updateNode, type NodeChanges } from '../models/nodeRepository'

const nodes = ref<Node[]>([])
const selectedNodeId = ref<string | null>(null)
const uid = computed(() => currentUser.value?.uid)
const loading = ref(false)
const loadFailed = ref(false)
const writeError = ref('')
const deleting = new Set<string>()
const savedNodeIds = new Set<string>()
const workspace = ref<HTMLElement | null>(null)
const canvas = ref<HTMLElement | null>(null)
const nodeConnections = useNodeConnections()
const { connections, sourceId, selectedConnection } = nodeConnections
const pointerOffset = ref<{ x: number; y: number } | null>(null)
const viewX = ref(0)
const viewY = ref(0)
const zoom = ref(1)
const panStart = ref<{ pointerId: number; x: number; y: number } | null>(null)
const isPanning = ref(false)
const route = useRoute()
const router = useRouter()
const isNodeDetail = computed(() => route.name === 'node-detail')
const activeNode = computed(() => nodes.value.find((node) => node.id === route.params.nodeId))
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
  finishEditingOnWorkspaceClick()
  pointerOffset.value = null
  nodeConnections.start(node.id)
  if (event.detail !== 0) updateConnectionPointer(event)
}

function handleEscape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || (!sourceId.value && !selectedConnection.value)) return
  event.preventDefault()
  nodeConnections.cancel()
  selectedConnection.value = null
}

function selectConnection(connection: NodeConnection) {
  finishEditingOnWorkspaceClick()
  selectedConnection.value = connection
}

onMounted(() => window.addEventListener('keydown', handleEscape))
onUnmounted(() => window.removeEventListener('keydown', handleEscape))
watch(isNodeDetail, (detail) => {
  if (!detail) return
  nodeConnections.cancel()
  selectedConnection.value = null
})

watch(uid, async (owner, _previous, onCleanup) => {
  let active = true
  onCleanup(() => { active = false })
  nodes.value = []
  nodeConnections.reset()
  savedNodeIds.clear()
  selectedNodeId.value = null
  loadFailed.value = false
  writeError.value = ''
  loading.value = !!owner
  if (!owner) return

  try {
    const savedNodes = await loadNodes(owner)
    if (active) {
      for (const node of savedNodes) savedNodeIds.add(node.id)
      nodes.value = savedNodes
    }
  } catch {
    if (active) loadFailed.value = true
  } finally {
    if (active) loading.value = false
  }
}, { immediate: true })

async function persistNode(node: Node, changes: NodeChanges) {
  const owner = uid.value
  if (!owner || deleting.has(node.id)) return false

  try {
    if (savedNodeIds.has(node.id)) await updateNode(owner, node.id, changes)
    else await saveNode(owner, node, changes)

    if (uid.value === owner && !deleting.has(node.id)) {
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

async function saveDescription(node: Node, description: string) {
  const saved = await persistNode(node, { description })
  if (saved) node.setDescription(description)
  return saved
}

function addNode() {
  if (!uid.value || loading.value || loadFailed.value) return
  selectedNodeId.value = null
  selectedConnection.value = null
  const node = createNode(uid.value)
  node.moveTo(-viewX.value / zoom.value, -viewY.value / zoom.value)
  nodes.value.push(node)
}

function startPan(event: PointerEvent) {
  if (sourceId.value || event.button !== 0 || panStart.value || !workspace.value) return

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
  if (!workspace.value || !canvas.value || !nodes.value.length) return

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

async function deleteNode(id: string) {
  const owner = uid.value
  if (!owner || deleting.has(id)) return

  deleting.add(id)
  try {
    await removeNode(owner, id)
    if (uid.value !== owner) return
    savedNodeIds.delete(id)
    nodes.value = nodes.value.filter((node) => node.id !== id)
    nodeConnections.removeNode(id)
    if (selectedNodeId.value === id) selectedNodeId.value = null
  } catch {
    if (uid.value === owner) writeError.value = '노드를 삭제하지 못했습니다. 다시 시도해 주세요.'
  } finally {
    deleting.delete(id)
  }
}

function finishEditingOnWorkspaceClick() {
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
</script>

<template>
  <main
    v-show="!isNodeDetail"
    ref="workspace"
    class="workspace"
    :class="{ 'workspace--panning': isPanning, 'workspace--connecting': sourceId }"
    aria-label="학습 작업 공간"
    @pointerdown.self="startPan"
    @pointermove="sourceId ? updateConnectionPointer($event) : pan($event)"
    @click.self="nodeConnections.cancel()"
    @pointerup="stopPan"
    @pointercancel="stopPan"
    @lostpointercapture="stopPan"
    @wheel.prevent="zoomAtCenter"
  >
    <div class="workspace-tools">
      <button type="button" :disabled="loading || loadFailed" @click="addNode">노드 추가</button>
      <button type="button" :disabled="!nodes.length" @click="fitNodes">모든 노드 보기</button>
      <button v-if="selectedConnection" type="button" @click="nodeConnections.removeSelected()">
        연결 삭제
      </button>
    </div>
    <div
      ref="canvas"
      class="canvas"
      :style="{ transform: `translate(${viewX}px, ${viewY}px) scale(${zoom})` }"
    >
      <NodeConnectionsLayer
        :nodes="nodes"
        :connections="connections"
        :selected="selectedConnection"
        :source-id="sourceId"
        :pointer="connectionPointer"
        @select="selectConnection"
      />
      <BoxNode
        v-for="node in nodes"
        :key="node.id"
        :node="node"
        :zoom="zoom"
        :selected="selectedNodeId === node.id"
        :connecting="sourceId !== null"
        :connection-source="sourceId === node.id"
        :connection-target="nodeConnections.canConnect(node.id)"
        @select="selectedConnection = null; selectedNodeId = node.id"
        @start-connection="startConnection(node, $event)"
        @connect="nodeConnections.connect(node.id)"
        @open="openNode(node)"
        @delete="deleteNode(node.id)"
        @update:draft-title="node.draftTitle = $event"
        @edit-title="node.startTitleEditing()"
        @confirm-title="confirmTitle(node)"
        @change-color="changeColor(node, $event)"
        @change-title-color="changeTitleColor(node, $event)"
        @move="(x, y) => node.moveTo(x, y)"
        @move-end="persistNode(node, { x: node.x, y: node.y })"
      />
    </div>
  </main>
  <RouterView v-slot="{ Component }">
    <component
      :is="Component"
      v-if="Component && !loading && !loadFailed"
      :key="String(route.params.nodeId)"
      :node="activeNode"
      :owner-id="uid"
      :save-description="saveDescription"
    />
  </RouterView>
  <p v-if="loadFailed" class="storage-status" role="alert">노드를 불러오지 못했습니다. 설정을 확인하고 새로고침해 주세요.</p>
  <div v-else-if="writeError" class="storage-status" role="alert">
    {{ writeError }} <button type="button" @click="writeError = ''">닫기</button>
  </div>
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

.workspace-tools {
  position: absolute;
  top: 1rem;
  left: 1rem;
  z-index: 1;
  display: flex;
  gap: 0.5rem;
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
