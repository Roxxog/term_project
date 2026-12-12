import type { QueryDocumentSnapshot } from 'firebase/firestore'
import { Node, nodeColors, nodeTitleColors } from './Node'

export function toNode(document: QueryDocumentSnapshot): Node {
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
}
