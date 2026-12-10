import { collection, deleteDoc, doc, getDocs, query, runTransaction, updateDoc, where } from 'firebase/firestore'
import { db } from '../firebase'

export type NodeConnection = { from: string; to: string; description?: string }

function connectionCollection(uid: string) {
  return collection(db, 'users', uid, 'connections')
}

function connectionDocument(uid: string, connection: NodeConnection) {
  const endpoints = [connection.from, connection.to].sort()
  return doc(connectionCollection(uid), encodeURIComponent(JSON.stringify(endpoints)))
}

export async function loadConnections(uid: string): Promise<NodeConnection[]> {
  const snapshot = await getDocs(connectionCollection(uid))
  return snapshot.docs.flatMap((document) => {
    const { from, to, description } = document.data()
    if (typeof from !== 'string' || typeof to !== 'string' || from === to) return []
    return [{ from, to, description: typeof description === 'string' ? description : '' }]
  })
}

export function saveConnection(uid: string, connection: NodeConnection): Promise<NodeConnection> {
  const document = connectionDocument(uid, connection)
  return runTransaction(db, async (transaction) => {
    const existing = await transaction.get(document)
    if (existing.exists()) {
      const { from, to, description } = existing.data()
      return { from, to, description }
    }
    transaction.set(document, { ...connection, description: connection.description ?? '' })
    return connection
  })
}

export function updateConnectionDescription(uid: string, connection: NodeConnection, description: string) {
  return updateDoc(connectionDocument(uid, connection), { description })
}

export function removeConnection(uid: string, connection: NodeConnection) {
  return deleteDoc(connectionDocument(uid, connection))
}

export async function findNodeConnectionDocuments(uid: string, nodeId: string) {
  const connections = connectionCollection(uid)
  const [outgoing, incoming] = await Promise.all([
    getDocs(query(connections, where('from', '==', nodeId))),
    getDocs(query(connections, where('to', '==', nodeId))),
  ])
  return [...outgoing.docs, ...incoming.docs]
}
