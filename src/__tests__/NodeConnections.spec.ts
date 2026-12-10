import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { Node } from '../models/Node'
import HomeView from '../views/HomeView.vue'

vi.mock('../auth', async () => {
  const { ref } = await import('vue')
  return { currentUser: ref({ uid: 'owner' }) }
})
vi.mock('vue-router', () => ({
  useRoute: () => ({ name: 'home', params: {} }),
  useRouter: () => ({ push: vi.fn() }),
}))
vi.mock('../models/nodeRepository', () => ({
  loadNodes: async () => ['a', 'b', 'c'].map((id, index) => {
    const node = new Node(id)
    node.draftTitle = id
    node.confirmTitle()
    node.moveTo(index * 100, index === 2 ? 100 : 0)
    return node
  }),
  createNode: vi.fn(),
  removeNode: vi.fn(),
  saveNode: vi.fn(),
  updateNode: vi.fn(),
}))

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
    await actions.get('form').trigger('submit')
    expect(wrapper.get('.connection-description').text()).toBe('관련 개념')
    expect(line.attributes('aria-description')).toBe('관련 개념')
    const deleteConnection = actions.get('.connection-action')
    await deleteConnection.trigger('click')
    expect(wrapper.find('.connection-action').exists()).toBe(false)
    expect(wrapper.find('.connection-description').exists()).toBe(false)
    expect(wrapper.find('[aria-label="a ↔ b 연결선"]').exists()).toBe(false)
    expect(wrapper.find('[aria-label="a ↔ c 연결선"]').exists()).toBe(true)
    expect(wrapper.findAll('.box-node')).toHaveLength(3)

    await startConnection()
    await target.trigger('click')
    expect(wrapper.find('[aria-label="a ↔ b 연결선"]').exists()).toBe(true)

    await target.trigger('keydown', { key: 'Enter' })
    await wrapper.get('[aria-label="노드 삭제"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[aria-label="a ↔ b 연결선"]').exists()).toBe(false)
    expect(wrapper.find('[aria-label="a ↔ c 연결선"]').exists()).toBe(true)
  } finally {
    wrapper.unmount()
  }
})
