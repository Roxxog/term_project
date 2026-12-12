export class TextBox {
  readonly id: string
  parentId: string | null
  text = ''
  x = 0
  y = 0
  width = 192
  height = 80

  constructor(id: string, parentId: string | null = null) {
    this.id = id
    this.parentId = parentId
  }

  setText(text: string) {
    this.text = text
  }

  moveTo(x: number, y: number) {
    this.x = x
    this.y = y
  }

  resizeTo(width: number, height: number) {
    this.width = Math.max(120, width)
    this.height = Math.max(48, height)
  }
}
