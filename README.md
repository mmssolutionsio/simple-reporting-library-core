# @simple-reporting/core

Simple Reporting Library 2: Nuxt module, `srl` CLI and the non-Nuxt build targets
(Livingdocs editor design, PDF/PDFreactor, Word, XBRL).

> Alpha. Create a project with `npm create @simple-reporting@alpha <folder>`.

```ts
// nuxt.config.ts
export default defineNuxtConfig({ modules: ['@simple-reporting/core'] })
```

| Command | Purpose |
|---|---|
| `srl dev [--preview]` | Dev server |
| `srl build [version] [-t app,editor,pdf,word,xbrl]` | Preview app for nswow (`dist/app.zip`), design (`dist/design.zip`), pdf, word, xbrl |
| `srl build -t generate --base /path/` | Static site from `data/` (run by nswow) |
| `srl data import <zip\|folder>` | Data of a downloaded nswow preview into `data/` |
| `srl add\|remove components\|groups`, `srl create component\|group` | Livingdocs components |
| `srl update [--check]`, `srl doctor` | Updates, checks |

## Dev view

`srl dev` serves `/<locale>/dev` to try out components (SRL 1 `DevView`). It renders
`app/views/DevView.vue` (restart `srl dev` after creating it), otherwise a placeholder. The page is
not part of any build.

## SRL tab in the Nuxt DevTools

In `srl dev` the Nuxt DevTools get a pinned **SRL** tab (SRL 1 DevTools): viewport and
breakpoints, grid, spacer, colors and typography of `srl.config` (typography with a sample per
style). From the tab you switch a grid overlay and a viewport badge on the page; a click on the
badge toggles the grid directly, a right-click (long press on touch) copies the current breakpoint to the clipboard, dragging moves it (it snaps to the nearest edge like the DevTools button). The tab bar stays at the top of the panel while scrolling and scrolls sideways on narrow panels. Plain components, the theme follows the DevTools. Dev only,
never in a build; turn it off with `SRL_DISABLE_DEVTOOLS=true` (SRL 1
`VITE_DISABLE_SRL_DEVTOOLS` works too).

## Rewriting article HTML

The Nitro runtime hook `srl:article:html` runs before an article is turned into the render
tree (prerender and dev server, not in preview mode). Change `ctx.html` in place:

```ts
// server/plugins/articleHtml.ts
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('srl:article:html', (ctx) => {
    ctx.html = ctx.html.replaceAll('&nbsp;', ' ')
  })
})
```

## Code completion for `@use 'srl'`

`srl dev` and `srl build` write the generated SCSS module to `srl/` in the project
(gitignored, do not edit). It is a real folder, so IDEs resolve `@use 'srl'`,
`@use 'srl/typography'` and `@use 'srl/fa'` without the Vite alias:

- **PhpStorm/WebStorm:** works without setup (the project root is searched).
- **VS Code:** install [Some Sass](https://marketplace.visualstudio.com/items?itemName=SomewhatStationery.some-sass)
  and set `"somesass.workspace.loadPaths": ["."]` (new projects get this in `.vscode/`).

TypeScript: Nuxt writes the aliases (`#composables`, `#imports`, `~`, `@`) to `.nuxt/tsconfig.app.json`;
core adds `livingdocs/` to it, so aliases and auto-imports also work in the livingdocs components
(VS Code needs the Vue extension).

`useI18n` is auto-imported (no `import … from 'vue-i18n'` needed). When the project cannot
resolve `vue-i18n` itself (it is a core dependency), core maps it in the generated tsconfig, so
IDEs find its types, including `$t` in templates.

Only `srl/config.scss` differs per target (`$build`, `$size-unit`); each target build rewrites
it and restores the app values afterwards.

## PDF entry and page rules

`pdf/entry.ts` imports the target stylesheet and, as a string, only its compiled `@page` rules
for `PDFPageReferenceColors` (colours of page headers, footers and running elements):

```ts
import '#srl-target-entry'
import pdfPageRules from '#srl-target-entry?srl-page-rules'
```

The complete stylesheet stays in `pdf.css`; components, fonts and tokens are not duplicated in
`pdf.js`. Customer builds extract the `@page` rules of `custom.css` and of every CSS file from
the customer's `public/` folder (stylesheet load order) and prepend them to the generated
`custom.js` (`window.__srlPDFOverlayPageRules`). Deploy the new base `pdf.js` and the rebuilt
customer `custom.js` together.

On `load`, the entry calls `PDFImageFloats` (PDF placement container, image floats, column
reading flow via `PDFColumnReadingFlow`) before `PDFPageReferenceColors`. `PDFNotes` only starts
when the page has notes. All helpers live in `@simple-reporting/core/pdf/`.

When a customer overlay declares its own `@font-face`, the customer XBRL build leaves out the
project text fonts from `app/assets/fonts/` (FontAwesome stays), because XBRL embeds every font
as base64.

## Editor placeholders

Placeholders own their full width and vertical padding (`$placeholder-padding`, spacer `200`
by default); `$placeholder-spacing` controls their outer margins. In the PDF build, the first
block after a forced page or column break loses its top margin.

## Installed under another name (npm alias)

Core and livingdocs may be installed as npm aliases, e.g. from a GitHub Packages registry:
`"@simple-reporting/core": "npm:@acme/srl-core@^2.0.0-alpha.1"`. Imports, `nuxt.config.ts` and
the `node_modules/@simple-reporting/*` folders stay the same. `srl update` asks npm for the
published name (`npm view`, so scoped registries and tokens from `.npmrc` apply), also checks the
dist-tag of an installed prerelease (`alpha`) and keeps the alias when it installs an update.

## Releases

Versions of core, livingdocs and create are kept in lockstep. A tag `v<version>` publishes:
in mmssolutionsio to npm (`publish.yml`, secret `NPM_TOKEN`), in the multivisio copy to GitHub
Packages as `@multivisio/simple-reporting-library-core` (`publish-github-packages.yml`, no secret needed).
