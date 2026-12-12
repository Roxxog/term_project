export class TextBox {
  readonly id: string
  parentId: string | null
  text = ''
  x = 0
  y = 0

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
}
