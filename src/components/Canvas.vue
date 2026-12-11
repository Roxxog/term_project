<script setup lang="ts">
defineOptions({ name: 'WorkspaceCanvas' })

defineProps<{ addDisabled: boolean; fitDisabled: boolean }>()
const emit = defineEmits<{ addNode: []; fitNodes: [] }>()
</script>

<template>
  <div class="canvas-viewport">
    <span class="canvas-label">Canvas</span>
    <div class="workspace-tools">
      <button type="button" :disabled="addDisabled" @click="emit('addNode')">노드 추가</button>
      <button type="button" :disabled="fitDisabled" @click="emit('fitNodes')">모든 노드 보기</button>
    </div>
  </div>
</template>

<style scoped>
.canvas-viewport {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.canvas-label {
  position: absolute;
  top: 0.125rem;
  left: 1rem;
  font-size: 0.75rem;
  line-height: 1;
  color: #475569;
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

</style>
