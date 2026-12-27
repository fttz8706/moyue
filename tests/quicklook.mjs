import {build} from 'esbuild'
import assert from 'node:assert/strict'
import {runInNewContext} from 'node:vm'
import {readFile} from 'node:fs/promises'
const source=process.env.QL_SCRIPT ? await readFile(process.env.QL_SCRIPT,'utf8') :
  (await build({entryPoints:['quicklook/preview.js'],write:false,bundle:true,minify:true,format:'iife',target:'safari15',footer:{js:'globalThis.result;'}})).outputFiles[0].text
const markdownText='# 标题\n\n**文字**\n下一行\n\n<script>throw Error("bad")</script>\n\n![图](https://example.com/p.png)\n\n[链接](https://example.com)\n\n|甲|乙|\n|---|---|\n|3|4|'
const preview=(markdownText,imageLabel)=>runInNewContext(source,{markdownText,imageLabel},{timeout:10000})
const html=preview(markdownText)
assert.match(html,/<h1>标题<\/h1>/)
assert.match(html,/<strong>文字<\/strong><br>\n下一行/)
assert.match(html,/<table>/)
assert.doesNotMatch(html,/<script|<img|https:\/\/example.com/)
const doc=preview('---\ntitle: 中文注释\n---\n\n# Field Notes\n\n![](private.png)','Image')
assert.match(doc,/<html lang="en">/)
assert.match(doc,/<p>Image<\/p>/)
assert.doesNotMatch(doc,/中文注释|private.png/)
const chinese=preview('# 墨阅笔记\n\n![](missing.png)','图片')
assert.match(chinese,/<html lang="zh-CN">/)
assert.match(chinese,/<p>图片<\/p>/)
assert.match(preview('```\nplain code only\n```'),/<html lang="und">/)
assert.match(preview('# Welcome\n\n![](missing.png)','<img src="foo">'),/&lt;img/)
console.log('PASS Quick Look JavaScript, English and Chinese labels, content language, markup and remote content checks')
