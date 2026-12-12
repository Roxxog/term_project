import { CanvasItem } from './CanvasItem'

export class TextBox extends CanvasItem {
  text = ''
  width = 192
  height = 80

  constructor(id: string, parentId: string | null = null) {
    super(id, parentId)
  }

  setText(text: string) {
    this.text = text
  }

  resizeTo(width: number, height: number) {
    this.width = Math.max(120, width)
    this.height = Math.max(48, height)
  }
}
