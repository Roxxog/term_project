<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import type { TextBox } from '../models/TextBox'

const props = defineProps<{ textBox: TextBox; zoom: number }>()
const emit = defineEmits<{ move: [event: PointerEvent]; moveEnd: [event: PointerEvent]; moveUp: []; delete: []; save: [] }>()
const input = ref<HTMLTextAreaElement | null>(null)

type TextBoxState = {
  kind: 'idle' | 'editing' | 'dragging' | 'resizing'
  edit?: () => void
  blur?: () => void
  startDrag?: (event: PointerEvent) => void
  startResize?: (event: PointerEvent) => void
  pointerMove?: (event: PointerEvent) => void
  pointerEnd?: (event: PointerEvent) => void
  resizeWithKeyboard?: (event: KeyboardEvent) => void
}

const idleState: TextBoxState = {
  kind: 'idle',
  edit: startEditing,
  startDrag,
  startResize,
  resizeWithKeyboard,
}
const editingState: TextBoxState = { kind: 'editing', blur: finishEditing, startResize }
const state = shallowRef<TextBoxState>(idleState)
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
  state.value = editingState
  await nextTick()
  if (state.value === editingState) input.value?.focus()
}

function finishEditing() {
  state.value = idleState
  flushTextSave()
}

function startDrag(event: PointerEvent) {
  if (event.button !== 0 || !(event.currentTarget instanceof HTMLElement)) return
  event.preventDefault()
  event.currentTarget.focus()
  event.currentTarget.setPointerCapture(event.pointerId)
  const { pointerId, clientX, clientY } = event
  const { x, y } = props.textBox
  let moved = false
  state.value = {
    kind: 'dragging',
    pointerMove(moveEvent) {
      if (moveEvent.pointerId !== pointerId) return
      const dx = moveEvent.clientX - clientX
      const dy = moveEvent.clientY - clientY
      if (!moved && Math.hypot(dx, dy) < 4) return
      moved = true
      props.textBox.moveTo(x + dx / props.zoom, y + dy / props.zoom)
      emit('move', moveEvent)
    },
    pointerEnd(endEvent) {
      if (endEvent.pointerId !== pointerId) return
      state.value = idleState
      if (moved) emit('moveEnd', endEvent)
    },
  }
}

function startResize(event: PointerEvent) {
  if (event.button !== 0 || !(event.currentTarget instanceof HTMLButtonElement)) return
  event.currentTarget.setPointerCapture(event.pointerId)
  const { pointerId, clientX, clientY } = event
  const width = props.textBox.width
  const height = input.value?.offsetHeight || props.textBox.height
  state.value = {
    kind: 'resizing',
    pointerMove(moveEvent) {
      if (moveEvent.pointerId !== pointerId) return
      props.textBox.resizeTo(
        width + (moveEvent.clientX - clientX) / props.zoom,
        height + (moveEvent.clientY - clientY) / props.zoom,
      )
    },
    pointerEnd(endEvent) {
      if (endEvent.pointerId !== pointerId) return
      state.value = idleState
      emit('save')
    },
  }
  flushTextSave()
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
    :class="{ 'canvas-text-box--dragging': state.kind === 'dragging' }"
    :style="{ left: `${textBox.x}px`, top: `${textBox.y}px`, width: `${textBox.width}px` }"
    tabindex="0"
    @dblclick="state.edit?.()"
    @keydown.enter.self.prevent="state.edit?.()"
    @pointerdown="state.startDrag?.($event)"
    @pointermove="state.pointerMove?.($event)"
    @pointerup="state.pointerEnd?.($event)"
    @pointercancel="state.pointerEnd?.($event)"
    @lostpointercapture="state.pointerEnd?.($event)"
  >
    <textarea
      ref="input"
      v-model="textBox.text"
      :readonly="state.kind !== 'editing'"
      :tabindex="state.kind === 'editing' ? 0 : -1"
      aria-label="텍스트 상자"
      placeholder="텍스트 입력"
      @blur="state.blur?.()"
      @keydown.esc.stop.prevent="input?.blur()"
      @wheel.stop
    />
    <button
      type="button"
      class="resize-handle"
      aria-label="텍스트 상자 크기 조절"
      title="드래그 또는 방향키로 크기 조절"
      @dblclick.stop
      @pointerdown.stop="state.startResize?.($event)"
      @pointermove.stop="state.pointerMove?.($event)"
      @pointerup.stop="state.pointerEnd?.($event)"
      @pointercancel.stop="state.pointerEnd?.($event)"
      @lostpointercapture.stop="state.pointerEnd?.($event)"
      @keydown="state.resizeWithKeyboard?.($event)"
    />
    <div class="text-box-actions" @pointerdown.stop @dblclick.stop>
      <button v-if="textBox.parentId !== null" class="workspace-action" type="button" @click="emit('moveUp')">상위로 이동</button>
      <button class="workspace-action" type="button" aria-label="텍스트 상자 삭제" @click="flushTextSave(); emit('delete')">삭제</button>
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
  display: flex;
  gap: 0.375rem;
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
