export abstract class CanvasItem {
  readonly id: string
  parentId: string | null
  x = 0
  y = 0

  protected constructor(id: string, parentId: string | null = null) {
    this.id = id
    this.parentId = parentId
  }

  getParentId(): string | null {
    return this.parentId
  }

  moveTo(x: number, y: number) {
    this.x = x
    this.y = y
  }

  moveToNodeGroup(parentId: string | null, x: number, y: number) {
    this.parentId = parentId
    this.moveTo(x, y)
  }
}
