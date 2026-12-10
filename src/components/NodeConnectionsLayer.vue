<script setup lang="ts">
import { computed } from 'vue'
import type { NodeConnection } from '../composables/useNodeConnections'

type Point = { x: number; y: number }
const props = defineProps<{
  nodes: readonly (Point & { id: string; title: string })[]
  connections: readonly NodeConnection[]
  selected: NodeConnection | null
  sourceId: string | null
  pointer: Point | null
}>()
const emit = defineEmits<{ select: [connection: NodeConnection]; remove: [] }>()

const nodesById = computed(() => new Map(props.nodes.map((node) => [node.id, node])))
const lines = computed(() => props.connections.flatMap((connection) => {
  const start = nodesById.value.get(connection.from)
  const end = nodesById.value.get(connection.to)
  return start && end ? [{ key: start.id + ':' + end.id, connection, start, end }] : []
}))
const source = computed(() => props.sourceId ? nodesById.value.get(props.sourceId) : undefined)
const selectedLine = computed(() => lines.value.find(({ connection }) => connection === props.selected))
</script>

<template>
  <svg class="node-connections" width="1" height="1">
    <g v-for="{ key, connection, start, end } in lines" :key="key">
      <path
        v-if="!sourceId"
        class="node-connections__hit"
        :d="`M ${start.x} ${start.y} L ${end.x} ${end.y}`"
        role="button"
        tabindex="0"
        :aria-label="`${start.title || '제목 없는 노드'} ↔ ${end.title || '제목 없는 노드'} 연결선`"
        :aria-pressed="selected === connection"
        @click="emit('select', connection)"
        @keydown.enter.prevent="emit('select', connection)"
        @keydown.space.prevent="emit('select', connection)"
      />
      <line
        :class="{ 'node-connections__selected': selected === connection }"
        :x1="start.x"
        :y1="start.y"
        :x2="end.x"
        :y2="end.y"
        aria-hidden="true"
      />
    </g>
    <line
      v-if="source && pointer"
      class="node-connections__preview"
      aria-hidden="true"
      :x1="source.x"
      :y1="source.y"
      :x2="pointer.x"
      :y2="pointer.y"
    />
  </svg>
  <button
    v-if="selectedLine"
    type="button"
    class="workspace-action connection-action"
    :style="{
      left: `${(selectedLine.start.x + selectedLine.end.x) / 2}px`,
      top: `${(selectedLine.start.y + selectedLine.end.y) / 2}px`,
    }"
    @pointerdown.stop
    @click.stop="emit('remove')"
  >
    연결 삭제
  </button>
</template>

<style scoped src="./workspace-action.css"></style>

<style scoped>
.connection-action {
  position: absolute;
  z-index: 2;
  transform: translate(-50%, 0.375rem);
  pointer-events: auto;
}

.node-connections {
  position: absolute;
  inset: 0;
  overflow: visible;
  pointer-events: none;
  stroke: #45556a;
  stroke-width: 2;
}

.node-connections__hit {
  fill: none;
  stroke: transparent;
  stroke-width: 16;
  vector-effect: non-scaling-stroke;
  pointer-events: stroke;
  cursor: pointer;
}

.node-connections__hit:focus {
  outline: none;
}

.node-connections__hit:is(:hover, :focus-visible) + line,
.node-connections__selected {
  stroke: #245fbb;
  stroke-width: 3;
}

.node-connections__preview {
  stroke: #245fbb;
  stroke-dasharray: 5 4;
}
</style>
