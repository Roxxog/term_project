import { shallowRef } from 'vue'

type UndoAction = () => Promise<boolean>

export class UndoHistory {
  private static readonly instance = new UndoHistory()
  private readonly latest = shallowRef<UndoAction | null>(null)
  private undoing = false

  private constructor() {}

  static getInstance() {
    return UndoHistory.instance
  }

  get canUndo() {
    return this.latest.value !== null
  }

  record(action: UndoAction) {
    this.latest.value = action
  }

  clear() {
    this.latest.value = null
  }

  async undo() {
    const action = this.latest.value
    if (!action || this.undoing) return
    this.undoing = true
    try {
      if (await action() && this.latest.value === action) this.clear()
    } finally {
      this.undoing = false
    }
  }
}
