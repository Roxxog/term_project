<script setup lang="ts">
import { computed } from 'vue'

type Point = { x: number; y: number }
const props = defineProps<{
  nodes: readonly (Point & { id: string })[]
  connections: readonly { from: string; to: string }[]
  sourceId: string | null
  pointer: Point | null
}>()

const nodesById = computed(() => new Map(props.nodes.map((node) => [node.id, node])))
const lines = computed(() => props.connections.flatMap(({ from, to }) => {
  const start = nodesById.value.get(from)
  const end = nodesById.value.get(to)
  return start && end ? [{ key: start.id + ':' + end.id, start, end }] : []
}))
const source = computed(() => props.sourceId ? nodesById.value.get(props.sourceId) : undefined)
</script>

<template>
  <svg class="node-connections" width="1" height="1" aria-hidden="true">
    <line
      v-for="{ key, start, end } in lines"
      :key="key"
      :x1="start.x"
      :y1="start.y"
      :x2="end.x"
      :y2="end.y"
    />
    <line
      v-if="source && pointer"
      class="node-connections__preview"
      :x1="source.x"
      :y1="source.y"
      :x2="pointer.x"
      :y2="pointer.y"
    />
  </svg>
</template>

<style scoped>
.node-connections {
  position: absolute;
  inset: 0;
  overflow: visible;
  pointer-events: none;
  stroke: #45556a;
  stroke-width: 2;
}

.node-connections__preview {
  stroke: #245fbb;
  stroke-dasharray: 5 4;
}
</style>
