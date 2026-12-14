import { collection, doc, getDocsFromServer, runTransaction, type QueryDocumentSnapshot } from 'firebase/firestore'
import { db } from '../firebase'
import type { NodeTree } from './nodeTree'
import type { Node } from './Node'

export async function recoverParents(uid: string, parents: Node[]) {
  const refs = parents.map(node => doc(db, 'users', uid, 'nodes', node.id))
  await runTransaction(db, async tx => {
    const snapshots = await Promise.all(refs.map(ref => tx.get(ref)))
    if (snapshots.some(s => s.exists())) throw new Error('Parent already restored')
    parents.forEach(({ title, x, y }, i) => {
      tx.set(refs[i]!, { title, x, y, parentId: null })
    })
  })
}

// Firestore maps have no field ordering. Compare values independently of key order.
function sameFields(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  return Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(key => {
    const left = a[key]
    const right = b[key]
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false
    if (Object.is(left, right)) return true
    if (!left || !right || typeof left !== 'object' || typeof right !== 'object') return false
    if (Array.isArray(left) !== Array.isArray(right)) return false
    return sameFields(left as Record<string, unknown>, right as Record<string, unknown>)
  })
}

export async function deleteTree(uid: string, tree: NodeTree, saved: Set<string>) {
  // Check for changes from other sessions before applying the confirmed selection.
  const [nodes, boxes, links] = await Promise.all(['nodes', 'textBoxes', 'connections'].map(
    async name => (await getDocsFromServer(collection(db, 'users', uid, name))).docs,
  ))
  const expected = tree.nodes.filter(n => saved.has(n.id))
  const selectedNodes = nodes!.filter(d => tree.ids.has(d.id) || tree.ids.has(d.get('parentId')))
  const selectedBoxes = boxes!.filter(d => tree.ids.has(d.get('parentId')))
  const selectedLinks = links!.filter(d => tree.ids.has(d.get('from')) || tree.ids.has(d.get('to')))
  function matches(docs: QueryDocumentSnapshot[], items: { id: string; parentId: string | null }[]) {
    const parents = new Map(items.map(item => [item.id, item.parentId]))
    return docs.length === parents.size && docs.every(d => parents.get(d.id) === (d.get('parentId') ?? null))
  }
  if (!matches(selectedNodes, expected)) throw new Error('Node list changed')
  if (!matches(selectedBoxes, tree.boxes)) throw new Error('Text list changed')
  if (selectedLinks.length !== tree.links.length || selectedLinks.some(d =>
        !tree.links.some(l => l.from === d.get('from') && l.to === d.get('to')))) {
    throw new Error('Connection list changed')
  }

  const items = [...selectedNodes, ...selectedBoxes]
  const all = [...items, ...selectedLinks]
  await runTransaction(db, async tx => {
    const current = await Promise.all(all.map(d => tx.get(d.ref)))
    current.forEach((snapshot, i) => {
      const original = all[i]!
      if (!snapshot.exists() || !sameFields(snapshot.data(), original.data())) {
        throw new Error('Document changed')
      }
      tx.delete(original.ref)
    })
  })

  // Connection rules require both endpoint documents to exist before creation.
  async function restore(docs: QueryDocumentSnapshot[], connection = false) {
    if (!docs.length) return
    await runTransaction(db, async tx => {
      const current = await Promise.all(docs.map(d => tx.get(d.ref)))
      if (current.some(s => s.exists())) throw new Error('Restore conflict')
      for (const d of docs) {
        const data = d.data()
        if (connection) data.description ??= ''
        tx.set(d.ref, data)
      }
    })
  }
  let itemsRestored = false
  let restoredLinks = 0
  return async () => {
    if (!itemsRestored) {
      await restore(items)
      itemsRestored = true
    }
    // At most two endpoint checks per connection under Firestore rules.
    while (restoredLinks < selectedLinks.length) {
      const chunk = selectedLinks.slice(restoredLinks, restoredLinks + 10)
      await restore(chunk, true)
      restoredLinks += chunk.length
    }
  }
}
