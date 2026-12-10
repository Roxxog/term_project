<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { NodeConnection } from '../models/nodeConnectionRepository'

type Point = { x: number; y: number }
const props = defineProps<{
  nodes: readonly (Point & { id: string; title: string })[]
  connections: readonly NodeConnection[]
  selected: NodeConnection | null
  sourceId: string | null
  pointer: Point | null
  busy: boolean
  saveDescription: (description: string) => Promise<boolean>
}>()
const emit = defineEmits<{
  select: [connection: NodeConnection]
  remove: []
}>()

const nodesById = computed(() => new Map(props.nodes.map((node) => [node.id, node])))
const lines = computed(() => props.connections.flatMap((connection) => {
  const start = nodesById.value.get(connection.from)
  const end = nodesById.value.get(connection.to)
  return start && end ? [{ key: start.id + ':' + end.id, connection, start, end }] : []
}))
const source = computed(() => props.sourceId ? nodesById.value.get(props.sourceId) : undefined)
const selectedLine = computed(() => lines.value.find(({ connection }) => connection === props.selected))
const editing = ref(false)
const draft = ref('')
const descriptionInput = ref<HTMLInputElement | null>(null)

watch(() => props.selected, () => { editing.value = false })
watch(descriptionInput, (input) => input?.focus(), { flush: 'post' })

function startEditing() {
  draft.value = props.selected?.description ?? ''
  editing.value = true
}

async function saveDescription() {
  const selected = props.selected
  if (await props.saveDescription(draft.value) && props.selected === selected) editing.value = false
}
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
        :aria-description="connection.description || undefined"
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
      <text
        v-if="connection.description"
        class="connection-description"
        :x="(start.x + end.x) / 2"
        :y="(start.y + end.y) / 2 - 8"
        aria-hidden="true"
      >{{ connection.description }}</text>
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
  <div
    v-if="selectedLine"
    class="connection-actions"
    :style="{
      left: `${(selectedLine.start.x + selectedLine.end.x) / 2}px`,
      top: `${(selectedLine.start.y + selectedLine.end.y) / 2}px`,
    }"
    @pointerdown.stop
    @click.stop
  >
    <form v-if="editing" class="connection-description-form" @submit.prevent="saveDescription"
      @keydown.esc.stop.prevent="editing = false">
      <input ref="descriptionInput" v-model="draft" type="text" maxlength="60" :disabled="busy"
        aria-label="연결 설명" placeholder="연결 설명" />
      <button class="workspace-action" type="submit" :disabled="busy">저장</button>
      <button class="workspace-action" type="button" @click="editing = false">취소</button>
    </form>
    <template v-else>
      <button class="workspace-action" type="button" :disabled="busy" @click="startEditing">설명</button>
      <button class="workspace-action connection-action" type="button" :disabled="busy" @click="emit('remove')">
        연결 삭제
      </button>
    </template>
  </div>
</template>

<style scoped src="./workspace-action.css"></style>

<style scoped>
.connection-actions {
  position: absolute;
  z-index: 2;
  transform: translate(-50%, 0.375rem);
  pointer-events: auto;
}

.connection-actions,
.connection-description-form {
  display: flex;
  gap: 0.375rem;
}

.connection-description {
  fill: #27364a;
  fill-opacity: 0.82;
  stroke: #f8f9fa;
  stroke-width: 3px;
  stroke-linejoin: round;
  paint-order: stroke;
  text-anchor: middle;
  font-size: 0.875rem;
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
