import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Cloudflare Pages exposes CF_PAGES_BRANCH during its build.
// Select the service by deployment branch without relying on Pages dashboard
// variables, which are scoped separately to Production and Preview.
const pagesBranch = process.env.CF_PAGES_BRANCH
const isPagesBuild = typeof pagesBranch === 'string' && pagesBranch.length > 0
const isProductionPagesBuild = pagesBranch === 'main'

export default defineConfig({
  base: './',
  plugins: [react()],
  ...(isPagesBuild
    ? {
        define: {
          'import.meta.env.VITE_APP_ENV': JSON.stringify(
            isProductionPagesBuild ? 'production' : 'test',
          ),
          'import.meta.env.VITE_BACKUP_WORKER_URL': JSON.stringify(
            isProductionPagesBuild
              ? 'https://sam-travels-backup.amtalwalkar.workers.dev'
              : 'https://sam-travels-backup-test.amtalwalkar.workers.dev',
          ),
        },
      }
    : {}),
  server: {
    host: '0.0.0.0',
  },
  build: {
    sourcemap: false,
  },
})
