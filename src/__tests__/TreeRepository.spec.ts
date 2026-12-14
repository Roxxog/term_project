import { useRoute } from 'vue-router'
import { mount, flushPromises } from '@vue/test-utils'
import HomeView from '../views/HomeView.vue'
import { beforeEach, expect, it, vi } from 'vitest'
import { Node } from '../models/Node'
import { TextBox } from '../models/TextBox'
import { groupNodesByParent } from '../models/groupNodesByParent'
import { availableLinks, collectTree, missingParents } from '../models/nodeTree'
import { deleteTree, recoverParents } from '../models/treeRepository'

const store = new Map<string, Record<string, unknown>>()
let failLinks = false
vi.mock('../auth', () => ({ currentUser: { value: { uid: 'u' } } }))
const route = vi.hoisted(() => ({ name: 'home', params: {} }))
vi.mock('vue-router', () => ({ useRoute: () => route, useRouter: () => ({}) }))
vi.mock('../firebase', () => ({ db: {} }))
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, ...parts: string[]) => parts.join('/'),
  doc: (base: unknown, ...parts: string[]) => typeof base === 'string' ? [base, ...parts].join('/') : parts.join('/'),
  getDocs: async (path: string) => ({
    docs: [...store].filter(([ref]) => ref.startsWith(path + '/')).map(([ref, data]) => ({
      id: ref.split('/').pop(), data: () => ({ ...data }),
    })),
  }),
  getDocsFromServer: async (path: string) => ({
    docs: [...store].filter(([ref]) => ref.startsWith(path + '/')).map(([ref, data]) => ({
      ref, id: ref.split('/').pop(), data: () => ({ ...data }), get: (key: string) => data[key],
    })),
  }),
  runTransaction: async (_db: unknown, run: (tx: unknown) => Promise<unknown>) => {
    const copy = new Map(store)
    const result = await run({
      get: async (ref: string) => {
        const data = Object.fromEntries(Object.entries(copy.get(ref) ?? {}).reverse())
        return { exists: () => copy.has(ref), data: () => data }
      },
      delete: (ref: string) => copy.delete(ref),
      set: (ref: string, data: Record<string, unknown>) => {
        if (failLinks && ref.includes('/connections/')) throw new Error('connection failed')
        copy.set(ref, data)
      },
    })
    store.clear()
    copy.forEach((data, key) => store.set(key, data))
    return result
  },
}))

const nodes = [new Node('a'), new Node('b', 'a'), new Node('c', 'a'), new Node('d', 'b'), new Node('outside')]
const boxes = [new TextBox('note', 'd'), new TextBox('home', null)]
const links = [{ from: 'b', to: 'c', description: '내부' }, { from: 'a', to: 'outside', description: '외부' }]
const tree = collectTree(nodes[0]!, groupNodesByParent(nodes), boxes, links)
beforeEach(() => {
  failLinks = false
  store.clear()
  nodes.forEach(n => store.set('users/u/nodes/' + n.id, { parentId: n.parentId, title: n.id }))
  boxes.forEach(b => store.set('users/u/textBoxes/' + b.id, { parentId: b.parentId, text: '내용' }))
  links.forEach((link, i) => store.set('users/u/connections/' + i, link))
  store.set('users/other/nodes/a', { title: 'other' })
})

it('deletes only the selected subtree, then retries interrupted link restoration', async () => {
  const before = new Map(store)
  const undo = await deleteTree('u', tree, tree.ids)
  expect([...store.keys()]).toEqual(['users/u/nodes/outside', 'users/u/textBoxes/home', 'users/other/nodes/a'])
  failLinks = true
  await expect(undo()).rejects.toThrow('connection failed')
  failLinks = false
  await undo()
  expect(store).toEqual(before)
})

it('refuses deletion when an unseen child has been added', async () => {
  store.set('users/u/nodes/new', { parentId: 'd' })
  const before = new Map(store)
  await expect(deleteTree('u', tree, tree.ids)).rejects.toThrow('Node list changed')
  expect(store).toEqual(before)
})

