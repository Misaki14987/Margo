type Pane = 'sidebar' | 'list'
type Widths = Record<Pane, number>

const limits = {
  sidebar: { min: 168, max: 360, defaultMin: 188, defaultMax: 224, fraction: 0.17 },
  list: { min: 220, max: 480, defaultMin: 280, defaultMax: 320, fraction: 0.25 },
}
const editorMinimum = 400

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

export function enablePaneResizing(workspace: HTMLElement, handles: Record<Pane, HTMLElement>) {
  const panes: Pane[] = ['sidebar', 'list']
  const preferred: Partial<Widths> = {}
  const displayed: Widths = { sidebar: 0, list: 0 }
  const storageKey = (pane: Pane) => `pane-width-${pane}`
  let drag: { pane: Pane; pointerId: number; startX: number; startWidth: number } | undefined

  for (const pane of panes) {
    const value = Number(localStorage.getItem(storageKey(pane)))
    if (Number.isFinite(value) && value > 0) {
      preferred[pane] = clamp(Math.round(value), limits[pane].min, limits[pane].max)
    }
  }

  function render() {
    const width = workspace.clientWidth
    const budget = Math.max(0, width - editorMinimum)
    for (const pane of panes) {
      const { min, max, defaultMin, defaultMax, fraction } = limits[pane]
      const desired = preferred[pane] ?? Math.round(clamp(width * fraction, defaultMin, defaultMax))
      const remaining = pane === 'sidebar' ? budget - limits.list.min : budget - displayed.sidebar
      displayed[pane] = clamp(desired, min, Math.min(max, Math.max(0, remaining)))
      workspace.style.setProperty(`--${pane}-width`, `${displayed[pane]}px`)
    }
    for (const pane of panes) {
      const handle = handles[pane]
      handle.setAttribute('aria-valuemin', String(Math.min(limits[pane].min, displayed[pane])))
      handle.setAttribute('aria-valuemax', String(maximum(pane)))
      handle.setAttribute('aria-valuenow', String(displayed[pane]))
    }
  }

  function maximum(pane: Pane) {
    const other = pane === 'sidebar' ? 'list' : 'sidebar'
    return clamp(workspace.clientWidth - editorMinimum - displayed[other], 0, limits[pane].max)
  }

  function resize(pane: Pane, value: number) {
    const next = clamp(Math.round(value), limits[pane].min, maximum(pane))
    if (next === displayed[pane]) return
    preferred[pane] = next
    render()
  }

  function save(pane: Pane) {
    const width = preferred[pane]
    if (width !== undefined) localStorage.setItem(storageKey(pane), String(width))
  }

  for (const pane of panes) {
    const handle = handles[pane]
    handle.addEventListener('pointerdown', event => {
      if (event.button !== 0 || drag) return
      handle.setPointerCapture(event.pointerId)
      drag = { pane, pointerId: event.pointerId, startX: event.clientX, startWidth: displayed[pane] }
      workspace.classList.add('resizing-panes')
      event.preventDefault()
    })
    handle.addEventListener('pointermove', event => {
      if (drag?.pane !== pane || drag.pointerId !== event.pointerId) return
      resize(pane, drag.startWidth + event.clientX - drag.startX)
    })
    handle.addEventListener('lostpointercapture', event => {
      if (drag?.pane !== pane || drag.pointerId !== event.pointerId) return
      drag = undefined
      workspace.classList.remove('resizing-panes')
      save(pane)
    })
    handle.addEventListener('keydown', event => {
      if (drag) return
      const step = event.shiftKey ? 32 : 8
      const targets = new Map([
        ['ArrowLeft', displayed[pane] - step],
        ['ArrowRight', displayed[pane] + step],
        ['Home', limits[pane].min],
        ['End', maximum(pane)],
      ])
      const target = targets.get(event.key)
      if (target === undefined) return
      event.preventDefault()
      resize(pane, target)
      save(pane)
    })
  }

  render()
  new ResizeObserver(render).observe(workspace)
}
