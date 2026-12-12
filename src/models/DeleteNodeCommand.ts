type RestoreNode = () => Promise<boolean>
type DeleteNode = (nodeId: string) => Promise<RestoreNode | null>

export class DeleteNodeCommand {
  private readonly nodeId: string
  private readonly deleteNode: DeleteNode
  private restoreNode: RestoreNode | null = null
  private running = false

  constructor(nodeId: string, deleteNode: DeleteNode) {
    this.nodeId = nodeId
    this.deleteNode = deleteNode
  }

  async execute(): Promise<boolean> {
    if (this.running || this.restoreNode) return false

    this.running = true
    try {
      this.restoreNode = await this.deleteNode(this.nodeId)
      return this.restoreNode !== null
    } finally {
      this.running = false
    }
  }

  async undo(): Promise<boolean> {
    if (this.running || !this.restoreNode) return false

    this.running = true
    try {
      const restored = await this.restoreNode()
      if (restored) this.restoreNode = null
      return restored
    } finally {
      this.running = false
    }
  }
}