it('recovers missing parent groups without replacing existing documents', async () => {
  store.delete('users/u/nodes/a')
  const ids = missingParents(nodes.slice(1), [...boxes, new TextBox('x', 'a'), new TextBox('y', 'lost')])
  expect(ids).toEqual(['a', 'lost'])
  const parents = ids.map(id => new Node(id))
  await recoverParents('u', parents)
  expect(store.get('users/u/nodes/a')?.parentId).toBeNull()
  expect(store.get('users/u/nodes/b')?.parentId).toBe('a')
  await expect(recoverParents('u', parents)).rejects.toThrow('Parent already restored')
})


it('deletes a recovered group with a previously hidden connection', async () => {
  store.delete('users/u/nodes/a')
  await recoverParents('u', [nodes[0]!])
  const before = new Map(store)
  const ids = new Set(nodes.slice(1).map(n => n.id))
  const visible = availableLinks(links, ids)
  expect(visible).toHaveLength(1)
  const hidden = links.filter(link => !visible.includes(link))
  ids.add('a')
  const recovered = collectTree(nodes[0]!, groupNodesByParent(nodes), boxes, [...visible, ...availableLinks(hidden, ids)])
  const undo = await deleteTree('u', recovered, ids)
  expect(store.has('users/u/nodes/a')).toBe(false)
  expect(store.has('users/u/connections/1')).toBe(false)
  await undo()
  expect(store).toEqual(before)
})


it('recovers through the home button, deletes immediately, and undoes without a reload', async () => {
  store.delete('users/u/nodes/a')
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
  const wrapper = mount(HomeView)
  const button = (label: string) => wrapper.findAll('button').find(b => b.text().includes(label))!
  try {
    await flushPromises()
    await button('부모 없는 항목 복구').trigger('click')
    await flushPromises()
    const before = new Map(store)
    await wrapper.get('[data-node-id="a"]').trigger('keydown', { key: 'Enter' })
    await wrapper.get('[aria-label="노드 삭제"]').trigger('click')
    await flushPromises()
    expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining('연결선 2개'))
    expect(store.has('users/u/nodes/a')).toBe(false)
    expect(wrapper.find('[data-node-id="a"]').exists()).toBe(false)
    await button('실행 취소').trigger('click')
    await flushPromises()
    expect(store).toEqual(before)
    expect(wrapper.find('[data-node-id="a"]').exists()).toBe(true)
  } finally {
    wrapper.unmount()
    confirm.mockRestore()
  }
})


it.each([['home', null], ['note', 'd']])('deletes only %s and restores the original document', async (id, parentId) => {
  Object.assign(useRoute(), { name: parentId ? 'node-detail' : 'home', params: { nodeId: parentId } })
  const before = new Map(store)
  const wrapper = mount(HomeView)
  try {
    await flushPromises()
    await wrapper.get('[aria-label="텍스트 상자 삭제"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('.canvas-text-box').exists()).toBe(false)
    expect(store.has('users/u/textBoxes/' + id)).toBe(false)
    expect(store.size).toBe(before.size - 1)
    await wrapper.findAll('button').find(b => b.text() === '실행 취소')!.trigger('click')
    await flushPromises()
    expect(store).toEqual(before)
    expect(wrapper.get<HTMLTextAreaElement>('textarea').element.value).toBe('내용')
  } finally {
    wrapper.unmount()
    Object.assign(useRoute(), { name: 'home', params: {} })
  }
})

it('keeps the text box visible if its parent changed before deletion', async () => {
  const wrapper = mount(HomeView)
  try {
    await flushPromises()
    store.set('users/u/textBoxes/home', { parentId: 'b', text: '내용' })
    await wrapper.get('[aria-label="텍스트 상자 삭제"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('텍스트 상자 삭제 실패')
    expect(wrapper.find('.canvas-text-box').exists()).toBe(true)
    expect(store.has('users/u/textBoxes/home')).toBe(true)
  } finally {
    wrapper.unmount()
  }
})
