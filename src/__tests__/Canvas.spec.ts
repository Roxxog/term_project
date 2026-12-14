import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { useRoute } from 'vue-router'
import { reactive } from 'vue'
import TextBoxView from '../components/TextBox.vue'
import { Node } from '../models/Node'
import { TextBox } from '../models/TextBox'
import { loadTextBoxes, saveTextBox } from '../models/textBoxRepository'
import HomeView from '../views/HomeView.vue'

vi.mock('../models/treeRepository', () => ({}))

vi.mock('../auth', async () => {
  const { ref } = await import('vue')
  return { currentUser: ref({ uid: 'owner' }) }
})

const push = vi.hoisted(() => vi.fn())
vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  const route = reactive({ name: 'home', params: {} })
  return { useRoute: () => route, useRouter: () => ({ push }) }
})

vi.mock('../models/nodeRepository', () => ({
  loadNodes: async () => [new Node('parent')],
}))

vi.mock('../models/nodeConnectionRepository', () => ({
  loadConnections: async () => [],
}))

vi.mock('../models/textBoxRepository', () => {
  let nextId = 0
  return {
    createTextBox: (_uid: string, parentId: string | null) => new TextBox(`text-${++nextId}`, parentId),
    loadTextBoxes: vi.fn(async () => []),
    saveTextBox: vi.fn(async () => {}),
  }
})

it('현재 계정에 없는 노드만 조회 완료 후 안내하고 홈으로 복귀한다', async () => {
  const route = useRoute()
  Object.assign(route, { name: 'node-detail', params: { nodeId: 'unknown' } })
  const wrapper = mount(HomeView)
  try {
    expect(wrapper.find('.missing-node').exists()).toBe(false)
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('노드를 찾을 수 없습니다')
    expect(wrapper.find('.workspace-tools').exists()).toBe(false)
    await wrapper.get('.missing-node button').trigger('click')
    expect(push).toHaveBeenCalledWith('/')
    Object.assign(route, { params: { nodeId: 'parent' } })
    await flushPromises()
    expect(wrapper.find('.missing-node').exists()).toBe(false)
    expect(wrapper.get('.workspace-tools button:last-child').attributes('disabled')).toBeUndefined()
  } finally {
    wrapper.unmount()
    Object.assign(route, { name: 'home', params: {} })
  }
})

it('creates editable text boxes in the current canvas and restores them on return', async () => {
  const route = useRoute()
  const wrapper = mount(HomeView)
  const addText = () => wrapper.get('.workspace-tools button:last-child').trigger('click')
  const textBox = () => wrapper.get<HTMLTextAreaElement>('[aria-label="텍스트 상자"]')

  try {
    await flushPromises()
    await addText()
    expect(textBox().element.readOnly).toBe(true)
    await textBox().trigger('dblclick')
    await textBox().setValue('홈의 메모')

    Object.assign(route, { name: 'node-detail', params: { nodeId: 'parent' } })
    await flushPromises()
    expect(wrapper.find('textarea').exists()).toBe(false)
    await addText()
    await textBox().trigger('dblclick')
    await textBox().setValue('첫 줄\n둘째 줄')
    await textBox().trigger('blur')
    expect(saveTextBox).toHaveBeenLastCalledWith('owner', expect.objectContaining({
      parentId: 'parent', text: '첫 줄\n둘째 줄', width: 192, height: 80,
    }))

    Object.assign(route, { name: 'home', params: {} })
    await flushPromises()
    expect(textBox().element.value).toBe('홈의 메모')

    Object.assign(route, { name: 'node-detail', params: { nodeId: 'parent' } })
    await flushPromises()
    expect(textBox().element.value).toBe('첫 줄\n둘째 줄')
  } finally {
    wrapper.unmount()
    Object.assign(route, { name: 'home', params: {} })
  }
})

it('loads saved text, location and size when the canvas is opened', async () => {
  const saved = new TextBox('saved', 'parent')
  saved.setText('저장한 메모')
  saved.moveTo(24, 42)
  saved.resizeTo(240, 120)
  vi.mocked(loadTextBoxes).mockResolvedValueOnce([saved])
  const route = useRoute()
  Object.assign(route, { name: 'node-detail', params: { nodeId: 'parent' } })
  const wrapper = mount(HomeView)
  try {
    await flushPromises()
    expect(loadTextBoxes).toHaveBeenLastCalledWith('owner')
    const box = wrapper.get<HTMLElement>('.canvas-text-box')
    const editor = box.get<HTMLTextAreaElement>('textarea')
    expect(editor.element.value).toBe('저장한 메모')
    expect(editor.element.style.height).toBe('120px')
    expect(box.element.style.left).toBe('24px')
    expect(box.element.style.top).toBe('42px')
    expect(box.element.style.width).toBe('240px')
  } finally {
    wrapper.unmount()
    Object.assign(route, { name: 'home', params: {} })
  }
})

