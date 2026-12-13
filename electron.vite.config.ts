import { randomBytes } from 'node:crypto'
import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import type { Plugin, WebSocketClient } from 'vite'

// electron-vite reloads the window or restarts the app at closeBundle. Hold that
// step while an editor is dirty. Only a boolean travels over the local HMR socket.
const editing = new Map<WebSocketClient, () => void>()
const pending = new Set<() => void>()
function onDraftChange(active: unknown, client: WebSocketClient) {
  if (active === true) {
    if (editing.has(client)) return
    const release = () => {
      client.socket.off('close', release)
      editing.delete(client)
      // React Refresh can tear down and reattach the editor effect in the same render.
      if (!editing.size && pending.size)
        setTimeout(() => {
          if (editing.size) return
          for (const resume of pending) resume()
          pending.clear()
        }, 180)
    }
    editing.set(client, release)
    client.socket.once('close', release)
    if (pending.size) client.send('studio:deferred')
  } else if (active === false) {
    editing.get(client)?.()
  }
}
const deferRestart: Plugin = {
  name: 'studio-defer-restart',
  writeBundle() {
    if (!editing.size) return
    for (const client of editing.keys()) client.send('studio:deferred')
    return new Promise<void>((resolve) => pending.add(resolve))
  }
}

// React Refresh injects a module preamble. Only the loopback development server
// receives a nonce, leaving the CSP of the packaged renderer unchanged.
const nonce = randomBytes(18).toString('base64')
export default defineConfig({
  main: {
    plugins: [deferRestart],
    build: {
      externalizeDeps: true,
      rollupOptions: {
        external: ['electron', 'node:sqlite'],
        output: {
          format: 'cjs'
        }
      }
    }
  },
  preload: {
    plugins: [deferRestart],
    build: {
      externalizeDeps: true,
      rollupOptions: {
        external: ['electron'],
        output: {
          format: 'cjs'
        }
      }
    }
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@shared': resolve('src/shared')
      }
    },
    server: { host: '127.0.0.1', port: 5178 },
    plugins: [
      react(),
      {
        name: 'studio-dev-html',
        apply: 'serve',
        config: () => ({ html: { cspNonce: nonce } }),
        configureServer(server) {
          server.ws.on('studio:draft', onDraftChange)
        },
        transformIndexHtml(html) {
          return html
            .replace(
              "script-src 'self';",
              "script-src 'self' 'nonce-" + nonce + "'; connect-src 'self' ws://127.0.0.1:*;"
            )
            .replace('<title>Studio Planner', '<title>Studio Planner 开发版')
        }
      }
    ]
  }
})
