import { build } from 'esbuild'
await build({
  entryPoints: ['native/main.ts', 'native/preload.ts'],
  bundle: true, format: 'cjs', platform: 'node', target: 'node22',
  outdir: 'dist/native', outExtension: {'.js': '.cjs'}, external:['electron']
})
