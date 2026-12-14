import { flushPromises, mount } from '@vue/test-utils'
import { deleteTree } from '../models/treeRepository'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useRoute, useRouter } from 'vue-router'
import { Node } from '../models/Node'
import * as grouping from '../models/groupNodesByParent'
import { createNode, moveNodesBetweenGroups, saveNode, updateNode } from '../models/nodeRepository'
import HomeView from '../views/HomeView.vue'
import { currentUser } from '../auth'
import { loadConnections, saveConnection, updateConnectionDescription, removeConnection } from '../models/nodeConnectionRepository'

const restoreTree = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../models/treeRepository', () => ({ deleteTree: vi.fn(async () => restoreTree) }))
beforeEach(() => { vi.spyOn(window, 'confirm').mockReturnValue(true) })
afterEach(() => { vi.restoreAllMocks() })

vi.mock('../auth', async () => {
  const { ref } = await import('vue')
  return { currentUser: ref({ uid: 'owner' }) }
})
vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  const route = reactive({ name: 'home', params: {} })
  const push = vi.fn()
  return { useRoute: () => route, useRouter: () => ({ push }) }
})
vi.mock('../models/nodeRepository', () => ({
  loadNodes: async () => [
    new Node('a'), new Node('b'), new Node('c'), new Node('child', 'a'), new Node('grandchild', 'child'),
    new Node('peer', 'child'),
  ].map((node, index) => {
    const id = node.id
    node.draftTitle = id
    node.confirmTitle()
    node.moveTo(index * 100, index === 2 ? 100 : 0)
    return node
  }),
  createNode: vi.fn(),
  moveNodesBetweenGroups: vi.fn(async () => {}),

  saveNode: vi.fn(),
  updateNode: vi.fn(),
}))
vi.mock('../models/nodeConnectionRepository', () => ({
  loadConnections: vi.fn(async () => []),
  saveConnection: vi.fn(async (_uid, connection) => connection),
  updateConnectionDescription: vi.fn(async () => {}),
  removeConnection: vi.fn(async () => {}),
}))
vi.mock('../models/textBoxRepository', () => ({
  loadTextBoxes: async () => [],
}))

it('confirms all descendants before deletion and restores the nested canvas', async () => {
  const wrapper = mount(HomeView)
  const route = useRoute()
  const action = () => wrapper.get('[aria-label="노드 삭제"]').trigger('click')
  try {
    await flushPromises()
    await wrapper.get('[data-node-id="a"]').trigger('keydown', { key: 'Enter' })
    vi.mocked(window.confirm).mockReturnValueOnce(false)
    vi.mocked(deleteTree).mockClear()
    await action()
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('노드 4개'))
    expect(deleteTree).not.toHaveBeenCalled()
    await action()
    await flushPromises()
    expect(wrapper.find('[data-node-id="a"]').exists()).toBe(false)
    expect(wrapper.find('[data-node-id="b"]').exists()).toBe(true)
    await wrapper.findAll('button').find(button => button.text() === '실행 취소')!.trigger('click')
    await flushPromises()
    Object.assign(route, { name: 'node-detail', params: { nodeId: 'child' } })
    await flushPromises()
    expect(wrapper.find('[data-node-id="grandchild"]').exists()).toBe(true)
    expect(wrapper.find('[data-node-id="peer"]').exists()).toBe(true)
  } finally {
    wrapper.unmount()
    Object.assign(route, { name: 'home', params: {} })
  }
})

it('clears the node selection when the workspace background is clicked', async () => {
  const wrapper = mount(HomeView)

  try {
    await flushPromises()
    const node = wrapper.get('[aria-label="a"]')
    await node.trigger('keydown', { key: 'Enter' })
    expect(node.classes()).toContain('box-node--selected')

    await wrapper.get('.workspace').trigger('click')
    expect(node.classes()).not.toContain('box-node--selected')
  } finally {
    wrapper.unmount()
  }
})

