import {build} from 'esbuild'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {readFile} from 'node:fs/promises'
const source=process.env.QL_SCRIPT ? await readFile(process.env.QL_SCRIPT,'utf8') :
  (await build({entryPoints:['quicklook/preview.js'],write:false,bundle:true,minify:true,format:'iife',target:'safari15',footer:{js:'globalThis.result;'}})).outputFiles[0].text
const markdownText='# 标题\n\n**文字**\n下一行\n\n<script>throw Error("bad")</script>\n\n![图](https://example.com/p.png)\n\n[链接](https://example.com)\n\n|甲|乙|\n|---|---|\n|3|4|'
const html=runInNewContext(source,{markdownText},{timeout:3000})
assert.match(html,/<h1>标题<\/h1>/)
assert.match(html,/<strong>文字<\/strong><br>\n下一行/)
assert.match(html,/<table>/)
assert.doesNotMatch(html,/<script|<img|https:\/\/example.com/)
console.log('PASS Quick Look JavaScript in isolated context, markup and remote content checks')
