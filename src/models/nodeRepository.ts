import { collection, doc, getDocs, runTransaction, setDoc, updateDoc, writeBatch } from 'firebase/firestore'
import { db } from '../firebase'
import { Node, nodeColors, nodeTitleColors } from './Node'
import { findNodeConnectionDocuments } from './nodeConnectionRepository'

export type NodeChanges = Partial<Pick<Node, 'title' | 'description' | 'x' | 'y' | 'color' | 'titleColor'>>

function nodeCollection(uid: string) {
  return collection(db, 'users', uid, 'nodes')
}

export function createNode(uid: string, parentId: string | null = null) {
  return new Node(doc(nodeCollection(uid)).id, parentId)
}

export async function loadNodes(uid: string) {
  const snapshot = await getDocs(nodeCollection(uid))

  return snapshot.docs.map((document) => {
    const data = document.data()
    const parentId = typeof data.parentId === 'string' ? data.parentId : null
    const node = new Node(document.id, parentId)
    node.title = typeof data.title === 'string' ? data.title : ''
    node.description = typeof data.description === 'string' ? data.description : ''
    node.x = Number.isFinite(data.x) ? data.x : 0
    node.y = Number.isFinite(data.y) ? data.y : 0
    node.color = nodeColors.find((color) => color.value === data.color)?.value ?? node.color
    node.titleColor = nodeTitleColors.find((color) => color.value === data.titleColor)?.value ?? node.titleColor
    node.isEditingTitle = false
    return node
  })
}

export function saveNode(uid: string, node: Node, changes: NodeChanges) {
  return setDoc(doc(nodeCollection(uid), node.id), {
    parentId: node.parentId,
    title: node.title,
    description: node.description,
    x: node.x,
    y: node.y,
    color: node.color,
    titleColor: node.titleColor,
    ...changes,
  })
}

export async function removeNode(uid: string, id: string) {
  const connections = await findNodeConnectionDocuments(uid, id)
  const batch = writeBatch(db)
  for (const connection of connections) batch.delete(connection.ref)
  batch.delete(doc(nodeCollection(uid), id))
  await batch.commit()
}

export function updateNode(uid: string, id: string, changes: NodeChanges) {
  return updateDoc(doc(nodeCollection(uid), id), changes)
}

export type NodeDestination = Pick<Node, 'parentId' | 'x' | 'y'>

export async function moveNodeBetweenGroups(
  uid: string,
  nodeId: string,
  anchorId: string,
  previousParentId: string | null,
  destination: NodeDestination,
) {
  const nodes = nodeCollection(uid)
  const node = doc(nodes, nodeId)
  const anchor = doc(nodes, anchorId)

  await runTransaction(db, async (transaction) => {
    const [source, target] = await Promise.all([transaction.get(node), transaction.get(anchor)])
    if (!source.exists() || !target.exists() || nodeId === anchorId || nodeId === destination.parentId ||
      (source.data().parentId ?? null) !== previousParentId) {
      throw new Error('Source node no longer belongs to its original group')
    }

    const targetParentId = target.data().parentId ?? null
    const expectedParentId = anchorId === previousParentId ? targetParentId : anchorId
    if (destination.parentId !== expectedParentId ||
      (anchorId !== previousParentId && targetParentId !== previousParentId)) {
      throw new Error('Destination is no longer one level away')
    }
    transaction.update(node, destination)
  })
}
