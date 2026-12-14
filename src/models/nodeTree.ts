import type { Node } from './Node'
import type { TextBox } from './TextBox'
import type { NodeConnection } from './nodeConnectionRepository'

export function collectTree(root: Node, groups: Map<string | null, Node[]>, boxes: TextBox[], links: NodeConnection[]) {
  const nodes = [root]
  const ids = new Set([root.id])
  for (const node of nodes) {
    for (const child of groups.get(node.id) ?? []) {
      if (ids.has(child.id)) throw new Error('Cyclic node hierarchy')
      ids.add(child.id)
      nodes.push(child)
    }
  }
  return {
    nodes, ids,
    boxes: boxes.filter(box => box.parentId !== null && ids.has(box.parentId)),
    links: links.filter(link => ids.has(link.from) || ids.has(link.to)),
  }
}

export type NodeTree = ReturnType<typeof collectTree>

export function missingParents(nodes: Node[], boxes: TextBox[]) {
  const ids = new Set(nodes.map(node => node.id))
  const missing = new Set<string>()
  for (const { parentId } of [...nodes, ...boxes]) {
    if (parentId && !parentId.includes('/') && !ids.has(parentId)) missing.add(parentId)
  }
  return [...missing]
}


export function availableLinks(links: NodeConnection[], nodeIds: Set<string>) {
  return links.filter(({ from, to }) => nodeIds.has(from) && nodeIds.has(to))
}
