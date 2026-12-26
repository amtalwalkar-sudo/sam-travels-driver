import { resolve } from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    outDir: resolve(
      process.cwd(),
      'android/app/src/main/assets/overlay-engine',
    ),
    emptyOutDir: false,
    minify: true,
    lib: {
      entry: resolve(process.cwd(), 'src/overlay-engine/entry.ts'),
      name: 'SamTravelsOverlayEngine',
      formats: ['iife'],
      fileName: () => 'engine.js',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
})
