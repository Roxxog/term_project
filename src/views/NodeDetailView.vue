<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import type { Node } from '../models/Node'

const props = defineProps<{
  node?: Node
  ownerId?: string
  saveDescription: (node: Node, description: string) => Promise<boolean>
}>()

const draftKey = props.ownerId && props.node
  ? `node-description:${props.ownerId}:${props.node.id}`
  : undefined
const description = ref(readDraft() ?? props.node?.description ?? '')
let saveTimer: ReturnType<typeof setTimeout> | undefined
let saving: string | undefined
let saveRequest = 0

function readDraft() {
  try {
    return draftKey ? localStorage.getItem(draftKey) : null
  } catch {
    return null
  }
}

function saveDraft(value: string | null) {
  if (!draftKey) return

  try {
    if (value === null) localStorage.removeItem(draftKey)
    else localStorage.setItem(draftKey, value)
  } catch {
    // Firestore can still save when browser storage is unavailable.
  }
}

async function saveDescriptionIfChanged() {
  clearTimeout(saveTimer)
  const node = props.node
  const value = description.value
  if (!node || value === saving) return
  if (saving === undefined && value === node.description) {
    if (readDraft() === value) saveDraft(null)
    return
  }

  saving = value
  const request = ++saveRequest
  const saved = await props.saveDescription(node, value)
  if (request !== saveRequest) return

  saving = undefined
  if (saved && readDraft() === value) saveDraft(null)
}

function queueSave() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => void saveDescriptionIfChanged(), 700)
}

watch(description, (value) => {
  saveDraft(value)
  queueSave()
}, { flush: 'sync' })

if (readDraft() !== null) queueSave()

onBeforeRouteLeave(() => { void saveDescriptionIfChanged() })
onBeforeRouteUpdate((to, from) => {
  if (to.params.nodeId !== from.params.nodeId) void saveDescriptionIfChanged()
})
onBeforeUnmount(() => clearTimeout(saveTimer))
</script>

<template>
  <main class="node-detail">
    <RouterLink to="/">작업 공간으로 돌아가기</RouterLink>
    <template v-if="node">
      <h1>{{ node.title || '제목 없는 개념' }}</h1>
      <label for="node-description">개념 설명</label>
      <textarea id="node-description" v-model="description" rows="12" />
    </template>
    <p v-else>현재 작업 공간에서 이 노드를 찾을 수 없습니다.</p>
  </main>
</template>

<style scoped>
.node-detail {
  max-width: 48rem;
  margin: 2rem auto;
  padding: 0 1rem;
}

.node-detail h1 {
  overflow-wrap: anywhere;
}

.node-detail label {
  display: block;
  margin-bottom: 0.5rem;
}

.node-detail textarea {
  box-sizing: border-box;
  width: 100%;
  padding: 0.75rem;
  font: inherit;
  resize: vertical;
}
</style>
