import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdtemp, writeFile, mkdir, symlink, rm, truncate } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { decodeText,isDocument,linkedPath,readDocument,readImage,recentFiles,safeExternal } from '../native/files'
import { parseMarkdown, wordCount } from '../src/markdown'

const root = await mkdtemp(join(tmpdir(),'moyue-tests-'))
const folder = join(root,'我的 笔记')
const file = join(folder,'入门.md')
await mkdir(folder)
await writeFile(file,'# 入门\n\n中文')
after(async () => rm(root,{force:true,recursive:true}))

test('Markdown variants and plain text',() => {
  for (const ext of ['mD','mdown','markdown','MKD','mkdn','txt']) assert.ok(isDocument('笔记.'+ext))
  for (const ext of ['pdf','html','js','md.exe','']) assert.ok(!isDocument('demo.'+ext))
})
test('UTF-8, BOM, UTF-16 and GB18030',() => {
  assert.deepEqual(decodeText(Buffer.from('\ufeff文档🙂')), {text:'文档🙂',encoding:'UTF-8'})
  const le = Buffer.from('\ufeff测试','utf16le')
  assert.equal(decodeText(le).text,'测试')
  assert.equal(decodeText(le.swap16()).text,'测试')
  assert.deepEqual(decodeText(Buffer.from('d6d0cec4','hex')),{text:'中文',encoding:'GB18030'})
})
test('binary and invalid text rejected',() => {
  assert.throws(()=>decodeText(Buffer.of(2,0,3)),/二进制/)
  assert.throws(()=>decodeText(Buffer.of(255)),/编码/)
})
test('read a UTF-8 file in a path containing spaces and Han characters',async () => {
  const doc = await readDocument(file)
  assert.equal(doc.name,'入门.md')
  assert.equal(doc.text,'# 入门\n\n中文')
  assert.ok(doc.modified>0)
})
test('refuse incorrect type, missing file and large file',async () => {
  await assert.rejects(readDocument('x.txt'),/Markdown/)
  await assert.rejects(readDocument(join(root,'missing.md')),/ENOENT/)
  await assert.rejects(readDocument(join(root,'x.zip')),/Markdown/)
  const huge = join(root,'large.md')
  await writeFile(huge,'')
  await truncate(huge,12*1024*1024+1)
  await assert.rejects(readDocument(huge),/12 MB/)
})
test('linked paths handle URL escapes, hashes, dot segments and invalid schemes',() => {
  assert.equal(linkedPath(file,'../a%20b.md#head'), join(root,'a b.md'))
  assert.equal(linkedPath(file,'./%23title.md'),join(folder,'#title.md'))
  for(const link of ['file:///abc.md','javascript:a.md','/absolute.md','//network/doc.md','a.html','%2Fa.md','%ZZ.md'])
    assert.throws(()=>linkedPath(file,link))
})
test('image loading respects the document folder, extensions and symlinks',async () => {
  const outside=join(root,'private.jpg')
  await writeFile(outside,'outside')
  await writeFile(join(folder,'猫 1.png'),'photo')
  await symlink(outside,join(folder,'cat.png'))
  assert.equal((await readImage(file,'猫%201.png?size=2'))?.toString(),'photo')
  for(const src of ['cat.png','../private.jpg','%2e%2e/private.jpg','/etc/p.png','file:///p.png','a.md','https://example.org/p.png'])
    assert.equal(await readImage(file,src),null)
})
test('external link scheme allowlist',() => {
  for (const url of ['https://example.com','http://example.com','mailto:test@example.org']) assert.ok(safeExternal(url))
  for (const url of ['ftp://example.org','file:///test.md','javascript:alert(1)','data:text/html,hello','https://']) assert.ok(!safeExternal(url))
})
test('recent history deduplicates, orders, validates and limits entries',() => {
  assert.deepEqual(recentFiles([file,12,'no.md','/tmp/run.sh',file]),[file])
  const history = Array.from({length:25},(_,i)=>join(root,i+'.md'))
  const next = recentFiles(history,history[23])
  assert.equal(next.length,20)
  assert.equal(next[0],history[23])
  assert.equal(next[1],history[0])
  assert.deepEqual(recentFiles('bad'),[])
})
test('headings, links, lists, quotations and code',() => {
  const html=parseMarkdown('# Title\n\n> Hello **world**\n\n- item\n\nhttps://example.org\n\n`a<2`')
  for (const expected of ['<h1>Title','<blockquote>','<strong>world','<li>item','href="https://example.org"','a&lt;2'])
    assert.ok(html.includes(expected))
})
test('GFM table, strikethrough, disabled tasks and alert',() => {
  const html=parseMarkdown('|a|b|\n|---|---|\n|A|B|\n\n- [x] done\n- [ ] ~~todo~~\n\n> [!WARNING]\n> text')
  for (const key of ['<table>','checked','disabled','<s>','markdown-alert-warning']) assert.ok(html.includes(key),key)
})
test('footnote ids are local to one document',() => {
  const sample='Hello[^n]\n\n[^n]: world'
  assert.match(parseMarkdown(sample),/href="#fn1"/)
  assert.equal(parseMarkdown(sample),parseMarkdown(sample))
})
test('front matter is escaped, a horizontal line stays a rule',() => {
  assert.match(parseMarkdown('---\ntitle: <img>\n---\n## text'),/title: &lt;img&gt;/)
  assert.match(parseMarkdown('---\nHello\n\n---\n'),/<hr>/)
})
test('single newlines break lines in editor and reader without splitting paragraphs or code',()=>{
  const text='第一行\n第二行  \n第三行\n\n另一段\n\n~~~\na\nb\n~~~'
  const expected='<p>第一行<br>\n第二行<br>\n第三行</p>\n<p>另一段</p>\n<pre><code>a\nb\n</code></pre>\n'
  const lines:number[]=[]
  assert.equal(parseMarkdown(text,lines),expected)
  assert.deepEqual(lines,[1,5,7])
  assert.equal(parseMarkdown(text.replaceAll('\n','\r\n')),expected)
})
test('editor block positions include front matter and preserve the reading HTML',()=>{
  const source='---\ntitle: 参考\n---\n# 标题\n\n段落\n\n- 甲\n- 乙\n\n> 引文\n\n```js\n1\n```'
  const lines:number[]=[]
  assert.equal(parseMarkdown(source,lines),parseMarkdown(source))
  assert.deepEqual(lines,[1,4,6,8,11,13])
})
test('KaTeX display and inline formulas, invalid input and untrusted commands',() => {
  assert.match(parseMarkdown('$x^2$'),/katex-html/)
  assert.match(parseMarkdown('$$\nx^2\n$$'),/katex-display/)
  assert.doesNotMatch(parseMarkdown('$\\href{javascript:alert(1)}{x}$'),/<a href/)
  assert.doesNotThrow(()=>parseMarkdown('$\\notacommand{x}$'))
})
test('fenced code highlighted or escaped for unknown languages',() => {
  assert.match(parseMarkdown('```swift\nlet value = 1\n```'),/hljs-keyword/)
  assert.match(parseMarkdown('```unknown\n<script>hi\n```'),/&lt;script&gt;/)
})
test('mixed CJK and Latin count',()=>{
  assert.equal(wordCount('中文 text, hello! 123。'),5)
  assert.equal(wordCount(''),0)
  assert.equal(wordCount('𠀀山川あイ 123中z9🙂'),8)
  assert.equal(wordCount('春风又绿江南岸。'.repeat(50000)),350000)
})

