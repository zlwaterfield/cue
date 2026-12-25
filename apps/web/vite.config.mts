import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

// The web app has no releases of its own: it's the Mac app's code, as of a commit.
const mac = JSON.parse(readFileSync(resolve(import.meta.dirname, '../desktop/package.json'), 'utf8')) as { version: string }
const commit = process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7)
const version = commit ? `${mac.version} (${commit})` : mac.version

/** Says which version the site is at, for pages that have been open a while (`src/updates.ts`). */
const versionFile: Plugin = {
  name: 'version-file',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) })
  }
}

/**
 * Cue can't open before the worker and SQLite have arrived, and the browser only finds out
 * about each from the one before. Naming them in the page fetches them alongside its script.
 *
 * `theme.js` moves to the end of the head, where it still runs before anything is drawn. A page
 * with its policy in a `<meta>` isn't scanned ahead, so whatever came after that script waited for it.
 */
const preloadStorage: Plugin = {
  name: 'preload-storage',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(html, { bundle }) {
      const theme = '    <script src="/theme.js"></script>\n'
      if (!html.includes(theme)) throw new Error('index.html no longer loads /theme.js as this expects')
      const preloads = [/\/worker-[^/]+\.js$/, /\/sqlite3-[^/]+\.wasm$/].map((pattern) => {
        const file = Object.keys(bundle ?? {}).find((name) => pattern.test(name))
        if (!file) throw new Error(`Nothing to preload matches ${pattern}`)
        return `    <link rel="preload" as="fetch" crossorigin href="/${file}">\n`
      })
      return html.replace(theme, '').replace('  </head>', `${preloads.join('')}${theme}  </head>`)
    }
  }
}

/**
 * `vite preview`, and so the tests, answers with the headers in vercel.json, naming this
 * build's sync server in place of Cue's. The worker is the only part that may reach it: a
 * worker follows its own script's policy, not the page's.
 */
function vercelHeaders(server: string): Plugin {
  const { headers } = JSON.parse(readFileSync(resolve(import.meta.dirname, 'vercel.json'), 'utf8')) as {
    headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>
  }
  const host = server.replace(/^https?:/, '')
  const socket = server.startsWith('http:') ? 'ws:' : 'wss:'
  return {
    name: 'vercel-headers',
    configurePreviewServer({ middlewares }) {
      middlewares.use((request, response, next) => {
        for (const rule of headers) {
          if (!new RegExp(`^${rule.source}$`).test(request.url ?? '')) continue
          for (const { key, value } of rule.headers) {
            response.setHeader(key, server ? value.replace(/https:\/\/\S+\.supabase\.co/, server).replace(/wss:\/\/\S+\.supabase\.co/, socket + host) : value)
          }
        }
        next()
      })
    }
  }
}

export default defineConfig(({ mode }) => {
  // The sync server is optional, and set as for the Mac app: CUE_SUPABASE_URL and
  // CUE_SUPABASE_KEY in the environment or in .env.<mode>.local (docs/SYNC.md).
  const env = { ...loadEnv(mode, import.meta.dirname, 'CUE_'), ...process.env }
  // Without a server Cue asks for no account, and keeps notes only in the browser.
  if (process.env.VERCEL && !(env.CUE_SUPABASE_URL && env.CUE_SUPABASE_KEY)) {
    throw new Error('Set CUE_SUPABASE_URL and CUE_SUPABASE_KEY for this environment in Vercel.')
  }
  return {
    resolve: {
      alias: {
        '@shared': resolve(import.meta.dirname, '../../core'),
        '@shared-react': resolve(import.meta.dirname, '../../core-react'),
        '@renderer': resolve(import.meta.dirname, '../desktop/src/renderer/src')
      },
      // The core and the renderer sit outside this folder; the packages they import are the
      // ones installed for this app, as in the Mac app's and the iPhone app's configs.
      dedupe: ['react', 'react-dom', '@supabase/supabase-js', 'fractional-indexing']
    },
    plugins: [react(), versionFile, preloadStorage, vercelHeaders(env.CUE_SUPABASE_URL ?? '')],
    define: {
      __APP_VERSION__: JSON.stringify(version),
      __CUE_SUPABASE_URL__: JSON.stringify(env.CUE_SUPABASE_URL ?? ''),
      __CUE_SUPABASE_KEY__: JSON.stringify(env.CUE_SUPABASE_KEY ?? '')
    },
    // SQLite finds its .wasm next to its own module, which pre-bundling would move.
    optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
    worker: { format: 'es' },
    server: { fs: { allow: ['../..'] } },
    // Each line is a `plaintext-only` editable, which Firefox has had since 136.
    build: { target: ['chrome140', 'safari17', 'firefox136'] }
  }
})
