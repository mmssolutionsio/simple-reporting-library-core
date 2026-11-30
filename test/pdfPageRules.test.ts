import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { build } from 'vite'
import { expect, test } from 'vitest'
import {
  customerDeclaresFonts,
  extractPdfPageRules,
  pdfPageRulesPlugin,
  pdfPageRulesTransformPlugin,
  withoutProjectTextFonts,
  writePdfOverlayPageRules,
} from '../src/targets/pdfPageRules'

const css = `
@font-face { font-family: Example; src: url(example.woff2); }
:root { --unneeded-token: #123456; }
.unrelated-component { padding: 8px; }
/* @page fake {} */
@page { @top-left { content: element(publicationTitle); } }
@media print { @page landscape:left { size: A4 landscape; @bottom-right { content: counter(page); } } }
`

test('extracts only real page rules, including nested named pages', () => {
  const result = extractPdfPageRules(css)
  expect(result).toContain('@page landscape:left')
  expect(result).toContain('element(publicationTitle)')
  expect(result).toContain('counter(page)')
  expect(result).not.toMatch(/font-face|unneeded-token|unrelated-component|fake/)
})

test('Vite keeps the full stylesheet as CSS but bundles only page rules as JS', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'srl-page-rules-')))
  try {
    await writeFile(join(root, 'pdf.css'), css.replace(/@font-face[^}]*}/, ''))
    await writeFile(join(root, 'entry.js'), `import './pdf.css'; export { default } from './pdf.css?srl-page-rules';`)
    const result = await build({
      root,
      configFile: false,
      logLevel: 'silent',
      plugins: [pdfPageRulesPlugin(), pdfPageRulesTransformPlugin()],
      build: { write: false, minify: false, lib: { entry: join(root, 'entry.js'), formats: ['es'], cssFileName: 'pdf' } },
    })
    const output = (Array.isArray(result) ? result : [result]).flatMap((b) => ('output' in b ? b.output : []))
    const script = output.find((item) => item.type === 'chunk')!
    const stylesheet = output.find((item) => item.fileName.endsWith('.css'))!
    expect('code' in script && script.code).toContain('publicationTitle')
    expect('code' in script && script.code).not.toMatch(/unrelated-component|unneeded-token/)
    expect('source' in stylesheet && String(stylesheet.source)).toContain('unrelated-component')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('customer rule data follows CSS configuration order and excludes full CSS', async () => {
  const root = await mkdtemp(join(tmpdir(), 'srl-overlay-rules-'))
  try {
    await mkdir(join(root, 'customer'))
    await writeFile(join(root, 'customer/custom.js'), 'window.customerScriptRan = true;')
    await writeFile(join(root, 'pdf.css'), '@page { @top-left { content: "base"; } }')
    await writeFile(
      join(root, 'customer/custom.css'),
      '.large-component {color:red} @page { @top-left { content: none; } @bottom-right { content: element(publicationTitle); } }',
    )
    await writeFile(join(root, 'customer/extra.css'), '@page { @bottom-right { content: element(extraTitle); } }')
    const refs = ['pdf.css', 'customer/custom.css', 'customer/extra.css']
    writePdfOverlayPageRules(root, refs, join(root, 'customer'))
    // repeated builds replace the generated header instead of duplicating it
    writePdfOverlayPageRules(root, refs, join(root, 'customer'))
    const context = { window: {} as Record<string, unknown> }
    runInNewContext(await readFile(join(root, 'customer/custom.js'), 'utf8'), context)
    expect(context.window.customerScriptRan).toBe(true)
    const rules = context.window.__srlPDFOverlayPageRules as string
    expect(rules).not.toMatch(/large-component|"base"/)
    expect(rules.indexOf('publicationTitle')).toBeLessThan(rules.indexOf('extraTitle'))
    expect(rules).toContain('content: none')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

const xbrlEntry = [
  '@use "../../../srl/config" as *;',
  '@use "@simple-reporting/core/scss/init-root.scss" as *;',
  '@use "../../../app/assets/fonts/Inter/inter.scss" as *;',
  '@use "../../../app/assets/fonts/FontAwesome/font.scss" as *;',
  '@use "../../../app/assets/scss/xbrl.scss" as *;',
  '@use "@simple-reporting/core/scss/xbrl-core-styles.scss" as *;',
].join('\n')

test('customer XBRL: removes project text fonts but keeps FontAwesome and everything else', () => {
  const result = withoutProjectTextFonts(xbrlEntry)
  expect(result).not.toContain('Inter/inter.scss')
  expect(result).toContain('FontAwesome/font.scss')
  expect(result).toContain('app/assets/scss/xbrl.scss')
  expect(result).toContain('xbrl-core-styles.scss')
})

async function withCustomer(files: Record<string, string>, run: (dir: string) => void) {
  const dir = await mkdtemp(join(tmpdir(), 'srl-xbrl-customer-'))
  try {
    for (const [name, content] of Object.entries(files)) {
      await mkdir(join(dir, name, '..'), { recursive: true })
      await writeFile(join(dir, name), content)
    }
    run(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

test('customer XBRL: detects @font-face in nested customer files', () =>
  withCustomer(
    { 'custom.scss': "@use 'scss/fonts';", 'scss/fonts.scss': '@font-face { font-family: X; src: url(./x.woff2); }' },
    (dir) => expect(customerDeclaresFonts(dir)).toBe(true),
  ))

test('customer XBRL: ignores customers without fonts and commented-out @font-face', () =>
  withCustomer({ 'custom.scss': '// @font-face { font-family: X; }\n/* @font-face {} */\n.a { color: red; }' }, (dir) =>
    expect(customerDeclaresFonts(dir)).toBe(false),
  ))
