import type { Node } from './Node'

export function groupNodesByParent(nodes: readonly Node[]): Map<string | null, Node[]> {
  const groups = new Map<string | null, Node[]>()

  for (const node of nodes) {
    const siblings = groups.get(node.parentId)
    if (siblings) {
      siblings.push(node)
    } else {
      groups.set(node.parentId, [node])
    }
  }

  return groups
}
