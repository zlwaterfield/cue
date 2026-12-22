import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const { version } = JSON.parse(readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf8')) as { version: string }

export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(import.meta.dirname, '../../core'),
      '@renderer': resolve(import.meta.dirname, '../desktop/src/renderer/src')
    },
    // The core and the renderer sit outside this folder; the packages they import are the
    // ones installed for this app, as in the Mac app's and the iPhone app's configs.
    dedupe: ['react', 'react-dom', '@supabase/supabase-js', 'fractional-indexing']
  },
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  // SQLite finds its .wasm next to its own module, which pre-bundling would move.
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  worker: { format: 'es' },
  server: { fs: { allow: ['../..'] } },
  // Each line is a `plaintext-only` editable, which Firefox has had since 136.
  build: { target: ['chrome140', 'safari17', 'firefox136'] }
})
