import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { loadEnv, type Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

/**
 * Production builds get a Content Security Policy and a referrer policy in
 * index.html: scripts only from this site, data only to this site and the
 * Supabase project, so injected markup can't load or send anything elsewhere.
 * (Not in dev: the dev server injects inline scripts for hot reload.)
 * Headers the host should also send (a <meta> can't set them):
 * frame-ancestors 'none', Strict-Transport-Security, X-Content-Type-Options.
 */
function securityHeaders(supabaseUrl: string | undefined): Plugin {
  const api = supabaseUrl ? new URL(supabaseUrl) : null
  const http = api ? api.origin : ''
  const ws = api ? `${api.protocol === 'https:' ? 'wss:' : 'ws:'}//${api.host}` : ''
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "worker-src 'self' blob:",
    // React sets inline style attributes (grid zoom, popover positions).
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    `img-src 'self' data: blob: ${http}`.trim(),
    `connect-src 'self' ${http} ${ws}`.trim(),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
  return {
    name: 'mena-security-headers',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' },
      { tag: 'meta', attrs: { name: 'referrer', content: 'strict-origin-when-cross-origin' }, injectTo: 'head-prepend' },
    ],
  }
}

export default defineConfig(({ command, mode }) => {
  // Read .env from web/ whichever folder the build is started in; the host's
  // own environment variables still win over the file.
  const env = loadEnv(mode, __dirname, 'VITE_')
  if (command === 'build' && !env.VITE_SUPABASE_URL) {
    // Without it the CSP would block every call to Supabase and nobody could sign in.
    throw new Error('VITE_SUPABASE_URL is not set: add it to web/.env or the build environment.')
  }
  return {
    envDir: __dirname,
    plugins: [react(), tailwindcss(), securityHeaders(env.VITE_SUPABASE_URL)],
    // The quotation parser worker shares chunks with the app, which needs ES-module workers.
    worker: { format: 'es' },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
        exceljs: path.resolve(__dirname, './node_modules/exceljs'),
      },
    },
    test: {
      globals: true,
      environment: 'jsdom',
      setupFiles: ['./src/test/setup.ts'],
      include: ['src/**/*.test.{ts,tsx}'],
    },
  }
})
