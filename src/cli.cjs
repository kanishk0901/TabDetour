#!/usr/bin/env node
const { parseArgs } = require('node:util')
const fs = require('node:fs/promises')
const path = require('node:path')
const { run, demoOptions, validateKeys } = require('./index.cjs')
const { html, markdown } = require('./report.cjs')

const help = `TabDetour · Compare keyboard focus on two builds

  node src/cli.cjs demo
  node src/cli.cjs compare BASE_URL CANDIDATE_URL [options]

  --start SELECTOR    Focus one element before pressing keys
  --keys LIST         Comma-separated keys (default Tab,Tab,Tab,Tab,Tab)
  --settle MS         Delay after each step, in milliseconds (default 80)
  --out DIRECTORY     Write index.html, trace.json and summary.md
  --fail-on-change    Return exit status 1 on differences (default report only)

Use only your own local or staging pages with disposable data. Keys can trigger actions.`

function urlForTest(str) {
  const url = new URL(str)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Provide an HTTP(S) test URL without embedded credentials')
  }
  return url.href
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      start: { type: 'string' }, keys: { type: 'string' }, settle: { type: 'string' },
      out: { type: 'string', default: 'tabdetour-report' },
      'fail-on-change': { type: 'boolean' }, help: { type: 'boolean', short: 'h' }
    }
  })
  if (values.help || positionals.length === 0) return console.log(help)
  const [command, base, candidate] = positionals
  const demo = command === 'demo'
  if (demo && positionals.length !== 1) throw new Error(help)
  if (!demo && (command !== 'compare' || positionals.length !== 3)) {
    throw new Error(help)
  }
  const opts = demo ? demoOptions() : {
    base: urlForTest(base), candidate: urlForTest(candidate),
    keys: Array(5).fill('Tab')
  }
  if (values.keys !== undefined) opts.keys = values.keys.split(',').map(key => key.trim())
  if (values.start !== undefined) {
    if (!values.start.trim()) throw new Error('Provide a selector for --start')
    opts.start = values.start
  }
  if (values.settle !== undefined) {
    if (!values.settle.trim()) throw new Error('Provide milliseconds for --settle')
    opts.settle = Number(values.settle)
  }
  validateKeys(opts.keys)

  const result = await run(opts)
  const summary = markdown(result)
  await fs.mkdir(values.out, { recursive: true })
  const save = (file, content) => fs.writeFile(path.join(values.out, file), content)
  await Promise.all([
    save('index.html', html(result, summary)),
    save('summary.md', summary),
    save('trace.json', JSON.stringify(result, null, 2) + '\n')
  ])
  console.log(summary)
  console.log('Report saved in ' + path.resolve(values.out, 'index.html'))
  if (values['fail-on-change'] && result.first >= 0) process.exitCode = 1
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 2
})
