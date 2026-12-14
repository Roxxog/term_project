import { computed, ref, watch, type Ref } from 'vue'
import { availableLinks } from '../models/nodeTree'
import { groupNodesByParent } from '../models/groupNodesByParent'
import type { Node } from '../models/Node'
import type { NodeConnection } from '../models/nodeConnectionRepository'
import { saveNode, updateNode, type NodeChanges } from '../models/nodeRepository'
import type { TextBox } from '../models/TextBox'
import { saveTextBox } from '../models/textBoxRepository'
import { loadWorkspace } from '../models/workspaceFacade'

export function useWorkspaceData(
  uid: Readonly<Ref<string | undefined>>,
  connections: Ref<NodeConnection[]>,
  resetInteractions: () => void,
) {
  const nodes = ref<Node[]>([])
  const textBoxes = ref<TextBox[]>([])
  const textBoxesLoading = ref(false)
  const textBoxesLoadFailed = ref(false)
  const nodesByParent = ref(new Map<string | null, Node[]>())
  const nodesById = computed(() => new Map(nodes.value.map((node) => [node.id, node])))
  const loading = ref(false)
  const loadFailed = ref(false)
  const writeError = ref('')
  let hiddenLinks: NodeConnection[] = []
  const deleting = new Set<string>()
  const savedNodeIds = new Set<string>()
  const pendingNodeWrites = new WeakMap<Node, Promise<boolean>>()

  watch(uid, async (owner, _previous, onCleanup) => {
    let active = true
    onCleanup(() => { active = false })
    resetInteractions()
    hiddenLinks = []
    nodes.value = []
    textBoxes.value = []
    textBoxesLoading.value = !!owner
    textBoxesLoadFailed.value = false
    nodesByParent.value.clear()
    savedNodeIds.clear()
    loadFailed.value = false
    writeError.value = ''
    loading.value = !!owner
    if (!owner) return

    const request = loadWorkspace(owner)

    void request.textBoxes.then((savedTextBoxes) => {
      if (active) textBoxes.value = savedTextBoxes
    }).catch(() => {
      if (active) textBoxesLoadFailed.value = true
    }).finally(() => {
      if (active) textBoxesLoading.value = false
    })

    try {
      const [savedNodes, savedConnections] = await request.nodesAndConnections
      if (active) {
        for (const node of savedNodes) savedNodeIds.add(node.id)
        nodes.value = savedNodes
        nodesByParent.value = groupNodesByParent(savedNodes)
        connections.value = availableLinks(savedConnections, savedNodeIds)
        hiddenLinks = savedConnections.filter(({ from, to }) => !savedNodeIds.has(from) || !savedNodeIds.has(to))
      }
    } catch {
      if (active) loadFailed.value = true
    } finally {
      if (active) loading.value = false
    }
  }, { immediate: true })

  function persistNode(node: Node, changes: NodeChanges) {
    const owner = uid.value
    if (!owner || deleting.has(node.id)) return Promise.resolve(false)
    const previous = pendingNodeWrites.get(node) ?? Promise.resolve()
    const write = previous.then(() => writeNode(owner, node, changes))
    pendingNodeWrites.set(node, write)
    void write.finally(() => {
      if (pendingNodeWrites.get(node) === write) pendingNodeWrites.delete(node)
    })
    return write
  }

  async function writeNode(owner: string, node: Node, changes: NodeChanges) {
    if (uid.value !== owner || deleting.has(node.id)) return false

    try {
      if (savedNodeIds.has(node.id)) await updateNode(owner, node.id, changes)
      else await saveNode(owner, node, changes)

      if (uid.value === owner) {
        savedNodeIds.add(node.id)
      }
      return true
    } catch {
      if (uid.value === owner) writeError.value = '노드를 저장하지 못했습니다. 네트워크와 접근 권한을 확인한 뒤 변경을 다시 시도해 주세요.'
      return false
    }
  }

  const pendingTextWrites = new Set<Promise<void>>()

  async function persistTextBox(textBox: TextBox) {
    const owner = uid.value
    if (!owner || !textBoxes.value.includes(textBox)) return
    const write = saveTextBox(owner, textBox)
    pendingTextWrites.add(write)
    try {
      await write
    } catch {
      if (uid.value === owner && textBoxes.value.includes(textBox)) {
        writeError.value = '텍스트 상자를 저장하지 못했습니다. 네트워크와 접근 권한을 확인해 주세요.'
      }
    } finally {
      pendingTextWrites.delete(write)
    }
  }

  function revealRecoveredLinks() {
    const revealed = availableLinks(hiddenLinks, savedNodeIds)
    connections.value.push(...revealed)
    hiddenLinks = hiddenLinks.filter(link => !revealed.includes(link))
  }

  function addToParentGroup(node: Node) {
    const parentId = node.getParentId()
    const siblings = nodesByParent.value.get(parentId)
    if (siblings) siblings.push(node)
    else nodesByParent.value.set(parentId, [node])
  }

  function removeFromParentGroup(node: Node) {
    const parentId = node.getParentId()
    const siblings = nodesByParent.value.get(parentId)
    const index = siblings?.indexOf(node) ?? -1
    if (!siblings || index === -1) return
    siblings.splice(index, 1)
    if (!siblings.length) nodesByParent.value.delete(parentId)
  }

  return {
    nodes, textBoxes, nodesByParent, nodesById, loading, loadFailed, textBoxesLoading,
    textBoxesLoadFailed, writeError, deleting, savedNodeIds, pendingNodeWrites,
    revealRecoveredLinks, pendingTextWrites, persistNode, persistTextBox, addToParentGroup, removeFromParentGroup,
  }
}
