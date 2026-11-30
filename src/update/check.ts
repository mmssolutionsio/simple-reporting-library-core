import { execFile } from 'node:child_process'
import semver from 'semver'

export interface InstalledPackage {
  /** Dependency name in the project (node_modules folder). */
  name: string
  version: string
  /** Published name when installed as an npm alias (`npm:@acme/srl-core@…`). */
  source?: string
}

export interface UpdateInfo {
  name: string
  current: string
  latest: string
  type: 'major' | 'minor' | 'patch' | 'prerelease'
  source?: string
}

/** Latest version of a published package for the installed one (undefined when unknown/offline). */
export type FetchLatest = (name: string, current: string) => Promise<string | undefined>

/**
 * The newest version among `latest` and the dist-tag of the installed prerelease channel
 * (`2.0.0-alpha.1` also looks at `alpha`, the packages are published with `--tag alpha`).
 */
export function pickLatest(distTags: Record<string, string>, current: string): string | undefined {
  const channel = semver.prerelease(current)?.[0]
  const candidates = [distTags.latest, typeof channel === 'string' ? distTags[channel] : undefined].filter(
    (v): v is string => !!v && !!semver.valid(v),
  )
  return candidates.sort(semver.rcompare)[0]
}

/**
 * Asks npm itself (`npm view <name> dist-tags`), so scoped registries and tokens from `.npmrc`
 * apply, e.g. GitHub Packages (`@acme:registry=https://npm.pkg.github.com`).
 */
export const fetchLatestFromRegistry: FetchLatest = (name, current) =>
  new Promise((resolve) => {
    execFile(
      process.platform === 'win32' ? 'npm.cmd' : 'npm',
      ['view', name, 'dist-tags', '--json'],
      { timeout: 8000, shell: process.platform === 'win32' },
      (error, stdout) => {
        if (error) return resolve(undefined)
        try {
          resolve(pickLatest(JSON.parse(stdout) as Record<string, string>, current))
        } catch {
          resolve(undefined)
        }
      },
    )
  })

/** Compares installed versions with the registry using semver (SRL 1 missed minor/major updates). */
export async function checkUpdates(packages: InstalledPackage[], fetchLatest: FetchLatest = fetchLatestFromRegistry): Promise<UpdateInfo[]> {
  if (process.env.SRL_NO_UPDATE_CHECK === '1') return []
  const results = await Promise.all(
    packages.map(async ({ name, version, source }) => {
      const latest = await fetchLatest(source ?? name, version)
      if (!latest || !semver.valid(latest) || !semver.valid(version) || !semver.gt(latest, version)) return undefined
      const diff = semver.diff(version, latest)
      const type: UpdateInfo['type'] = diff === 'major' || diff === 'premajor' ? 'major' : diff === 'minor' || diff === 'preminor' ? 'minor' : diff === 'patch' || diff === 'prepatch' ? 'patch' : 'prerelease'
      return { name, current: version, latest, type, ...(source ? { source } : {}) }
    }),
  )
  return results.filter((r): r is UpdateInfo => !!r)
}
