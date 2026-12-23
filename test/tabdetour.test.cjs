const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { promisify } = require('node:util')
const exec = promisify(require('node:child_process').execFile)
const { chromium } = require('playwright')
const { validateKeys, compare, record, run, demoOptions } = require('../src/index.cjs')
const { html, markdown } = require('../src/report.cjs')

let browser, demo
before(async () => {
  demo = await run(demoOptions())
  browser = await chromium.launch({ executablePath: process.env.TABDETOUR_CHROMIUM || undefined })
})
after(async () => { await browser?.close() })

test('the first changed Tab sends focus outside the open dialog', () => {
  assert.equal(demo.first, 4)
  assert.deepEqual(demo.steps.map(s => s.before.label),
    ['Rename', 'Project name', 'Cancel', 'Save', 'Project name'])
  assert.equal(demo.steps[4].after.label, 'Delete project')
  assert.equal(demo.steps[4].after.scope, 'outside')
  assert.match(markdown(demo), /First focus change at step 4/)
})

test('reverse Tab wraps, then Escape restores focus to the trigger', async () => {
  const page = await browser.newPage()
  await page.goto(demoOptions().base)
  const steps = await record(page, { start: '#rename', keys: ['Enter', 'Shift+Tab', 'Escape'] })
  assert.deepEqual(steps.map(s => s.label), ['Rename', 'Project name', 'Save', 'Rename'])
  await page.close()
})

test('rejects incompatible or unsupported input sequences', () => {
  assert.throws(() => compare([{ key: 'Tab' }], [{ key: 'Space' }]), /same keys/)
  assert.throws(() => validateKeys(['Tab', 'hello']), /keys/)
  assert.throws(() => validateKeys(Array(101).fill('Tab')), /keys/)
})

test('a stable tag can preserve identity when button wording changes', async () => {
  const page = await browser.newPage()
  async function trace(word) {
    await page.setContent('<button data-tabdetour="save">' + word + '</button>')
    return record(page, { keys: ['Tab'], settle: 0 })
  }
  const result = compare(await trace('Save'), await trace('Apply'))
  assert.equal(result.first, -1)
  await page.setContent(html(result))
  assert.match(await page.locator('#explanation').innerText(), /Save.*Apply/)
  await page.close()
})

test('identical labels on separate buttons are distinguished', async () => {
  const page = await browser.newPage()
  await page.setContent('<button>Edit</button><button>Edit</button>')
  const steps = await record(page, { keys: ['Tab', 'Tab'], settle: 0 })
  assert.notDeepEqual(steps[1].identity, steps[2].identity)
  await page.close()
})

test('the report displays page labels as text and omits the input value', async () => {
  const page = await browser.newPage()
  await page.setContent('<input value="fixture-secret" aria-label="&lt;/script&gt;&lt;script&gt;window.bad=1&lt;/script&gt;">')
  const trace = await record(page, { keys: ['Tab'] })
  const output = html(compare(trace, trace))
  assert.doesNotMatch(output, /fixture-secret/)
  await page.setContent(output)
  assert.equal(await page.evaluate(() => window.bad), undefined)
  assert.match(await page.locator('#after strong').innerText(), /<script>/)
  assert.equal(await page.locator('h1').innerText(), 'The focus paths match')
  await page.close()
})

test('interactive report replays the steps and fits a 360px screen', async () => {
  const page = await browser.newPage({ viewport: {width: 360, height: 800} })
  await page.setContent(html(demo))
  assert.equal(await page.locator('h1').innerText(), 'Focus left the dialog')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360)
  assert.equal(await page.locator('#after svg text').last().textContent(), 'Delete project')
  await page.locator('nav button').nth(1).click()
  assert.equal(await page.locator('#after strong').textContent(), 'Project name')
  await page.locator('#first').press('Enter')
  assert.equal(await page.locator('#after strong').textContent(), 'Delete project')
  assert.equal(await page.locator('nav button:focus').getAttribute('aria-pressed'), 'true')
  await page.close()
})

test('CLI compares two local servers and exits 0 for a match, 1 for a change', async t => {
  const fixture = await fs.readFile(path.join(__dirname, '../examples/rename.html'))
  async function serve() {
    const server = http.createServer((req, res) => {
      res.writeHead(200, {'Content-Type': 'text/html'})
      res.end(fixture)
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    t.after(() => server.close())
    return 'http://127.0.0.1:' + server.address().port
  }
  const base = await serve()
  const candidate = await serve()
  const out = await fs.mkdtemp(path.join(os.tmpdir(), 'tabdetour-'))
  t.after(() => fs.rm(out, { recursive: true, force: true }))
  const cli = url => exec(process.execPath, [path.join(__dirname, '../src/cli.cjs'), 'compare',
    base, url, '--start', '#rename', '--keys', 'Enter,Tab,Tab,Tab', '--fail-on-change', '--out', out])
  assert.match((await cli(candidate)).stdout, /No focus change detected/)
  await assert.rejects(cli(candidate + '#broken'), { code: 1 })
  assert.equal(JSON.parse(await fs.readFile(path.join(out, 'trace.json'), 'utf8')).first, 4)
  assert.deepEqual((await fs.readdir(out)).sort(), ['index.html', 'summary.md', 'trace.json'])
  assert.match(await fs.readFile(path.join(out, 'summary.md'), 'utf8'), /Project name.*Delete project/)
})

test('CLI reports a setup error separately from a change', async () => {
  await assert.rejects(exec(process.execPath, [path.join(__dirname, '../src/cli.cjs'),
    'compare', 'file:///invalid', 'http://localhost/']), { code: 2 })
})
