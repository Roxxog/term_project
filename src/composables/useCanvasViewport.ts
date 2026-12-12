import { ref, type Ref } from 'vue'

export function useCanvasViewport(
  workspace: Readonly<Ref<HTMLElement | null>>,
  canvas: Readonly<Ref<HTMLElement | null>>,
) {
  const viewX = ref(0)
  const viewY = ref(0)
  const zoom = ref(1)
  const panStart = ref<{ pointerId: number; x: number; y: number } | null>(null)
  const isPanning = ref(false)
  let suppressWorkspaceClick = false

  function startPan(event: PointerEvent, enabled: boolean) {
    if (event.button === 0) suppressWorkspaceClick = false
    if (!enabled || event.button !== 0 || panStart.value || !workspace.value) return

    event.preventDefault()
    workspace.value.setPointerCapture(event.pointerId)
    panStart.value = { pointerId: event.pointerId, x: event.clientX, y: event.clientY }
  }

  function pan(event: PointerEvent) {
    const start = panStart.value
    if (!start || start.pointerId !== event.pointerId) return

    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (!isPanning.value && Math.hypot(dx, dy) < 4) return

    isPanning.value = true
    viewX.value += dx
    viewY.value += dy
    start.x = event.clientX
    start.y = event.clientY
  }

  function stopPan(event: PointerEvent) {
    if (panStart.value?.pointerId !== event.pointerId) return

    suppressWorkspaceClick = event.type === 'pointerup' && isPanning.value
    panStart.value = null
    isPanning.value = false
  }

  function shouldIgnoreClick() {
    const ignored = suppressWorkspaceClick
    suppressWorkspaceClick = false
    return ignored
  }

  function zoomAtCenter(event: WheelEvent) {
    if (!workspace.value || event.buttons !== 0) return

    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? workspace.value.clientHeight : 1
    const requestedZoom = zoom.value * Math.exp(-event.deltaY * unit * 0.0015)
    const nextZoom = Math.min(3, Math.max(Math.min(0.15, zoom.value), requestedZoom))
    const ratio = nextZoom / zoom.value
    viewX.value *= ratio
    viewY.value *= ratio
    zoom.value = nextZoom
  }

  function fitNodes() {
    if (!workspace.value || !canvas.value) return

    const bounds = workspace.value.getBoundingClientRect()
    const origin = canvas.value.getBoundingClientRect()
    const boxes = Array.from(canvas.value.querySelectorAll('.box-node'), (element) => element.getBoundingClientRect())
    if (!boxes.length) return
    const left = Math.min(...boxes.map((box) => box.left))
    const right = Math.max(...boxes.map((box) => box.right))
    const top = Math.min(...boxes.map((box) => box.top))
    const bottom = Math.max(...boxes.map((box) => box.bottom))
    const nextZoom = Math.min(
      1,
      (bounds.width * 0.85 * zoom.value) / (right - left),
      (bounds.height * 0.7 * zoom.value) / (bottom - top),
    )
    const ratio = nextZoom / zoom.value

    viewX.value = (origin.left - (left + right) / 2) * ratio
    viewY.value = (origin.top - (top + bottom) / 2) * ratio
    zoom.value = nextZoom
  }

  return { viewX, viewY, zoom, isPanning, startPan, pan, stopPan, shouldIgnoreClick, zoomAtCenter, fitNodes }
}
