import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// The server of the directory runs on :8190 in development. Everything it
// answers is proxied, so that the browser talks to one origin: the API, and
// the stable addresses of the directory protocol that a verifier reads.
const api = process.env.API_URL ?? 'http://127.0.0.1:8190'

/**
 * The built site states what it may load: itself, and nothing else. Scripts and
 * fonts come from the site, requests go to the site, nothing is embedded.
 * Styles set on elements are allowed, since the pages place their drawings that
 * way. Not applied in development, where Vite injects a script of its own.
 */
function policy(): Plugin {
  const csp = ["default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:", "font-src 'self'", "connect-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'"].join('; ')
  return {
    name: 'aos-content-security-policy',
    apply: 'build',
    transformIndexHtml: (html) => html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`),
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), policy()],
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, './src') },
  },
  server: {
    port: 5183,
    proxy: {
      '/api': api,
      '/keys': api,
      '/organisations': api,
      '/snapshot.json': api,
      '/log.json': api,
      '/.well-known': api,
    },
  },
})
