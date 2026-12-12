<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { TextBox } from '../models/TextBox'

const props = defineProps<{ textBox: TextBox; zoom: number }>()
const emit = defineEmits<{ move: [event: PointerEvent]; moveEnd: [event: PointerEvent]; moveUp: []; save: [] }>()
const input = ref<HTMLTextAreaElement | null>(null)
const isEditing = ref(false)
const isDragging = ref(false)
let dragStart: { pointerId: number; clientX: number; clientY: number; x: number; y: number } | undefined
let resizeStart: { pointerId: number; x: number; y: number; width: number; height: number } | undefined
let textSaveTimer: ReturnType<typeof setTimeout> | undefined

function flushTextSave() {
  if (textSaveTimer === undefined) return
  clearTimeout(textSaveTimer)
  textSaveTimer = undefined
  emit('save')
}

watch(() => props.textBox.text, () => {
  clearTimeout(textSaveTimer)
  textSaveTimer = setTimeout(flushTextSave, 400)
}, { flush: 'sync' })
onBeforeUnmount(flushTextSave)

watch([
  input,
  () => props.textBox.text,
  () => props.textBox.width,
  () => props.textBox.height,
], ([element]) => {
  if (!element) return
  element.style.height = '0px'
  element.style.height = `${Math.max(props.textBox.height, element.scrollHeight)}px`
  element.scrollTop = 0
}, { flush: 'post' })

async function startEditing() {
  if (isEditing.value) return
  isEditing.value = true
  await nextTick()
  input.value?.focus()
}

function finishEditing() {
  isEditing.value = false
  flushTextSave()
}

function startDrag(event: PointerEvent) {
  if (isEditing.value || event.button !== 0 || dragStart ||
    !(event.currentTarget instanceof HTMLElement)) return
  event.preventDefault()
  event.currentTarget.focus()
  event.currentTarget.setPointerCapture(event.pointerId)
  dragStart = {
    pointerId: event.pointerId,
    clientX: event.clientX,
    clientY: event.clientY,
    x: props.textBox.x,
    y: props.textBox.y,
  }
}

function drag(event: PointerEvent) {
  if (!dragStart || dragStart.pointerId !== event.pointerId) return
  const dx = event.clientX - dragStart.clientX
  const dy = event.clientY - dragStart.clientY
  if (!isDragging.value && Math.hypot(dx, dy) < 4) return
  isDragging.value = true
  props.textBox.moveTo(dragStart.x + dx / props.zoom, dragStart.y + dy / props.zoom)
  emit('move', event)
}

function stopDrag(event: PointerEvent) {
  if (!dragStart || dragStart.pointerId !== event.pointerId) return
  dragStart = undefined
  if (isDragging.value) emit('moveEnd', event)
  isDragging.value = false
}

function startResize(event: PointerEvent) {
  if (event.button !== 0 || resizeStart || !(event.currentTarget instanceof HTMLButtonElement)) return
  event.currentTarget.setPointerCapture(event.pointerId)
  resizeStart = {
    pointerId: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    width: props.textBox.width,
    height: input.value?.offsetHeight || props.textBox.height,
  }
}

function resize(event: PointerEvent) {
  if (!resizeStart || resizeStart.pointerId !== event.pointerId) return
  props.textBox.resizeTo(
    resizeStart.width + (event.clientX - resizeStart.x) / props.zoom,
    resizeStart.height + (event.clientY - resizeStart.y) / props.zoom,
  )
}

function stopResize(event: PointerEvent) {
  if (!resizeStart || resizeStart.pointerId !== event.pointerId) return
  resizeStart = undefined
  emit('save')
}

function resizeWithKeyboard(event: KeyboardEvent) {
  const changes: Record<string, [number, number]> = {
    ArrowLeft: [-8, 0], ArrowRight: [8, 0], ArrowUp: [0, -8], ArrowDown: [0, 8],
  }
  const change = changes[event.key]
  if (!change) return
  event.preventDefault()
  const [width, height] = change
  props.textBox.resizeTo(props.textBox.width + width, props.textBox.height + height)
  emit('save')
}
</script>

<template>
  <div
    class="canvas-text-box"
    :class="{ 'canvas-text-box--dragging': isDragging }"
    :style="{ left: `${textBox.x}px`, top: `${textBox.y}px`, width: `${textBox.width}px` }"
    tabindex="0"
    @dblclick="startEditing"
    @keydown.enter.self.prevent="startEditing"
    @pointerdown="startDrag"
    @pointermove="drag"
    @pointerup="stopDrag"
    @pointercancel="stopDrag"
    @lostpointercapture="stopDrag"
  >
    <textarea
      ref="input"
      v-model="textBox.text"
      :readonly="!isEditing"
      :tabindex="isEditing ? 0 : -1"
      aria-label="텍스트 상자"
      placeholder="텍스트 입력"
      @blur="finishEditing"
      @keydown.esc.stop.prevent="input?.blur()"
      @wheel.stop
    />
    <button
      type="button"
      class="resize-handle"
      aria-label="텍스트 상자 크기 조절"
      title="드래그 또는 방향키로 크기 조절"
      @dblclick.stop
      @pointerdown.stop="startResize"
      @pointermove.stop="resize"
      @pointerup.stop="stopResize"
      @pointercancel.stop="stopResize"
      @lostpointercapture.stop="stopResize"
      @keydown="resizeWithKeyboard"
    />
    <div v-if="textBox.parentId !== null" class="text-box-actions" @pointerdown.stop @dblclick.stop>
      <button class="workspace-action" type="button" @click="emit('moveUp')">상위로 이동</button>
    </div>
  </div>
</template>

<style scoped src="./workspace-action.css"></style>

<style scoped>
.canvas-text-box {
  position: absolute;
  border-radius: 0.25rem;
  outline: 1px solid #a8a29e;
  background: #fff;
  pointer-events: auto;
  touch-action: none;
}

.canvas-text-box:focus-within {
  outline-color: #245fbb;
  z-index: 1;
}

.text-box-actions {
  display: none;
  position: absolute;
  top: calc(100% + 0.375rem);
  right: 0;
}

.canvas-text-box:focus-within .text-box-actions {
  display: block;
}

textarea {
  display: block;
  box-sizing: border-box;
  width: 100%;
  padding: 0.5rem 0.5rem 1.25rem;
  border: 0;
  border-radius: inherit;
  outline: none;
  background: transparent;
  color: #292524;
  font: inherit;
  overflow: hidden;
  overflow-wrap: anywhere;
  resize: none;
  touch-action: auto;
}

textarea:read-only {
  cursor: grab;
  user-select: none;
}

.canvas-text-box--dragging,
.canvas-text-box--dragging textarea:read-only {
  cursor: grabbing;
}

.resize-handle {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 1.125rem;
  height: 1.125rem;
  padding: 0;
  border: 0;
  border-radius: 0 0 0.25rem 0;
  background: linear-gradient(135deg, transparent 60%, #78716c 60%, #78716c 67%, transparent 67%, transparent 78%, #78716c 78%, #78716c 85%, transparent 85%);
  cursor: nwse-resize;
  touch-action: none;
}
</style>
