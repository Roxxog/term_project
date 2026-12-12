import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { useRoute } from 'vue-router'
import { reactive } from 'vue'
import TextBoxView from '../components/TextBox.vue'
import { Node } from '../models/Node'
import { TextBox } from '../models/TextBox'
import HomeView from '../views/HomeView.vue'

vi.mock('../auth', async () => {
  const { ref } = await import('vue')
  return { currentUser: ref({ uid: 'owner' }) }
})

vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  const route = reactive({ name: 'home', params: {} })
  return { useRoute: () => route, useRouter: () => ({ push: vi.fn() }) }
})

vi.mock('../models/nodeRepository', () => ({
  loadNodes: async () => [new Node('parent')],
}))

vi.mock('../models/nodeConnectionRepository', () => ({
  loadConnections: async () => [],
}))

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

it('resizes in canvas coordinates and keeps the full text visible', async () => {
  const textBox = reactive(new TextBox('text'))
  const wrapper = mount(TextBoxView, { props: { textBox, zoom: 2 } })
  const textarea = wrapper.get<HTMLTextAreaElement>('textarea')
  const handle = wrapper.get<HTMLButtonElement>('.resize-handle')
  Object.defineProperty(handle.element, 'setPointerCapture', { value: vi.fn() })

  try {
    await handle.trigger('pointerdown', { button: 0, pointerId: 1, clientX: 20, clientY: 20 })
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
