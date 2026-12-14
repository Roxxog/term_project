<script setup lang="ts">
import { ref } from 'vue'
import BoxNode from './BoxNode.vue'
import NodeConnectionsLayer from './NodeConnectionsLayer.vue'
import TextBoxView from './TextBox.vue'
import type { Node, NodeColor, NodeTitleColor } from '../models/Node'
import type { NodeConnection } from '../models/nodeConnectionRepository'
import type { TextBox } from '../models/TextBox'

type Point = { x: number; y: number }

defineProps<{
  visibleNodes: readonly Node[]
  visibleTextBoxes: readonly TextBox[]
  connections: readonly NodeConnection[]
  selectedConnection: NodeConnection | null
  sourceId: string | null
  connectionPointer: Point | null
  connectionTargetIds: ReadonlySet<string>
  connectionBusy: boolean
  selectedNodeId: string | null
  dropTargetId: string | null
  moveDisabled: boolean
  viewX: number
  viewY: number
  zoom: number
  saveConnectionDescription: (description: string) => Promise<boolean>
}>()
const emit = defineEmits<{
  selectConnection: [connection: NodeConnection]
  deleteConnection: []
  selectNode: [node: Node]
  startConnection: [node: Node, event: MouseEvent]
  connectNode: [node: Node]
  openNode: [node: Node]
  moveNodeUp: [node: Node]
  deleteNode: [id: string]
  updateDraftTitle: [node: Node, title: string]
  editTitle: [node: Node]
  confirmTitle: [node: Node]
  changeColor: [node: Node, color: NodeColor]
  changeTitleColor: [node: Node, color: NodeTitleColor]
  moveNode: [node: Node, x: number, y: number, event: PointerEvent]
  finishNodeMove: [node: Node, event: PointerEvent, origin: Point]
  trackTextBoxDrop: [event: PointerEvent]
  finishTextBoxMove: [textBox: TextBox, event: PointerEvent]
  moveTextBoxUp: [textBox: TextBox]
  deleteTextBox: [textBox: TextBox]
  persistTextBox: [textBox: TextBox]
}>()

const element = ref<HTMLElement | null>(null)
defineExpose({ element })
</script>

<template>
  <div
    ref="element"
    class="canvas"
    :style="{ transform: `translate(${viewX}px, ${viewY}px) scale(${zoom})` }"
  >
    <NodeConnectionsLayer
      :nodes="visibleNodes"
      :connections="connections"
      :selected="selectedConnection"
      :source-id="sourceId"
      :pointer="connectionPointer"
      :busy="connectionBusy"
      :save-description="saveConnectionDescription"
      @select="emit('selectConnection', $event)"
      @remove="emit('deleteConnection')"
    />
    <BoxNode
      v-for="node in visibleNodes"
      :key="node.id"
      :node="node"
      :data-node-id="node.id"
      :data-drop-target="dropTargetId === node.id ? '' : undefined"
      :zoom="zoom"
      :move-disabled="moveDisabled"
      :selected="selectedNodeId === node.id"
      :connecting="sourceId !== null"
      :connection-source="sourceId === node.id"
      :connection-target="connectionTargetIds.has(node.id)"
      @select="emit('selectNode', node)"
      @start-connection="emit('startConnection', node, $event)"
      @connect="emit('connectNode', node)"
      @open="emit('openNode', node)"
      @move-up="emit('moveNodeUp', node)"
      @delete="emit('deleteNode', node.id)"
      @update:draft-title="emit('updateDraftTitle', node, $event)"
      @edit-title="emit('editTitle', node)"
      @confirm-title="emit('confirmTitle', node)"
      @change-color="emit('changeColor', node, $event)"
      @change-title-color="emit('changeTitleColor', node, $event)"
      @move="(x, y, event) => emit('moveNode', node, x, y, event)"
      @move-end="(event, origin) => emit('finishNodeMove', node, event, origin)"
    />
    <TextBoxView
      v-for="textBox in visibleTextBoxes"
      :key="textBox.id"
      :text-box="textBox"
      :zoom="zoom"
      @move="emit('trackTextBoxDrop', $event)"
      @move-end="emit('finishTextBoxMove', textBox, $event)"
      @move-up="emit('moveTextBoxUp', textBox)"
      @delete="emit('deleteTextBox', textBox)"
      @save="emit('persistTextBox', textBox)"
    />
  </div>
</template>

<style scoped>
.canvas {
  position: absolute;
  top: 50%;
  left: 50%;
  transform-origin: 0 0;
  pointer-events: none;
}
</style>
