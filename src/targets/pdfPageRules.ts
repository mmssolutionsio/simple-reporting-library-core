import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import postcss from 'postcss'
import type { Plugin } from 'vite'

/** Extracts the compiled @page rules, without component, font or token CSS. */
export function extractPdfPageRules(css: string): string {
  const pages = postcss.root()
  postcss.parse(css).walkAtRules('page', (rule) => {
    const clone = rule.clone()
    clone.raws.before = ''
    clone.walkComments((comment) => {
      comment.remove()
    })
    pages.append(clone)
  })
  return pages.toString()
}

function queryOf(id: string): URLSearchParams | undefined {
  const index = id.indexOf('?')
  return index === -1 ? undefined : new URLSearchParams(id.slice(index + 1))
}

/**
 * `import rules from '#srl-target-entry?srl-page-rules'` → the @page rules of the compiled
 * stylesheet as a string (PDFPageReferenceColors reads the running elements from them).
 */
export function pdfPageRulesPlugin(): Plugin {
  return {
    name: 'srl-pdf-page-rules',
    enforce: 'pre',
    async resolveId(id, importer) {
      const params = queryOf(id)
      if (!params?.has('srl-page-rules') || params.has('inline')) return
      const resolved = await this.resolve(id.slice(0, id.indexOf('?')), importer, { skipSelf: true })
      if (!resolved) return
      params.set('inline', '')
      return `${resolved.id}?${params.toString()}`
    },
  }
}

/** Runs after Vite's CSS plugin, which exports the compiled CSS of `?inline` as a string. */
export function pdfPageRulesTransformPlugin(): Plugin {
  return {
    name: 'srl-pdf-page-rules:transform',
    enforce: 'post',
    transform(code, id) {
      if (!queryOf(id)?.has('srl-page-rules')) return
      const match = /export default ("(?:[^"\\]|\\.)*")/.exec(code)
      if (!match) this.error('SRL page rules require a compiled inline CSS export.')
      const css = JSON.parse(match![1]!) as string
      return { code: `export default ${JSON.stringify(extractPdfPageRules(css))};`, map: { mappings: '' } }
    },
  }
}

const OVERLAY_HEADER = /^\/\* SRL PDF overlay page rules \*\/\nwindow\.__srlPDFOverlayPageRules = [^\n]*;\n/

/**
 * Writes the @page rules of a customer's overlay stylesheets (in PDFreactor load order, base
 * pdf.css excluded) to the head of `<target>/custom.js`, for PDFPageReferenceColors.
 */
export function writePdfOverlayPageRules(pdfDir: string, cssReferences: string[], targetDir: string): void {
  const rules = cssReferences
    .slice(1)
    .map((reference) => extractPdfPageRules(readFileSync(join(pdfDir, reference), 'utf8')))
    .join('\n')
  const scriptPath = join(targetDir, 'custom.js')
  const existing = existsSync(scriptPath) ? readFileSync(scriptPath, 'utf8') : ''
  const body = existing.replace(OVERLAY_HEADER, '')
  writeFileSync(scriptPath, `/* SRL PDF overlay page rules */\nwindow.__srlPDFOverlayPageRules = ${JSON.stringify(rules)};\n${body}`)
}

/** Icon fonts stay in the customer XBRL even when the customer brings its own text fonts. */
const KEPT_PROJECT_FONTS = /\/app\/assets\/fonts\/FontAwesome\//i
const PROJECT_FONTS = /\/app\/assets\/fonts\//

function stripComments(scss: string): string {
  return scss.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

/** Whether a customer overlay declares its own fonts (an @font-face in any of its SCSS/CSS files). */
export function customerDeclaresFonts(customerDir: string): boolean {
  const walk = (dir: string): boolean =>
    readdirEntries(dir).some(({ full, isDir, name }) =>
      isDir
        ? name !== 'node_modules' && walk(full)
        : /\.(scss|css)$/.test(name) && /@font-face\b/.test(stripComments(readFileSync(full, 'utf8'))),
    )
  return walk(customerDir)
}

/** Removes the project text fonts (app/assets/fonts/**, e.g. Inter) from an XBRL entry; FontAwesome stays. */
export function withoutProjectTextFonts(xbrlEntry: string): string {
  return xbrlEntry
    .split('\n')
    .filter((line) => !PROJECT_FONTS.test(line) || KEPT_PROJECT_FONTS.test(line))
    .join('\n')
}

function readdirEntries(dir: string) {
  return readdirSync(dir).map((name) => {
    const full = join(dir, name)
    return { name, full, isDir: statSync(full).isDirectory() }
  })
}
