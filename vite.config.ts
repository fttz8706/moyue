import { defineConfig } from 'vite'
export default defineConfig({
  base: './',
  build: { assetsInlineLimit: (file) => file.endsWith('.woff2') ? true : undefined, target: 'chrome130', modulePreload: { polyfill: false }, chunkSizeWarningLimit: 1600 }
})
