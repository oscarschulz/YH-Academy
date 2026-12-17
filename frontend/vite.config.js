import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { createHomepageShell, HOMEPAGE_SHELL_FILE } from './homepage-shell.mjs'

const backendTarget = 'http://localhost:3000'


const LEGACY_REFERENCE_ARTIFACTS = [
  'internal/ai-nurture.html',
  'internal/ai-nurture.css',
  'internal/ai-nurture.js',
  'apply.html',
  'dashboard.html',
  'academy.html',
  'plaza.html',
  'federation.html',
  'business-chats.html',

  'js/apply.js',
  'js/dashboard.js',
  'js/academy.js',
  'js/plaza.js',
  'js/federation.js',
  'js/business-chats.js',
  'js/yh-division-tutorials.js',

  'css/plaza.css',
  'css/federation.css',
  'css/business-chats.css',
  'css/style.css',
  'css/yh-tailwind.css',
  'css/yhu-game-system.css',
  'css/dashboard-mobile.css',
  'css/yh-division-tutorials.css',
]

function stripLegacyReferenceArtifacts() {
  let resolvedConfig

  return {
    name:
      'yhu-strip-legacy-reference-artifacts',

    apply:
      'build',

    configResolved(config) {
      resolvedConfig = config
    },

    async closeBundle(error) {
      if (error || resolvedConfig.build.write === false) return

      const {
        cp,
        lstat,
        readFile,
        rm,
        writeFile,
      } =
        await import(
          'node:fs/promises'
        )

      const {
        resolve,
        relative,
      } =
        await import(
          'node:path'
        )

      const distDir = resolve(resolvedConfig.root, resolvedConfig.build.outDir)
      const publicDir = resolvedConfig.publicDir

      if (distDir !== resolve(resolvedConfig.root, 'dist') ||
          (await lstat(distDir)).isSymbolicLink()) {
        throw new Error('[YHU Vite] Refusing to package assets outside the standard generated dist directory.')
      }

      // Runtime uploads stay on the backend; only static public assets ship.
      if (publicDir) {
        await cp(publicDir, distDir, {
          recursive: true,
          force: false,
          filter: (source) => relative(publicDir, source).toLowerCase() !== 'uploads',
        })
      }

      // Fail closed if an old or separately copied upload directory remains.
      try {
        await lstat(resolve(distDir, 'uploads'))
        throw new Error('[YHU Vite] Uploads found in dist. Rebuild into a clean output directory.')
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }

      for (
        const relativePath
        of LEGACY_REFERENCE_ARTIFACTS
      ) {
        await rm(
          resolve(
            distDir,
            relativePath,
          ),
          {
            force: true,
          },
        )
      }

      const spaShell = await readFile(resolve(distDir, 'index.html'), 'utf8')
      await writeFile(resolve(distDir, HOMEPAGE_SHELL_FILE), createHomepageShell(spaShell), 'utf8')

      console.log(
        '[YHU Vite] Legacy reference artifacts excluded from production bundle.',
      )
    },
  }
}

/* YHU_STRIP_LEGACY_REFERENCE_ARTIFACTS */

export default defineConfig({
  plugins: [
    react(),
    stripLegacyReferenceArtifacts(),
  ],

  // Temporary migration bridge:
  // reuse the existing YHU public assets directly.
  publicDir: './web-public',
  build: { copyPublicDir: false },

  server: {
    port: 5173,

    proxy: {
      '/uploads': { target: "http://localhost:3000", changeOrigin: true },
      '^/admin(?:/|$)': { target: backendTarget, changeOrigin: true },
      '/api': {
        target: backendTarget,
        changeOrigin: true,
      },

      '/socket.io': {
        target: backendTarget,
        changeOrigin: true,
        ws: true,
      },
    },
  },
})
