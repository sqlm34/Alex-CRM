// The client reads the diagnosis, the repair and the price, and signs. The secret of the link sits after "#", so browsers never send it to a web server log.
(() => {
  const api = document.documentElement.dataset.api
  const secret = location.hash.slice(1).toLowerCase()
  const page = document.getElementById('page')
  const width = 1000, height = 360
  const money = cents => `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const el = (tag, attributes, ...children) => {
    const node = document.createElement(tag)
    for (const [name, value] of Object.entries(attributes || {})) node.setAttribute(name, value)
    node.append(...children.filter(child => child || child === 0))
    return node
  }
  const svg = (tag, attributes, ...children) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value)
    node.append(...children)
    return node
  }
  const path = strokes => strokes.map(stroke => stroke.map(([x, y], index) => `${index ? 'L' : 'M'}${x} ${y}`).join('') + (stroke.length === 1 ? 'h1' : '')).join('')
  const show = (...nodes) => { page.replaceChildren(...nodes.filter(Boolean)); scrollTo(0, 0) }
  const call = () => el('a', { class: 'call', href: 'tel:+14632488429' }, 'Call (463) 248-8429')

  async function ask(action, body) {
    let response
    try {
      response = await fetch(`${api}/api/public/approval/${secret}${action}`, body
        ? { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' })
    } catch { throw Object.assign(Error('No connection. Check your internet and try again.'), { status: 0 }) }
    const data = await response.json().catch(() => ({}))
    if (!response.ok) throw Object.assign(Error(response.status < 500 && data.error || 'Something went wrong. Please try again.'), { status: response.status })
    return data
  }

  function message(title, text, retry) {
    const box = el('section', { class: 'sheet' }, el('h1', {}, title), el('p', { class: 'who' }, text))
    if (retry) {
      const button = el('button', { type: 'button', class: 'again' }, 'Try again')
      button.addEventListener('click', retry)
      box.append(button)
    }
    box.append(call())
    show(box)
  }

  const who = approval => el('p', { class: 'who' }, [approval.customer, approval.appliance, approval.orderNumber && `order ${approval.orderNumber}`].filter(Boolean).join(', '))
  const work = approval => [
    el('section', {}, el('h2', {}, 'What we found'), el('p', { class: 'found' }, approval.diagnosis)),
    el('section', {}, el('h2', {}, 'Repair and price'),
      el('ul', {}, ...approval.items.map(item => el('li', {}, el('span', {}, item.quantity === 1 ? item.label : `${item.label} x ${item.quantity}`), el('b', {}, money(item.amountCents))))),
      el('div', { class: 'total' }, el('span', {}, 'Total'), el('b', {}, money(approval.totalCents))),
      el('ul', { class: 'plan' }, ...[['Already paid', approval.paidCents], ['Due today, before the repair', approval.todayCents], ['Due when the repair is finished', approval.laterCents]]
        .filter(([, cents]) => cents > 0).map(([label, cents]) => el('li', {}, el('span', {}, label), el('b', {}, money(cents)))))),
  ]

  // The field is as large as the phone allows, so its shape differs from phone to phone. The paper takes the field's size at the first touch; when the phone
  // is turned, the whole drawing stays visible and the client can go on. The server and the order know one shape (width x height), so the finished drawing is fitted into it.
  function signaturePad() {
    const ink = svg('path', {})
    const box = svg('svg', { class: 'pad', role: 'img', 'aria-labelledby': 'pad-label' }, ink)
    let strokes = [], current, pointer, paper
    const point = event => {
      const area = box.getBoundingClientRect(), scale = Math.min(area.width / paper.width, area.height / paper.height)
      const place = (value, start, size, length) => (Math.min(size, Math.max(0, value - start)) - size / 2) / scale + length / 2
      return [place(event.clientX, area.left, area.width, paper.width), place(event.clientY, area.top, area.height, paper.height)]
    }
    const draw = () => ink.setAttribute('d', path(strokes))
    // A finger on the field only draws: the page does not scroll, zoom or select text, also on older phones.
    box.addEventListener('touchstart', event => { if (event.cancelable) event.preventDefault() }, { passive: false })
    box.addEventListener('contextmenu', event => event.preventDefault())
    box.addEventListener('pointerdown', event => {
      if (pointer !== undefined || strokes.length >= 60) return
      event.preventDefault()
      document.activeElement?.blur?.()
      pointer = event.pointerId
      box.setPointerCapture(pointer)
      if (!strokes.length) {
        const area = box.getBoundingClientRect()
        paper = { width: area.width, height: area.height }
        box.setAttribute('viewBox', `0 0 ${paper.width} ${paper.height}`)
      }
      strokes.push(current = [point(event)])
      draw()
    })
    box.addEventListener('pointermove', event => {
      if (event.pointerId !== pointer) return
      const next = point(event), last = current[current.length - 1]
      if (Math.hypot(next[0] - last[0], next[1] - last[1]) < 2 || strokes.reduce((sum, stroke) => sum + stroke.length, 0) >= 3000) return
      current.push(next)
      draw()
    })
    const lift = event => { if (event.pointerId === pointer) pointer = undefined }
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) box.addEventListener(name, lift)
    const fitted = () => {
      const all = strokes.flat(), edge = 12
      if (!all.length) return []
      const range = axis => all.reduce(([low, high], spot) => [Math.min(low, spot[axis]), Math.max(high, spot[axis])], [Infinity, -Infinity])
      const [left, right] = range(0), [top, bottom] = range(1)
      const scale = Math.min(width / paper.width, (width - 2 * edge) / Math.max(1, right - left), (height - 2 * edge) / Math.max(1, bottom - top))
      return strokes.map(stroke => stroke.map(([x, y]) => [Math.round((x - (left + right) / 2) * scale + width / 2), Math.round((y - (top + bottom) / 2) * scale + height / 2)]))
    }
    const length = lines => lines.reduce((sum, stroke) => sum + stroke.reduce((part, [x, y], index) => part + (index ? Math.hypot(x - stroke[index - 1][0], y - stroke[index - 1][1]) : 0), 0), 0)
    return { box, clear: () => { strokes = []; draw() }, read: () => { const lines = fitted(); return length(lines) >= 120 ? lines : null } }
  }

  function signed(approval) {
    const time = new Date(approval.signedAt).toLocaleString('en-US', { timeZone: 'America/Indiana/Indianapolis', dateStyle: 'long', timeStyle: 'short' })
    show(
      el('div', { class: 'done' }, el('h1', {}, 'Signed, thank you'), el('p', {}, 'Your approval is saved with your order. You can open this link again to see it.')),
      el('div', { class: 'sheet' }, el('p', { class: 'small' }, [approval.customer, approval.appliance, approval.orderNumber && `order ${approval.orderNumber}`].filter(Boolean).join(', ')),
        ...work(approval),
        el('section', {}, el('p', {}, approval.agreement),
          svg('svg', { class: 'signature', viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': `Signature of ${approval.signerName}` }, svg('path', { d: path(approval.strokes || []) })),
          el('p', {}, el('strong', {}, approval.signerName)), el('p', { class: 'small' }, `Signed ${time}, Indianapolis time`)),
        approval.paidNowCents > 0 && el('section', { class: 'plan' }, el('div', { class: 'paid-now' }, el('span', {}, 'Paid so far'), el('b', {}, money(approval.paidNowCents))))))
  }

  function form(approval, notice, kept) {
    const name = el('input', { id: 'name', autocomplete: 'name', maxlength: '120', enterkeyhint: 'done' })
    name.value = kept ? kept.name : approval.customer || ''
    const pad = signaturePad()
    const clear = el('button', { type: 'button' }, 'Clear')
    clear.addEventListener('click', pad.clear)
    const problem = el('p', { class: 'problem', role: 'alert' })
    const noName = 'Please type your full name.', noSignature = 'Please sign in the box above.'
    // A hint goes away as soon as the client does what it asks. Its place stays until the next press, so the field does not move under the finger.
    const answered = text => () => { if (problem.textContent === text) problem.style.visibility = 'hidden' }
    name.addEventListener('input', answered(noName))
    pad.box.addEventListener('pointerdown', answered(noSignature))
    const button = el('button', { class: 'go' }, 'Sign and approve')
    const box = el('form', { novalidate: '' },
      el('p', { class: 'agree' }, approval.agreement),
      el('label', { for: 'name' }, 'Your full name', name),
      el('div', { class: 'pad-head' }, el('span', { id: 'pad-label' }, 'Sign here with your finger'), clear), pad.box, problem, button,
      el('p', { class: 'small' }, 'No payment is taken on this page. We keep your name, signature, the time, this page\'s text, and your network address and browser type with your order.'))
    let busy = false
    box.addEventListener('submit', async event => {
      event.preventDefault()
      if (busy) return
      problem.textContent = problem.style.visibility = ''
      if (name.value.trim().length < 2) { problem.textContent = noName; name.focus(); return }
      const signature = pad.read()
      if (!signature) { problem.textContent = noSignature; return }
      busy = button.disabled = true
      button.textContent = 'Saving...'
      try {
        const answer = await ask('/sign', { version: approval.version, name: name.value, signature })
        render(answer.approval, answer.changed ? 'The repair or its price was just updated. Please read it again and sign.' : '', { name: name.value })
      } catch (error) {
        problem.textContent = error.message
        busy = button.disabled = false
        button.textContent = 'Sign and approve'
      }
    })
    show(notice && el('p', { class: 'notice', role: 'alert' }, notice), el('h1', {}, 'Please review and sign'), who(approval), el('div', { class: 'sheet' }, ...work(approval), box))
  }

  function render(approval, notice, kept) {
    if (approval.status === 'signed') return signed(approval)
    if (approval.status === 'waiting') return form(approval, notice, kept)
    if (approval.status === 'expired') return message('This link has expired', 'Please call us and we will send you a new one.')
    message('Nothing to sign right now', 'This order was changed or closed. Please call us if you have a question.')
  }

  async function open() {
    try { render((await ask('')).approval) } catch (error) {
      if (error.status === 404) message('Link not found', 'Please open the full link from our text message, or call us.')
      else message('The page did not load', error.message, open)
    }
  }
  if (/^[a-z0-9]{24}$/.test(secret)) void open()
  else message('Link not found', 'Please open the full link from our text message, or call us.')
  addEventListener('hashchange', () => location.reload())
})()
