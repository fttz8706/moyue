import { build } from 'esbuild'
// One lazily loaded copy of the initials dictionary, shared by the search
// worker and its fallback. Opening an ordinary file never executes it.
await build({
  stdin:{contents:"export {pinyin} from 'pinyin-pro'", resolveDir:process.cwd()},
  bundle:true, minify:true, format:'cjs',platform:'node',target:'node22',
  outfile:'dist/native/pinyin.cjs'
})
// Keep the legacy Chinese encoding tables off the normal reading path.
await build({
  stdin:{contents:"export {encode} from 'iconv-lite'", resolveDir:process.cwd()},
  bundle:true, minify:true, format:'cjs',platform:'node',target:'node22',
  outfile:'dist/native/encoding.cjs'
})
await build({
  entryPoints: ['native/main.ts', 'native/preload.ts', 'native/search-worker.ts'],
  bundle: true, format: 'cjs', platform: 'node', target: 'node22',
  supported:{'dynamic-import':false},
  plugins:[{name:'local-pinyin',setup(api){
    api.onResolve({filter:/^pinyin-pro$/},()=>({path:'./pinyin.cjs',external:true}))
    api.onResolve({filter:/^iconv-lite$/},()=>({path:'./encoding.cjs',external:true}))
  }}],
  outdir: 'dist/native', outExtension: {'.js': '.cjs'}, external:['electron']
})