it('adds and removes a node without regrouping the loaded nodes', async () => {
  const groupNodes = vi.spyOn(grouping, 'groupNodesByParent')
  const node = new Node('new-node')
  node.draftTitle = 'new-node'
  node.confirmTitle()
  vi.mocked(createNode).mockReturnValueOnce(node)
  const wrapper = mount(HomeView)

  try {
    await flushPromises()
    expect(groupNodes).toHaveBeenCalledTimes(1)

    await wrapper.get('.workspace-tools button:first-child').trigger('click')
    const added = wrapper.get('[aria-label="new-node"]')
    expect(wrapper.findAll('.box-node')).toHaveLength(4)
    expect(groupNodes).toHaveBeenCalledTimes(1)

    await added.trigger('keydown', { key: 'Enter' })
    await wrapper.get('[aria-label="노드 삭제"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[aria-label="new-node"]').exists()).toBe(false)
    expect(wrapper.findAll('.box-node')).toHaveLength(3)
    expect(groupNodes).toHaveBeenCalledTimes(1)
  } finally {
    wrapper.unmount()
    groupNodes.mockRestore()
  }
})

it('undoes a node creation and restores a deleted node with its original data', async () => {
  const wrapper = mount(HomeView)
  const undo = () => wrapper.findAll<HTMLButtonElement>('.workspace-tools button')
    .find((button) => button.text() === '실행 취소')!

  try {
    await flushPromises()
    expect(undo().element.disabled).toBe(true)
    vi.mocked(createNode).mockReturnValueOnce(new Node('undo-created'))
    await wrapper.get('.workspace-tools button:first-child').trigger('click')
    expect(undo().element.disabled).toBe(false)
    await undo().trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-node-id="undo-created"]').exists()).toBe(false)
    expect(undo().element.disabled).toBe(true)

    await wrapper.get('[data-node-id="b"]').trigger('keydown', { key: 'Enter' })
    await wrapper.get('[aria-label="노드 삭제"]').trigger('click')
    await flushPromises()
    expect(window.confirm).not.toHaveBeenCalled()
    expect(deleteTree).toHaveBeenLastCalledWith('owner', expect.objectContaining({ ids: new Set(['b']) }), new Set(['b']))
    expect(wrapper.find('[data-node-id="b"]').exists()).toBe(false)
    await undo().trigger('click')
    await flushPromises()
    expect(restoreTree).toHaveBeenCalled()
    expect(wrapper.get<HTMLElement>('[data-node-id="b"]').element.style.left).toBe('100px')
    expect(undo().element.disabled).toBe(true)
  } finally {
    wrapper.unmount()
  }
})

it('creates and saves a node under the currently open parent', async () => {
  const route = useRoute()
  Object.assign(route, { name: 'node-detail', params: { nodeId: 'a' } })
  vi.mocked(createNode).mockImplementationOnce((_uid, parentId) => new Node('new-child', parentId))
  const wrapper = mount(HomeView)

  try {
    await flushPromises()
    const addButton = wrapper.get<HTMLButtonElement>('.workspace-tools button:nth-child(2)')
    expect(addButton.element.disabled).toBe(false)
    await addButton.trigger('click')
    expect(createNode).toHaveBeenLastCalledWith('owner', 'a')

    await wrapper.get('.box-node input').setValue('새 하위 노드')
    await wrapper.get('.box-node form').trigger('submit')
    await flushPromises()
    expect(saveNode).toHaveBeenLastCalledWith(
      'owner', expect.objectContaining({ id: 'new-child', parentId: 'a' }), { title: '새 하위 노드' },
    )
    expect(wrapper.find('[aria-label="새 하위 노드"]').exists()).toBe(true)

    Object.assign(route, { name: 'home', params: {} })
    await flushPromises()
    expect(wrapper.find('[aria-label="새 하위 노드"]').exists()).toBe(false)
  } finally {
    wrapper.unmount()
    Object.assign(route, { name: 'home', params: {} })
  }
})

