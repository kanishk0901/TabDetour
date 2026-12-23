const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
const path = require('node:path')
const { isDeepStrictEqual } = require('node:util')

const keysAllowed = new Set([
  'Tab', 'Shift+Tab', 'Enter', 'Space', 'Escape', 'ArrowUp', 'ArrowDown',
  'ArrowLeft', 'ArrowRight', 'Home', 'End'
])

function validateKeys(keys) {
  if (!Array.isArray(keys) || !keys.length || keys.length > 100 || keys.some(k => !keysAllowed.has(k))) {
    throw new Error('Use 1–100 keys chosen from ' + [...keysAllowed].join(', '))
  }
}

// Playwright serializes this function, so its helpers must live inside it.
function sampleFocus() {
  const focused = document.activeElement
  const clean = str => (str || '').replace(/\s+/g, ' ').trim().slice(0, 64)

  function role(el) {
    if (el.getAttribute('role')) return clean(el.getAttribute('role'))
    if (el.localName === 'input') {
      return ['text', 'email', 'password', 'search', 'tel', 'url'].includes(el.type) ? 'textbox' : el.type
    }
    if (el.localName === 'a') return 'link'
    if (el.localName === 'textarea') return 'textbox'
    return el.localName
  }

  function label(el) {
    const referenced = (el.getAttribute('aria-labelledby') || '').split(/\s+/)
      .map(id => document.getElementById(id)?.innerText).filter(Boolean).join(' ')
    const itemText = el.matches('button, a, [role="button"], [role="link"], [role="tab"]')
      ? el.innerText : ''
    return clean(referenced || el.getAttribute('aria-label') || el.labels?.[0]?.innerText ||
      itemText || el.getAttribute('title') || el.id) || role(el)
  }

  function visible(el) {
    const box = el.getBoundingClientRect()
    return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility === 'visible'
  }

  function box(el) {
    const r = el.getBoundingClientRect()
    return [r.left, r.top, r.width, r.height].map(Math.round)
  }

  const dialogs = document.querySelectorAll('dialog[open], [role="dialog"], [role="alertdialog"]')
  const modal = [...dialogs].findLast(el => el.matches(':modal, [aria-modal="true"]') && visible(el))
  const none = !focused || focused === document.body || focused === document.documentElement
  let scope = 'page'
  if (none) scope = 'none'
  else if (modal) scope = modal.contains(focused) ? 'inside' : 'outside'

  const candidates = [...document.querySelectorAll(
    'a[href], button, input, textarea, select, summary, [tabindex], [contenteditable="true"]'
  )].filter(visible)
  if (!none && !candidates.includes(focused)) candidates.push(focused)
  const controls = candidates.map(el => ({
    label: label(el), role: role(el), box: box(el), active: el === focused,
    inModal: Boolean(modal?.contains(el))
  }))
  const current = controls.find(c => c.active)
  let identity = null
  if (current) {
    const tag = focused.getAttribute('data-tabdetour')?.trim()
    const same = controls.filter(c => c.label === current.label && c.role === current.role)
    identity = tag ? ['tag', tag] : [current.role, current.label, same.indexOf(current)]
  }

  const inFrame = c => {
    const [x, y, width, height] = c.box
    return x < innerWidth && y < innerHeight && x + width > 0 && y + height > 0
  }
  // Reserve the last spot for the focused control even on a crowded page.
  const shown = controls.filter(c => inFrame(c) && !c.active).slice(0, 79)
  if (current && inFrame(current)) shown.push(current)
  return {
    identity, scope, label: current?.label || 'No control', role: current?.role || 'document',
    viewport: [innerWidth, innerHeight], controls: shown,
    modal: modal ? { label: label(modal), box: box(modal) } : null
  }
}

async function record(page, { start, keys, settle = 80 }) {
  validateKeys(keys)
  if (!Number.isInteger(settle) || settle < 0 || settle > 10000) {
    throw new Error('Expected a whole number of milliseconds between 0 and 10000')
  }
  if (start) {
    const trigger = page.locator(start)
    await trigger.focus({ timeout: 5000 })
    if (!(await trigger.evaluate(el => el === document.activeElement))) {
      throw new Error('Start selector did not receive focus')
    }
  }
  const steps = []
  for (const key of ['Start', ...keys]) {
    if (key !== 'Start') await page.keyboard.press(key)
    if (settle) await page.waitForTimeout(settle)
    steps.push({ key, ...await page.evaluate(sampleFocus) })
  }
  return steps
}

function compare(before, after) {
  if (!before.length || before.length !== after.length || before.some((s, i) => s.key !== after[i].key)) {
    throw new Error('Both paths must use the same keys')
  }
  const steps = before.map((a, i) => {
    const b = after[i]
    const changed = a.scope !== b.scope || !isDeepStrictEqual(a.identity, b.identity)
    return { key: a.key, before: a, after: b, changed }
  })
  return { first: steps.findIndex(s => s.changed), steps }
}

async function run({ base, candidate, keys, start, settle, viewport = { width: 1280, height: 800 } }) {
  const browser = await chromium.launch({ executablePath: process.env.TABDETOUR_CHROMIUM || undefined })
  try {
    async function visit(url) {
      const page = await browser.newPage({ viewport, acceptDownloads: false })
      try {
        const response = await page.goto(url, { timeout: 20000 })
        if (response && !response.ok()) throw new Error('Page returned HTTP ' + response.status())
        return await record(page, { start, keys, settle })
      } finally {
        await page.close()
      }
    }
    return compare(await visit(base), await visit(candidate))
  } finally {
    await browser.close()
  }
}

function demoOptions() {
  const base = pathToFileURL(path.resolve(__dirname, '../examples/rename.html')).href
  return { base, candidate: base + '#broken', start: '#rename',
    keys: ['Enter', 'Tab', 'Tab', 'Tab'], viewport: { width: 800, height: 420 }, settle: 20 }
}
module.exports = { compare, record, run, demoOptions, validateKeys }
