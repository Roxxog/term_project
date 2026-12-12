import { loadConnections } from './nodeConnectionRepository'
import { loadNodes } from './nodeRepository'
import { loadTextBoxes } from './textBoxRepository'

export function loadWorkspace(owner: string) {
  const nodesAndConnections = Promise.all([loadNodes(owner), loadConnections(owner)])
  const textBoxes = loadTextBoxes(owner)

  return { nodesAndConnections, textBoxes }
}
