import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '../../../..')

/** Every package `core/` imports. */
function packages(): string[] {
  const found = new Set<string>()
  for (const file of readdirSync(join(root, 'core'), { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.ts')) continue
    const source = readFileSync(join(root, 'core', file), 'utf8')
    for (const [, name] of source.matchAll(/(?:\bfrom |^import |\bimport\()'([^'.][^']*)'/gm)) found.add(name.split('/').slice(0, name.startsWith('@') ? 2 : 1).join('/'))
  }
  return [...found].sort()
}

/** The version an app's lockfile installs for a package it depends on. */
function installed(app: string, name: string): string | undefined {
  const lock = readFileSync(join(root, 'apps', app, 'pnpm-lock.yaml'), 'utf8')
  const escaped = name.replace(/[/\\^$*+?.()|[\]{}]/g, '\\$&')
  return new RegExp(`^ {6}'?${escaped}'?:\\n {8}specifier: .*\\n {8}version: ([^(\\n]+)`, 'm').exec(lock)?.[1]
}

/**
 * The apps install separately, so nothing else stops them running `core/` on different
 * versions of what it imports. If this fails, update the package in every app together.
 */
it('every app has the same version of each package core imports', () => {
  expect(packages()).toEqual(['@supabase/supabase-js', 'fractional-indexing'])
  for (const name of packages()) {
    const versions = Object.fromEntries(['desktop', 'web', 'mobile'].map((app) => [app, installed(app, name)]))
    expect(versions, name).toEqual({ desktop: versions.desktop, web: versions.desktop, mobile: versions.desktop })
    expect(versions.desktop, name).toMatch(/^\d/)
  }
})

it('the server’s functions run the version of fractional-indexing the apps do', () => {
  for (const name of ['mcp', 'share']) {
    const { imports } = JSON.parse(readFileSync(join(root, 'supabase/functions', name, 'deno.json'), 'utf8')) as { imports: Record<string, string> }
    expect(imports['fractional-indexing'], name).toBe(`npm:fractional-indexing@${installed('desktop', 'fractional-indexing')}`)
  }
})