it('moves directly connected nodes together and leaves the drop target in place', async () => {
  const route = useRoute()
  vi.mocked(loadConnections).mockResolvedValueOnce([{ from: 'c', to: 'a' }, { from: 'a', to: 'b' }])
  const wrapper = mount(HomeView)
  const originalHitTest = Object.getOwnPropertyDescriptor(document, 'elementsFromPoint')
  const elementsFromPoint = vi.fn()
  Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: elementsFromPoint })

  try {
    await flushPromises()
    const source = wrapper.get<HTMLElement>('[data-node-id="a"]')
    const target = wrapper.get<HTMLElement>('[data-node-id="b"]')
    const lower = wrapper.get<HTMLElement>('[data-node-id="c"]')
    Object.defineProperty(source.element, 'setPointerCapture', { value: vi.fn() })
    vi.spyOn(target.element, 'getBoundingClientRect').mockReturnValue(new DOMRect(90, 0, 60, 60))
    vi.spyOn(lower.element, 'getBoundingClientRect').mockReturnValue(new DOMRect(90, 0, 60, 60))
    elementsFromPoint.mockReturnValue([source.element, target.get('span').element, lower.element])

    await source.trigger('pointerdown', { button: 0, pointerId: 1, clientX: 0, clientY: 10 })
    await source.trigger('pointermove', { pointerId: 1, clientX: 100, clientY: 20 })
    expect(elementsFromPoint).toHaveBeenLastCalledWith(100, 20)
    expect(wrapper.get('[data-drop-target]').element).toBe(target.element)

    elementsFromPoint.mockReturnValue([source.element])
    await source.trigger('pointermove', { pointerId: 1, clientX: 200, clientY: 20 })
    expect(wrapper.find('[data-drop-target]').exists()).toBe(false)
    await source.trigger('pointerup', { pointerId: 1, clientX: 200, clientY: 20 })
    expect(updateNode).toHaveBeenLastCalledWith('owner', 'a', { x: 200, y: 10 })

    await source.trigger('pointerdown', { button: 0, pointerId: 1, clientX: 200, clientY: 20 })
    elementsFromPoint.mockReturnValue([source.element, target.element])
    await source.trigger('pointermove', { pointerId: 1, clientX: 120, clientY: 20 })
    expect(wrapper.get('[data-drop-target]').element).toBe(target.element)
    vi.mocked(moveNodesBetweenGroups).mockRejectedValueOnce(new Error('Could not save move'))
    await source.trigger('pointerup', { pointerId: 1, clientX: 120, clientY: 20 })
    await flushPromises()
    expect(source.element.style.left).toBe('200px')
    expect(wrapper.find('[data-node-id="c"]').exists()).toBe(true)
    expect(wrapper.get('[role="alert"]').text()).toContain('노드를 이동하지 못했습니다')

    await source.trigger('pointerdown', { button: 0, pointerId: 1, clientX: 200, clientY: 20 })
    await source.trigger('pointermove', { pointerId: 1, clientX: 120, clientY: 20 })
    await source.trigger('pointerup', { pointerId: 1, clientX: 120, clientY: 20 })
    await flushPromises()
    expect(wrapper.find('[data-drop-target]').exists()).toBe(false)
    expect(moveNodesBetweenGroups).toHaveBeenLastCalledWith('owner', [
      { id: 'a', x: 0, y: 0 }, { id: 'c', x: 0, y: 90 },
    ], 'b', null, 'b')
    expect(wrapper.find('[data-node-id="a"]').exists()).toBe(false)
    expect(wrapper.find('[data-node-id="c"]').exists()).toBe(false)
    expect(wrapper.find('[data-node-id="b"]').exists()).toBe(true)

    Object.assign(route, { name: 'node-detail', params: { nodeId: 'b' } })
    await flushPromises()
    expect(wrapper.find('[data-node-id="a"]').exists()).toBe(true)
    expect(wrapper.find('[data-node-id="c"]').exists()).toBe(true)
    expect(wrapper.find('[aria-label="c ↔ a 연결선"]').exists()).toBe(true)

    const undo = wrapper.findAll<HTMLButtonElement>('.workspace-tools button')
      .find((button) => button.text() === '실행 취소')
    expect(undo?.element.disabled).toBe(true)
  } finally {
    wrapper.unmount()
    Object.assign(route, { name: 'home', params: {} })
    if (originalHitTest) Object.defineProperty(document, 'elementsFromPoint', originalHitTest)
    else Reflect.deleteProperty(document, 'elementsFromPoint')
  }
})

