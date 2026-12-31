import assert from 'node:assert/strict'
import {test} from 'node:test'
import {parseMarkdown,readingParts} from '../src/markdown'

const paragraphs=Array.from({length:120},(_,i)=>'第 '+i+' 段。'+'沿着河岸向东走，经过钟楼。'.repeat(8)).join('\n\n')
function check(source:string) {
  const parts=readingParts(source)
  assert.ok(Array.isArray(parts))
  const escaped=(text:string)=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
  const html=parts.map(part=>typeof part==='string'?part:
    '<'+part.tag+'>'+escaped(part.text)+'</'+part.tag+'>\n').join('')
  assert.equal(html,parseMarkdown(source))
  return parts
}

test('literal paragraphs use the same parser as the editor, including headings, escapes and entities',()=>{
  const text='# 河湾 🙂\n\n二级标题\n------\n\n&amp; &quot;文本&quot; &lt;button&gt; \\*星号\\*\n\n'+paragraphs
  for(const input of [text,text.replaceAll('\n','\r\n')]) {
    const parts=check(input)
    assert.equal(parts.length,123)
    assert.deepEqual(parts[0],{tag:'h1',text:'河湾 🙂'})
    assert.deepEqual(parts[1],{tag:'h2',text:'二级标题'})
    assert.deepEqual(parts[2],{tag:'p',text:'& "文本" <button> *星号*'})
    assert.ok(parts.every(p=>typeof p!=='string' && /^(p|h[1-6])$/.test(p.tag)))
  }
})

test('media, links, lists, code, math, tables and notes stay in HTML runs for the sanitizer',()=>{
  const rich=['![入口](map.svg)\n\n**路线** 与 [指引](#终点)',
    '> 引用\n\n- 第一行\n- [x] 第二行\n\n|列一|列二|\n|---|---|\n|甲|乙|',
    '~~~js\nconst value = 1\n~~~\n\n$x^2$\n\n注释[^a]\n\n[^a]: 详细说明']
  const parts=check('# 目录\n\n'+rich.join('\n\n'+paragraphs+'\n\n')+'\n\n## 终点')
  const html=parts.filter(b=>typeof b==='string').join('')
  for(const needle of ['<img','<a ','<ul','<pre','<table','katex','footnote']) assert.ok(html.includes(needle),needle)
})

test('sparse formatting keeps literal blocks between many independent HTML runs',()=>{
  const together=[
    '**强调**','[路线](#说明)','- [x] 准备\n- [ ] 出发','> 提醒',
    '|甲|乙|\n|--|--|\n|1|2|','`行内代码`','![图](local.png)','结论[^1]','[^1]: 说明'
  ]
  const text=together.join('\n\n'+paragraphs+'\n\n')
  for(const source of [text,text.replaceAll('\n','\r\n')]) {
    const parts=check(source)
    assert.equal(parts.filter(b=>typeof b!=='string').length,120*(together.length-1))
    assert.ok(parts.filter(b=>typeof b==='string').length>5)
  }
})

test('short documents, raw HTML, metadata and dense formatting keep a single HTML pass',()=>{
  const rich=Array.from({length:80},(_,i)=>'第 '+i+' 段。'+'河边的路灯。'.repeat(20)+'\n\n**强调**').join('\n\n')
  for(const source of ['# 标题','<div>原文</div>\n\n'+paragraphs,'---\ntitle: 文档\n---\n'+paragraphs,rich])
    assert.equal(readingParts(source),parseMarkdown(source))
})
