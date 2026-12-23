const { readFileSync } = require('node:fs')
const { join } = require('node:path')

const scopes = { page: 'on the page', inside: 'inside the dialog', outside: 'outside the dialog', none: 'on the document' }

function markdown(result) {
  const { steps, first } = result
  const title = first === -1 ? 'No focus change detected' : 'First focus change at step ' + first
  const lines = ['### TabDetour · ' + title, '']
  // Keep arbitrary control labels inside a literal fenced block.
  const safe = str => str.replace(/\x60/g, '’').replace(/[\r\n]/g, ' ')
  const describe = state => safe(state.label + ' (' + state.role + ', ' + scopes[state.scope] + ')')
  lines.push('```text')
  steps.forEach(({ key, before, after, changed }, i) => {
    lines.push((changed ? '* ' : '  ') + i + ' ' + key + '  ' + describe(before) +
      (changed ? ' -> ' + describe(after) : ''))
  })
  lines.push('```', '', 'An asterisk marks a change in the focus target or dialog scope. Review changes with a keyboard.')
  return lines.join('\n') + '\n'
}

function html(result, summary = markdown(result)) {
  const template = readFileSync(join(__dirname, 'report.html'), 'utf8')
  // A label containing a closing script tag must stay inside the JSON block.
  const data = JSON.stringify({ ...result, markdown: summary }).replace(/</g, '\\u003c')
  return template.replace('/*TRACE_DATA*/', () => data)
}
module.exports = { html, markdown }
