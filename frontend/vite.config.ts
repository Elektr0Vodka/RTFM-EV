import fs from "fs"
import path from "path"
import { defineConfig, searchForWorkspaceRoot, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { precompress } from './src/bundling/precompress'

// The chat emoji picker (frimousse) loads Emojibase data from
// `./emojibase-data/<locale>/{data,messages}.json`. Serve those files from the
// installed emojibase-data package in dev and copy them into the build, so the
// picker never fetches from a public CDN. Only the app's UI locales are shipped.
const EMOJIBASE_FILES = ['en', 'nl', 'de'].flatMap((locale) =>
  ['data.json', 'messages.json'].map((file) => `${locale}/${file}`)
)

function emojibaseData(): Plugin {
  const dataDir = path.resolve(import.meta.dirname, 'node_modules/emojibase-data')
  return {
    name: 'emojibase-data',
    configureServer(server) {
      server.middlewares.use('/emojibase-data', (req, res, next) => {
        const rel = (req.url ?? '').split('?')[0].replace(/^\//, '')
        if (!EMOJIBASE_FILES.includes(rel)) return next()
        res.setHeader('Content-Type', 'application/json')
        res.end(fs.readFileSync(path.join(dataDir, rel)))
      })
    },
    generateBundle() {
      for (const rel of EMOJIBASE_FILES) {
        this.emitFile({
          type: 'asset',
          fileName: `emojibase-data/${rel}`,
          source: fs.readFileSync(path.join(dataDir, rel)),
        })
      }
    },
  }
}

// Dutch and German are separate chunks (src/i18n/catalogs.ts), and the app holds
// its first render until the saved one is in. Write a few lines into index.html
// that ask for that chunk straight away, alongside the main bundle, instead of
// only once the bundle runs. Same storage key as STORAGE_KEY in src/i18n/i18n.ts.
function localePreload(): Plugin {
  return {
    name: 'locale-preload',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const files: Record<string, string> = {}
        for (const chunk of Object.values(ctx.bundle ?? {})) {
          const match =
            chunk.type === 'chunk' &&
            chunk.facadeModuleId?.replace(/\\/g, '/').match(/\/src\/i18n\/locales\/(nl|de)\.json$/)
          if (match) files[match[1]] = `./${chunk.fileName}`
        }
        if (Object.keys(files).length === 0) return
        const script =
          `try{var f=${JSON.stringify(files)}[localStorage.getItem('locale')];` +
          `if(f){var l=document.createElement('link');l.rel='modulepreload';l.href=f;` +
          `document.head.appendChild(l)}}catch(e){}`
        return [{ tag: 'script', children: script, injectTo: 'head' }]
      },
    },
  }
}

// Worktrees may link node_modules (junction/symlink) to a shared checkout. Vite
// resolves the link to its real path, which then sits outside this project and
// is denied for `?worker&url` imports (maplibre worker) unless allowed here.
const FS_ALLOW = [
  searchForWorkspaceRoot(import.meta.dirname),
  fs.realpathSync(path.resolve(import.meta.dirname, 'node_modules')),
]

export default defineConfig({
  base: './',
  plugins: [react(), emojibaseData(), localePreload(), precompress()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  build: {
    outDir: 'dist',
    // Source maps stay out of release builds (size, and the served assets);
    // set FRONTEND_SOURCEMAP=1 for a debug build that has them.
    sourcemap: process.env.FRONTEND_SOURCEMAP === '1',
  },
  server: {
    host: true,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
        ws: true,
      },
      '/docs': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
      '/openapi.json': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
    },
    watch: {
      usePolling: true,
    },
    fs: {
      allow: FS_ALLOW,
    },
  },
})