it('moves directly connected nodes one level out and saves their relative positions', async () => {
  const route = useRoute()
  Object.assign(route, { name: 'node-detail', params: { nodeId: 'child' } })
  vi.mocked(loadConnections).mockResolvedValueOnce([{ from: 'grandchild', to: 'peer' }])
  const wrapper = mount(HomeView)

  async function moveGrandchildUp() {
    const node = wrapper.get('[data-node-id="grandchild"]')
    await node.trigger('keydown', { key: 'Enter' })
    const moveUpButton = node.findAll('button').find((button) => button.text() === '상위로 이동')
    expect(moveUpButton).toBeDefined()
    await moveUpButton!.trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-node-id="grandchild"]').exists()).toBe(false)
    expect(wrapper.find('[data-node-id="peer"]').exists()).toBe(false)
  }

  try {
    await flushPromises()
    await moveGrandchildUp()
    expect(moveNodesBetweenGroups).toHaveBeenLastCalledWith(
      'owner', [{ id: 'grandchild', x: 460, y: 0 }, { id: 'peer', x: 560, y: 0 }], 'child', 'child', 'a',
    )

    Object.assign(route, { name: 'node-detail', params: { nodeId: 'a' } })
    await flushPromises()
    expect(wrapper.get<HTMLElement>('[data-node-id="grandchild"]').element.style.left).toBe('460px')
    expect(wrapper.find('[aria-label="grandchild ↔ peer 연결선"]').exists()).toBe(true)
    await moveGrandchildUp()
    expect(moveNodesBetweenGroups).toHaveBeenLastCalledWith(
      'owner', [{ id: 'grandchild', x: 160, y: 0 }, { id: 'peer', x: 260, y: 0 }], 'a', 'a', null,
    )

    Object.assign(route, { name: 'home', params: {} })
    await flushPromises()
    const moved = wrapper.get<HTMLElement>('[data-node-id="grandchild"]')
    expect(moved.element.style.left).toBe('160px')
    expect(wrapper.get<HTMLElement>('[data-node-id="peer"]').element.style.left).toBe('260px')
    await moved.trigger('keydown', { key: 'Enter' })
    expect(moved.text()).not.toContain('상위로 이동')

  } finally {
    wrapper.unmount()
    Object.assign(route, { name: 'home', params: {} })
  }
})

it('shows the parent destination and navigates up to the parent and home', async () => {
  const route = useRoute()
  const push = vi.mocked(useRouter().push)
  Object.assign(route, { name: 'node-detail', params: { nodeId: 'grandchild' } })
  const wrapper = mount(HomeView)
  try {
    await flushPromises()
    const backButton = () => wrapper.get('.workspace-tools button:first-child')

    expect(backButton().text()).toBe('← child')
    await backButton().trigger('click')
    expect(push).toHaveBeenLastCalledWith({ name: 'node-detail', params: { nodeId: 'child' } })

    Object.assign(route, { name: 'node-detail', params: { nodeId: 'child' } })
    await flushPromises()
    expect(backButton().text()).toBe('← a')
    await backButton().trigger('click')
    expect(push).toHaveBeenLastCalledWith({ name: 'node-detail', params: { nodeId: 'a' } })

    Object.assign(route, { name: 'node-detail', params: { nodeId: 'a' } })
    await flushPromises()
    expect(backButton().text()).toBe('← 홈')
    await backButton().trigger('click')
    expect(push).toHaveBeenLastCalledWith('/')

    Object.assign(route, { name: 'home', params: {} })
    await flushPromises()
    expect(backButton().text()).toBe('노드 추가')
  } finally {
    wrapper.unmount()
    Object.assign(route, { name: 'home', params: {} })
    push.mockClear()
  }
})