test('word counting preserves Unicode script and word boundaries across repeated calls',()=>{
  const reference=(text:string)=>{
    const groups=/([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+)|[[\p{L}\p{N}]&&[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]]+/gv
    let total=0
    for(const part of text.matchAll(groups)) total+=part[1]?Array.from(part[1]).length:1
    return total
  }
  const check=(text:string)=>assert.equal(wordCount(text),reference(text))
  // Include isolated surrogates as well as valid pairs and mixed scripts.
  for(let base=0;base<65536;base+=256)
    check(String.fromCharCode(...Array.from({length:256},(_,i)=>base+i)))
  const pieces=['中','々','。','a','3','β','📖','𠀀','𠮷','✨','𝔸','𐐨','あ','ア','３','\u0301',
    'ب','\u200d','–','\r\n','\u200b','\ud900','\udc41','©','²','Ⅰ','𑁦','\u{10ffff}']
  let state=13
  const next=()=>pieces[(state=(Math.imul(state,1664525)+1013904223)>>>0)%pieces.length]
  for(let i=0;i<450;i++) check(Array.from({length:100},next).join(''))
})

test('large hover preview reads a bounded prefix with an incomplete UTF-8 character at the cutoff',async()=>{
  const preview=join(root,'preview.md')
  const data='# 标题\n\n'+'山'.repeat(20000)
  await writeFile(preview,data)
  const head=await readDocument(preview,true)
  assert.equal(head.encoding,'UTF-8')
  assert.equal(head.text,data.slice(0,head.text.length))
  assert.ok(Buffer.byteLength(head.text)<=24576 && head.text.length>=6000)
  assert.equal((await readDocument(preview)).text,data)
  const utf16='\ufeff# 编码\n'+'竹林🍃'.repeat(6000)
  await writeFile(preview,utf16,'utf16le')
  const le=await readDocument(preview,true)
  assert.equal(le.encoding,'UTF-16LE')
  assert.equal(le.text,utf16.slice(1,le.text.length+1))
  await writeFile(preview,Buffer.from('d6d0cec4'.repeat(10000),'hex'))
  assert.equal((await readDocument(preview,true)).encoding,'GB18030')
  // The exact size limit remains openable. Only the hover card is truncated.
  const fullSize=12*1024*1024
  await writeFile(preview,Buffer.alloc(fullSize,0x61))
  assert.equal((await readDocument(preview,true)).text,'a'.repeat(24*1024))
  assert.equal((await readDocument(preview)).text.length,fullSize)
  await truncate(preview,13*1024*1024)
  await assert.rejects(readDocument(preview,true),/12 MB/)
})
