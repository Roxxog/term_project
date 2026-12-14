<script setup lang="ts">
import { computed, ref } from 'vue'
import Canvas from './Canvas.vue'
import { useWorkspaceInteractions } from '../composables/useWorkspaceInteractions'

defineOptions({ name: 'NodeWorkspace' })

const workspace = ref<HTMLElement | null>(null)
const canvasView = ref<InstanceType<typeof Canvas> | null>(null)
const canvas = computed(() => canvasView.value?.element ?? null)
const {
  treeBusy, orphanParents, recoverOrphans,
  visibleNodes, visibleTextBoxes, connections, sourceId, selectedConnection, connectionPointer,
  connectionTargetIds, connectionWrite, selectedNodeId, dropTargetId, reparenting, viewX, viewY, zoom,
  isPanning, isNodeDetail, missingNode, parentTitle, loading, loadFailed, writeError, textBoxesLoadFailed,
  canAddCanvasItem, canAddTextBox, canUndo, startPan, updateConnectionPointer, pan, stopPan,
  handleWorkspaceClick, zoomAtCenter, fitNodes, openParent, addNode, addTextBox, undoLastNodeChange,
  saveConnectionDescription, selectConnection, deleteConnection, selectNode, startConnection,
  connectNode, openNode, moveNodeUp, executeDeleteNode, updateDraftTitle, editTitle, confirmTitle,
  changeColor, changeTitleColor, moveNode, finishNodeMove, trackTextBoxDrop, finishTextBoxMove,
  moveTextBoxUp, persistTextBox, deleteTextBox,
} = useWorkspaceInteractions(workspace, canvas)
</script>

<template>
  <main v-if="missingNode" class="workspace missing-node">
    <div>
      <h1 role="alert">노드를 찾을 수 없습니다.</h1>
      <p>삭제된 노드이거나 현재 계정으로 열 수 없는 링크입니다.</p>
      <button type="button" @click="openParent">홈으로 돌아가기</button>
    </div>
  </main>
  <main
    v-else
    ref="workspace"
    :inert="treeBusy"
    class="workspace"
    :class="{ 'workspace--panning': isPanning, 'workspace--connecting': sourceId }"
    aria-label="학습 작업 공간"
    @pointerdown.self="startPan"
    @pointermove="sourceId ? updateConnectionPointer($event) : pan($event)"
    @click.self="handleWorkspaceClick"
    @pointerup="stopPan"
    @pointercancel="stopPan"
    @lostpointercapture="stopPan"
    @wheel.prevent="zoomAtCenter"
  >
    <span class="canvas-label">Canvas</span>
    <div class="workspace-tools">
      <button v-if="isNodeDetail && !loading" type="button" @click="openParent">
        ← {{ parentTitle }}
      </button>
      <button type="button" :disabled="!canAddCanvasItem" @click="addNode">노드 추가</button>
      <button type="button" :disabled="!visibleNodes.length" @click="fitNodes">모든 노드 보기</button>
      <button
        type="button"
        :disabled="!canUndo"
        @click="undoLastNodeChange"
      >실행 취소</button>
      <button v-if="!isNodeDetail && orphanParents.length" type="button" @click="recoverOrphans">
        부모 없는 항목 복구 ({{ orphanParents.length }}그룹)
      </button>
      <button type="button" :disabled="!canAddTextBox" @click="addTextBox">텍스트 추가</button>
    </div>
    <Canvas
      ref="canvasView"
      :visible-nodes="visibleNodes"
      :visible-text-boxes="visibleTextBoxes"
      :connections="connections"
      :selected-connection="selectedConnection"
      :source-id="sourceId"
      :connection-pointer="connectionPointer"
      :connection-target-ids="connectionTargetIds"
      :connection-busy="connectionWrite !== null"
      :selected-node-id="selectedNodeId"
      :drop-target-id="dropTargetId"
      :move-disabled="reparenting !== null"
      :view-x="viewX"
      :view-y="viewY"
      :zoom="zoom"
      :save-connection-description="saveConnectionDescription"
      @select-connection="selectConnection"
      @delete-connection="deleteConnection"
      @select-node="selectNode"
      @start-connection="startConnection"
      @connect-node="connectNode"
      @open-node="openNode"
      @move-node-up="moveNodeUp"
      @delete-node="executeDeleteNode"
      @update-draft-title="updateDraftTitle"
      @edit-title="editTitle"
      @confirm-title="confirmTitle"
      @change-color="changeColor"
      @change-title-color="changeTitleColor"
      @move-node="moveNode"
      @finish-node-move="finishNodeMove"
      @track-text-box-drop="trackTextBoxDrop"
      @finish-text-box-move="finishTextBoxMove"
      @move-text-box-up="moveTextBoxUp"
      @delete-text-box="deleteTextBox"
      @persist-text-box="persistTextBox"
    />
  </main>
  <!-- 기존 설명 화면은 텍스트 객체 기능을 추가할 때까지 숨깁니다. -->
  <!-- <RouterView /> -->
  <p v-if="treeBusy" class="storage-status" role="status">변경사항을 처리하고 있습니다…</p>
  <p v-else-if="loadFailed" class="storage-status" role="alert">노드와 연결선을 불러오지 못했습니다. 설정을 확인하고 새로고침해 주세요.</p>
  <div v-else-if="writeError" class="storage-status" role="alert">
    {{ writeError }} <button type="button" @click="writeError = ''">닫기</button>
  </div>
  <p v-else-if="textBoxesLoadFailed" class="storage-status" role="alert">
    텍스트 상자를 불러오지 못했습니다. Firestore 접근 규칙을 확인하고 새로고침해 주세요.
  </p>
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

.missing-node {
  display: grid;
  place-items: center;
  padding: 1rem;
  text-align: center;
  cursor: auto;
  touch-action: auto;
  overflow: auto;
}

.missing-node h1 {
  font-size: 1.25rem;
}

.workspace--panning {
  cursor: grabbing;
}

.workspace--connecting {
  cursor: crosshair;
}

.canvas-label {
  position: absolute;
  top: 0.125rem;
  left: 1rem;
  font-size: 0.75rem;
  line-height: 1;
  color: #475569;
  pointer-events: none;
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
