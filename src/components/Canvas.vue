<script setup lang="ts">
defineOptions({ name: 'WorkspaceCanvas' })
</script>

<template>
  <div class="canvas-viewport">
    <span class="canvas-label">Canvas</span>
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

</style>