it('drops a text box into a node and moves it back to the parent canvas', async () => {
  const route = useRoute()
  const wrapper = mount(HomeView)
  const originalHitTest = Object.getOwnPropertyDescriptor(document, 'elementsFromPoint')
  const elementsFromPoint = vi.fn()
  Object.defineProperty(document, 'elementsFromPoint', { configurable: true, value: elementsFromPoint })

  try {
    await flushPromises()
    await wrapper.get('.workspace-tools button:last-child').trigger('click')
    const textBox = wrapper.get<HTMLElement>('.canvas-text-box')
    const editor = textBox.get('textarea')
    const target = wrapper.get('[data-node-id="parent"]')
    await editor.trigger('dblclick')
    await editor.setValue('노드에 넣을 메모')
    await editor.trigger('blur')
    Object.defineProperty(textBox.element, 'setPointerCapture', { value: vi.fn() })
    vi.spyOn(target.element, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 80, 80))
    elementsFromPoint.mockReturnValue([textBox.element, target.element])

    await textBox.trigger('pointerdown', { button: 0, pointerId: 1, clientX: 10, clientY: 20 })
    await textBox.trigger('pointermove', { pointerId: 1, clientX: 120, clientY: 20 })
    expect(wrapper.get('[data-drop-target]').element).toBe(target.element)
    await textBox.trigger('pointerup', { pointerId: 1, clientX: 120, clientY: 20 })
    expect(saveTextBox).toHaveBeenLastCalledWith('owner', expect.objectContaining({
      parentId: 'parent', x: -96, y: -40,
    }))
    expect(wrapper.find('.canvas-text-box').exists()).toBe(false)
    expect(wrapper.find('[data-drop-target]').exists()).toBe(false)

    Object.assign(route, { name: 'node-detail', params: { nodeId: 'parent' } })
    await flushPromises()
    expect(wrapper.get<HTMLTextAreaElement>('textarea').element.value).toBe('노드에 넣을 메모')
    await wrapper.get('.text-box-actions button').trigger('click')
    expect(saveTextBox).toHaveBeenLastCalledWith('owner', expect.objectContaining({
      parentId: null, x: 160, y: -40,
    }))
    expect(wrapper.find('.canvas-text-box').exists()).toBe(false)

    Object.assign(route, { name: 'home', params: {} })
    await flushPromises()
    const moved = wrapper.get<HTMLElement>('.canvas-text-box')
    expect(moved.element.style.left).toBe('160px')
    expect(moved.get<HTMLTextAreaElement>('textarea').element.value).toBe('노드에 넣을 메모')
    expect(moved.find('.text-box-actions').exists()).toBe(false)
  } finally {
    wrapper.unmount()
    Object.assign(route, { name: 'home', params: {} })
    if (originalHitTest) Object.defineProperty(document, 'elementsFromPoint', originalHitTest)
    else Reflect.deleteProperty(document, 'elementsFromPoint')
  }
})

it('resizes in canvas coordinates and keeps the full text visible', async () => {
  const textBox = reactive(new TextBox('text'))
  const wrapper = mount(TextBoxView, { props: { textBox, zoom: 2 } })
  const textarea = wrapper.get<HTMLTextAreaElement>('textarea')
  const handle = wrapper.get<HTMLButtonElement>('.resize-handle')
  Object.defineProperty(handle.element, 'setPointerCapture', { value: vi.fn() })

  try {
    await handle.trigger('pointerdown', { button: 0, pointerId: 1, clientX: 20, clientY: 20 })
    await textarea.trigger('dblclick')
    expect(textarea.element.readOnly).toBe(true)
    await handle.trigger('pointermove', { pointerId: 2, clientX: 120, clientY: 120 })
    expect(wrapper.element.style.width).toBe('192px')
    await handle.trigger('pointermove', { pointerId: 1, clientX: 60, clientY: 60 })
    await handle.trigger('pointerup', { pointerId: 1 })
    expect(wrapper.element.style.width).toBe('212px')
    expect(textarea.element.style.height).toBe('100px')

    Object.defineProperty(textarea.element, 'scrollHeight', { value: 180 })
    await textarea.trigger('dblclick')
    await textarea.setValue('첫 줄\n둘째 줄\n셋째 줄')
    expect(textarea.element.style.height).toBe('180px')
    await handle.trigger('keydown', { key: 'ArrowUp' })
    expect(textarea.element.style.height).toBe('180px')
  } finally {
    wrapper.unmount()
  }
})

it('drags the text box until double-click enables editing', async () => {
  const textBox = reactive(new TextBox('text'))
  const wrapper = mount(TextBoxView, { props: { textBox, zoom: 2 } })
  const textarea = wrapper.get<HTMLTextAreaElement>('textarea')
  Object.defineProperty(wrapper.element, 'setPointerCapture', { value: vi.fn() })

  async function dragBox(dx: number, dy: number) {
    await textarea.trigger('pointerdown', { button: 0, pointerId: 1, clientX: 10, clientY: 10 })
    await wrapper.trigger('pointermove', { pointerId: 1, clientX: 10 + dx, clientY: 10 + dy })
    await wrapper.trigger('pointerup', { pointerId: 1 })
  }

  try {
    expect(textarea.element.readOnly).toBe(true)
    await dragBox(40, 20)
    expect(wrapper.element.style.left).toBe('20px')
    expect(wrapper.element.style.top).toBe('10px')

    await textarea.trigger('dblclick')
    expect(textarea.element.readOnly).toBe(false)
    await textarea.setValue('편집한 텍스트')
    await dragBox(60, 60)
    expect(wrapper.element.style.left).toBe('20px')
    expect(textBox.text).toBe('편집한 텍스트')

    await textarea.trigger('blur')
    expect(textarea.element.readOnly).toBe(true)
    await dragBox(20, 20)
    expect(wrapper.element.style.left).toBe('30px')
    expect(wrapper.element.style.top).toBe('20px')
  } finally {
    wrapper.unmount()
  }
})
