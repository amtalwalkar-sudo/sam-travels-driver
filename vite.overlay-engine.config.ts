import { defineConfig } from 'vite'

export default defineConfig({
  build: {
    outDir: 'android/app/src/main/assets/overlay-engine',
    emptyOutDir: false,
    minify: true,
    lib: {
      entry: 'src/overlay-engine/entry.ts',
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
