import { defineConfig } from 'vite'
import { thirdPartyLicensesPlugin } from './server/build/third-party-licenses'

// The packaged local server: self-contained files that run on plain Node 22
// with no node_modules. Every dependency is bundled in. server.mjs is the
// small supervisor the launcher starts (entry.ts); it loads the server, in
// app.mjs, only in the process it starts for it.
export default defineConfig({
  plugins: [
    // The bundled libraries' licence texts, from what the build put in.
    thirdPartyLicensesPlugin({
      where: 'the Steerloom server on your computer',
      root: process.cwd(),
    }),
  ],
  publicDir: false,
  ssr: { noExternal: true, target: 'node' },
  build: {
    ssr: 'server/local/entry.ts',
    outDir: 'dist-local',
    emptyOutDir: true,
    sourcemap: false,
    target: 'node22',
    // undici probes node:sqlite lazily inside try/catch; keep it lazy so the
    // server still starts on Node builds without it.
    commonjsOptions: { ignore: ['node:sqlite'] },
    rollupOptions: {
      output: {
        entryFileNames: 'server.mjs',
        chunkFileNames: '[name].mjs',
        // The supervisor's own code in a small file of its own; everything
        // else in app.mjs, which only the server process loads.
        manualChunks: (id) =>
          /server\/local\/entry\.ts$/.test(id)
            ? undefined
            : /server\/(?:local\/(?:supervisor|start-code|stop|home|cli)|http\/(?:local-env|release))\.ts$/.test(
                  id,
                )
              ? 'supervisor'
              : 'app',
        format: 'es',
        banner:
          "import { createRequire as __steerloomRequire } from 'node:module';\nconst require = __steerloomRequire(import.meta.url);",
      },
    },
  },
})
