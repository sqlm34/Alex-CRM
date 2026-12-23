import { normalizeSignature, signatureHeight, signaturePath, signatureWidth, type SignatureStroke } from '../../shared/onlineInvoice'

const svgNamespace = 'http://www.w3.org/2000/svg'

/** Draws into an SVG and keeps plain points, so no image file is ever uploaded. */
export function createSignaturePad() {
  const element = document.createElementNS(svgNamespace, 'svg')
  element.setAttribute('viewBox', `0 0 ${signatureWidth} ${signatureHeight}`)
  element.setAttribute('class', 'pay-signature')
  element.setAttribute('role', 'img')
  element.setAttribute('aria-labelledby', 'sign-label')
  const line = document.createElementNS(svgNamespace, 'path')
  line.setAttribute('d', `M60 ${signatureHeight - 60}H${signatureWidth - 60}`)
  line.setAttribute('class', 'guide')
  const ink = document.createElementNS(svgNamespace, 'path')
  ink.setAttribute('class', 'ink')
  element.append(line, ink)

  let strokes: SignatureStroke[] = []
  let current: SignatureStroke | undefined
  let pointer: number | undefined

  const limit = (value: number, max: number) => Math.min(max, Math.max(0, Math.round(value)))
  const point = (event: PointerEvent): [number, number] => {
    const box = element.getBoundingClientRect()
    return [
      limit(((event.clientX - box.left) / box.width) * signatureWidth, signatureWidth),
      limit(((event.clientY - box.top) / box.height) * signatureHeight, signatureHeight),
    ]
  }
  const draw = () => ink.setAttribute('d', signaturePath(strokes))

  element.addEventListener('pointerdown', (event) => {
    if (pointer !== undefined || strokes.length >= 60) return
    event.preventDefault()
    pointer = event.pointerId
    element.setPointerCapture(event.pointerId)
    current = [point(event)]
    strokes.push(current)
    draw()
  })
  element.addEventListener('pointermove', (event) => {
    if (event.pointerId !== pointer || !current) return
    const next = point(event)
    const last = current[current.length - 1]
    if (Math.hypot(next[0] - last[0], next[1] - last[1]) < 5) return
    if (strokes.reduce((sum, stroke) => sum + stroke.length, 0) >= 3000) return
    current.push(next)
    draw()
  })
  const finish = (event: PointerEvent) => {
    if (event.pointerId !== pointer) return
    pointer = undefined
    current = undefined
  }
  element.addEventListener('pointerup', finish)
  element.addEventListener('pointercancel', finish)

  return {
    element,
    clear: () => { strokes = []; draw() },
    read: () => normalizeSignature(strokes),
  }
}