it('creates and removes individual connections while preserving their nodes', async () => {
  const wrapper = mount(HomeView, { global: { stubs: { RouterView: true } } })
  try {
    await flushPromises()
    const source = wrapper.get('[aria-label="a"]')
    const target = wrapper.get('[aria-label="b"]')
    const workspace = wrapper.get('.workspace')
    const preview = '.node-connections__preview'

    async function startConnection() {
      await source.trigger('keydown', { key: 'Enter' })
      const button = wrapper.findAll('.node-actions button').find((item) => item.text() === '연결')
      expect(button).toBeDefined()
      await button!.trigger('click')
      await workspace.trigger('pointermove', { clientX: 40, clientY: 20 })
      expect(wrapper.get(preview).attributes('x2')).toBe('40')
      expect(wrapper.get(preview).attributes('y2')).toBe('20')
    }

    await startConnection()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(wrapper.find('svg line').exists()).toBe(false)

    await startConnection()
    await workspace.trigger('click')
    expect(wrapper.find('svg line').exists()).toBe(false)

    await startConnection()
    await target.trigger('click')
    await flushPromises()
    expect(saveConnection).toHaveBeenCalledWith('owner', { from: 'a', to: 'b' })
    expect(wrapper.find(preview).exists()).toBe(false)
    expect(wrapper.get('svg line').attributes('x2')).toBe('100')
    expect(wrapper.find('.node-actions').exists()).toBe(false)

    await startConnection()
    await target.trigger('click')
    expect(wrapper.findAll('svg line:not(.node-connections__preview)')).toHaveLength(1)

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()

    await startConnection()
    await wrapper.get('[aria-label="c"]').trigger('click')
    await flushPromises()
    expect(wrapper.findAll('svg line')).toHaveLength(2)

    const line = wrapper.get('[aria-label="a ↔ b 연결선"]')
    await line.trigger('click')
    expect(line.attributes('aria-pressed')).toBe('true')
    expect(wrapper.find('.workspace-tools .connection-action').exists()).toBe(false)
    const actions = wrapper.get<HTMLElement>('.canvas .connection-actions')
    expect(actions.element.style.left).toBe('50px')
    expect(actions.element.style.top).toBe('0px')
    await actions.get('button').trigger('click')
    await actions.get('input').setValue('  관련 개념  ')
    vi.mocked(updateConnectionDescription).mockRejectedValueOnce(new Error('permission denied'))
    await actions.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.find('.connection-description').exists()).toBe(false)
    expect(actions.get<HTMLInputElement>('input').element.value).toBe('  관련 개념  ')
    expect(wrapper.get('[role="alert"]').text()).toContain('연결선 변경을 저장하지 못했습니다')
    await actions.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('.connection-description').text()).toBe('관련 개념')
    expect(line.attributes('aria-description')).toBe('관련 개념')
    expect(updateConnectionDescription).toHaveBeenCalledWith('owner', expect.objectContaining({ from: 'a', to: 'b' }), '관련 개념')
    const deleteConnection = actions.get('.connection-action')
    await deleteConnection.trigger('click')
    await flushPromises()
    expect(removeConnection).toHaveBeenCalledWith('owner', expect.objectContaining({ from: 'a', to: 'b' }))
    expect(wrapper.find('.connection-action').exists()).toBe(false)
    expect(wrapper.find('.connection-description').exists()).toBe(false)
    expect(wrapper.find('[aria-label="a ↔ b 연결선"]').exists()).toBe(false)
    expect(wrapper.find('[aria-label="a ↔ c 연결선"]').exists()).toBe(true)
    expect(wrapper.findAll('.box-node')).toHaveLength(3)

    await startConnection()
    await target.trigger('click')
    await flushPromises()
    expect(wrapper.find('[aria-label="a ↔ b 연결선"]').exists()).toBe(true)

    await target.trigger('keydown', { key: 'Enter' })
    await wrapper.get('[aria-label="노드 삭제"]').trigger('click')
    await flushPromises()
    expect(window.confirm).not.toHaveBeenCalled()
    expect(wrapper.find('[aria-label="a ↔ b 연결선"]').exists()).toBe(false)
    expect(wrapper.find('[aria-label="a ↔ c 연결선"]').exists()).toBe(true)
  } finally {
    wrapper.unmount()
  }
})

it('restores only the signed-in account connections when the workspace is opened again', async () => {
  const user = currentUser.value
  vi.mocked(loadConnections).mockImplementation(async (uid) =>
    uid === 'owner' ? [
      { from: 'a', to: 'b', description: '저장된 설명' },
      { from: 'b', to: 'child', description: '다른 그룹 연결' },
    ] : [],
  )
  const wrapper = mount(HomeView, { global: { stubs: { RouterView: true } } })
  try {
    await flushPromises()
    expect(wrapper.get('.connection-description').text()).toBe('저장된 설명')
    expect(wrapper.find('[aria-label="child"]').exists()).toBe(false)
    expect(wrapper.find('[aria-label="b ↔ child 연결선"]').exists()).toBe(false)
    currentUser.value = null
    await flushPromises()
    expect(wrapper.find('svg line').exists()).toBe(false)
    currentUser.value = { ...user!, uid: 'another-owner' }
    await flushPromises()
    expect(loadConnections).toHaveBeenCalledWith('another-owner')
    expect(wrapper.find('svg line').exists()).toBe(false)
    currentUser.value = user
    await flushPromises()
    expect(wrapper.get('.connection-description').text()).toBe('저장된 설명')
  } finally {
    wrapper.unmount()
    currentUser.value = user
    vi.mocked(loadConnections).mockResolvedValue([])
  }
})
