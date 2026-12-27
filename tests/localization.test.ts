import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {languageFor,paperFor,preferences,validPreferences,type LocaleInfo} from '../shared/locale'
import {configureLocale,locale,t,number,itemCount,dateText,type Message} from '../shared/i18n'
import {english} from '../shared/messages'
import {shellLabel} from '../src/shell'
import {statistics,graphemeCount,minutes,type Statistics} from '../shared/statistics'
import {documentLanguage} from '../shared/prose'
import {parseMarkdown} from '../src/markdown'
import {longStatistics,markdownStatistics} from '../src/prose-parser'
import {literalMatches} from '../shared/matches'
import {score,search} from '../native/search'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {EditorState} from '@codemirror/state'
import {ensureSyntaxTree} from '@codemirror/language'
import {markdown} from '@codemirror/lang-markdown'
import {GFM} from '@lezer/markdown'
import {spellingExclusions} from '../src/editor/spelling'

const en:LocaleInfo={active:'en',systemLanguage:'en',language:'system',paper:'auto',region:'en-US',
  automaticPaper:'Letter',textServices:true,spellcheck:false}
function using(settings:LocaleInfo,check:()=>void) {
  const old=locale
  try {configureLocale(settings);check()}
  finally {configureLocale(old)}
}

test('an explicit interface choice wins, otherwise match supported languages in preference order',()=>{
  assert.equal(languageFor('zh-CN',['en-US']),'zh-CN')
  assert.equal(languageFor('en',['zh-SG']),'en')
  for(const id of ['zh_CN','zh-Hans','zh-SG','zh','zh-Hans-US'])
    assert.equal(languageFor('system',['fr-ca',id,'en']),'zh-CN')
  for(const list of [['en-GB','zh-CN'],['zh-TW','en-AU'],['zh-Hant','de'],['malformed!'],[]])
    assert.equal(languageFor('system',list),'en')
  assert.equal(languageFor('system',['invalid!!','zh-Hant','zh-Hans']),'zh-CN')
})

test('first launch and legacy profiles have independent defaults and validated settings',()=>{
  assert.deepEqual(preferences(undefined,false),{language:'system',paper:'auto',spellcheck:false})
  assert.deepEqual(preferences(undefined,true),{language:'zh-CN',paper:'A4',spellcheck:false})
  for(const bad of [null,'en',{},[],{...en,language:'EN'},{...en,spellcheck:1},{...en,paper:'A3'}])
    assert.equal(validPreferences(bad),false)
  assert.deepEqual(preferences({...en,spellcheck:true,paper:'Letter'},true),{language:'system',paper:'Letter',spellcheck:true})
})

test('a configured printer takes precedence over the fallback region, independently of UI language',()=>{
  for(const id of ['en-US','en_CA','fr-CA','es-MX','zh-Hans-US']) assert.equal(paperFor(id),'Letter')
  for(const id of ['en-GB','en-AU','zh-CN','fr-FR','bad!']) assert.equal(paperFor(id),'A4')
  for(const value of ['na_letter_8.5x11in','Letter','US Letter','na-letter','USLetter'])
    assert.equal(paperFor('en-AU',value),'Letter')
  for(const value of ['A4','iso_a4_210x297mm']) assert.equal(paperFor('en-US',value),'A4')
  assert.equal(paperFor('en-US','A40'),'Letter')
})

test('dates, numbers, clock choices and singulars are localized, user text is never a message key',()=>{
  const day=new Date(2026,4,14,16,5)
  using(en,()=>{
    assert.equal(t('墨阅'),'Moyue')
    assert.equal(t('已选 {0}','中文 $& {0}'),'中文 $& {0} selected')
    assert.equal(number(12000),'12,000')
    assert.deepEqual([0,1,2].map(n=>itemCount(n,'word')),['0 words','1 word','2 words'])
    assert.equal(itemCount(3,'entry','entries'),'3 entries')
    assert.match(dateText(day),/May 14, 2026/)
    assert.match(dateText(day,'time'),/4:05.*PM/)
    assert.equal(dateText(NaN),'')
  })
  using({...en,region:'en-GB'},()=>{
    assert.match(dateText(day),/14 May 2026/)
    assert.match(dateText(day,'time'),/16:05/)
  })
  using({...en,region:'de-DE',hour12:true},()=>{
    assert.equal(number(12000),'12.000')
    assert.match(dateText(day,'time'),/4:05.*[Pp]/)
  })
  using({...en,hour12:false},()=>assert.match(dateText(day,'time'),/16:05/))
  assert.equal(t('墨阅'),'墨阅')
})

test('every message preserves its parameters, and the packaged shell has no missing English labels',()=>{
  using(en,()=>{
    const fields=(s:string)=>s.match(/\{\d+\}/g)?.sort()??[]
    for(const [key,str] of Object.entries(english)) {
      assert.deepEqual(fields(key),fields(str),key)
      assert.equal(t(key as Message),str)
      assert.doesNotMatch(str,/\p{Script=Han}/u,key)
    }
    const html=readFileSync('index.html','utf8')
    for(const [,value] of html.matchAll(/(?:title|aria-label|placeholder)="([^"]+)"/g))
      assert.doesNotMatch(shellLabel(value),/\p{Script=Han}/u)
    for(const [,value] of html.matchAll(/>([^<]+)</g))
      assert.doesNotMatch(shellLabel(value),/\p{Script=Han}/u)
    assert.throws(()=>shellLabel('没有翻译的测试按键'))
    assert.equal(shellLabel('Press  ⌘Z'),'Press  ⌘Z')
  })
})

test('visible English words stay intact across curly apostrophes, hyphenation and canonical accents',()=>{
  for(const [text,expected] of [
    ["Don't stop.",2],['Don’t stop.',2],["I'm writing a well-known author's guide.",6],
    ['O’Reilly re‑read co‐operate',3],['éclair e\u0301clair',2],['one—two …',2],
    ['one_two 1,250.5',2],['🦉 🇨🇦  !?',0],["'quoted' and “words”",3],['Hello, world!',2],
    ['📚Word文A',2],['',0]
  ] as const) assert.equal(statistics(text).words,expected,text)
  assert.equal(statistics('𠀀山川あイ 123中z9🙂').cjk,6)
  assert.equal(statistics('𠀀山川あイ 123中z9🙂').characters,13)
  assert.equal(statistics('éclair').characters,statistics('e\u0301clair').characters)
})

test('user-perceived characters count surrogate pairs, marks, flags and joined emoji correctly',()=>{
  for(const text of ['🙂','𠀀','🇬🇧','👩🏿‍💻','e\u0301','👨‍👩‍👧‍👦','\r\n','\u1100\u1161','1️⃣'])
    assert.equal(graphemeCount(text),1,text)
  assert.equal(graphemeCount('x🇬🇧 e\u0301\n🦉'),6)
  const mixed='x'.repeat(4000)+'🇬🇧 e\u0301\n🦉 🇨🇦🇦🇺 Hello 👨‍👩‍👧‍👦! नमस्ते เรียง 中文。'
  const oracle=new Intl.Segmenter(undefined,{granularity:'grapheme'})
  assert.equal(graphemeCount(mixed),Array.from(oracle.segment(mixed)).length)
})

test('reading time uses the combined rate, rounded just once, and is absent for pure code',()=>{
  const mixed=statistics('one '.repeat(240)+'汉'.repeat(350))
  assert.equal(mixed.words,240)
  assert.equal(mixed.cjk,350)
  assert.equal(minutes(mixed,240),2)
  assert.equal(minutes(mixed,120),3)
  assert.equal(minutes(mixed,0),2)
  assert.equal(minutes(statistics('abc你好'),240),1)
  assert.equal(minutes(markdownStatistics('```ts\nlet count = 42\n```'),240),0)
  assert.equal(minutes(statistics('one '.repeat(241)),240),2)
})

test('the reading and writing pipelines count the same prose and omit Markdown controls',()=>{
  const samples:[string,number][]=[
    ['# Project Plan\n\nSee [the guide](https://example.com/start)',5],
    ['---\ntitle: Secret\n---\n\n## Hello\n\nworld',2],
    ['---\r\ntitle: Secret\r\n---\r\n\r\n## Hello\r\nworld',2],
    ['This **is** a read*able* word.',5],
    ['Here `let value` stop. ![not a word](photo.jpg)',2],
    ['<https://example.org/hello> https://example.org/help',0],
    ['$$\nalpha + beta\n$$\n\n$hello$ world',1],
    ['- [x] first\n- [ ] second\n\n> A note.',4],
    ['| one | two |\n|---|---|\n| More | words |',4],
    ['Link[^1]\n\n[^1]: Long footnote',3],
    ['```swift\nlet n = 1\n```\n\n    more code\n\nWords here.',2],
    ['<!-- do not count -->\n\nHello <em>world</em>.',2],
    ['A <code>secret snippet</code> test <script>excluded()</script>.',2]
  ]
  for(const [text,expected] of samples) {
    let read:Statistics|undefined
    parseMarkdown(text,[],result=>{read=result})
    assert.deepEqual(read,markdownStatistics(text),text)
    assert.equal(read?.words,expected,text)
  }
})

test('bounded counting carries long code fences and formulas across chunks',()=>{
  const sample='---\ntitle: Private\n---\n\nHello there\n\n~~~~ text\n'+
    'ignored words\n'.repeat(28000)+'~~~\nstill ignored\n~~~~\n\n## Title\n\n$$\n'+
    'hidden text\n'.repeat(500)+'$$\n\nDone\n'
  assert.equal(longStatistics(sample).words,4)
  assert.equal(longStatistics('```inline```\n\n'+sample.slice(sample.indexOf('Hello'))).words,4)
  const plain='Hello **world** 你好.\n\n'.repeat(13000)
  const count=longStatistics(plain)
  assert.equal(count.words,26000)
  assert.equal(count.cjk,26000)
  assert.equal(count.characters,('Hello world 你好.\n'.length*13000)-1)
})

test('content language is independent of interface, and ambiguous content is left undetermined',()=>{
  assert.equal(documentLanguage('A practical guide to building apps'),'en')
  assert.equal(documentLanguage('文字排版与阅读体验'),'zh-CN')
  assert.equal(documentLanguage('ABC中文 DEF'),'und')
  assert.equal(documentLanguage('🙂 2026'),'und')
  assert.equal(documentLanguage('AI'),'und')
  assert.equal(documentLanguage('日本語のご案内'),'und')
  assert.equal(markdownStatistics('```\nEnglish code\n```\n\n这是一份中文笔记').language,'zh-CN')
})

test('literal matches preserve the original UTF-16 spans even after Unicode normalization',()=>{
  const text='🚂 e\u0301clair Éclair éclair éclairs'
  const selected=(term:string,options={})=>[...literalMatches(text,term,options)].map(m=>text.slice(m.from,m.to))
  assert.deepEqual(selected('éclair',{wholeWord:true}),['e\u0301clair','Éclair','éclair'])
  assert.deepEqual(selected('éclair',{matchCase:true,wholeWord:true}),['e\u0301clair','éclair'])
  assert.equal(selected('éclair').length,4)
  assert.equal(selected('').length,0)
  assert.equal(selected('eclair').length,0)
  assert.deepEqual([...literalMatches('İ🚏test','test')],[{from:3,to:7}])
  assert.deepEqual([...literalMatches('ﬁle','file')],[])
  // Lowercase expansion can cancel an NFC contraction in the total length.
  const mixed='İ e\u0301'
  assert.deepEqual([...literalMatches(mixed,'é')],[{from:2,to:4}])
  const book='A'.repeat(1_000_000)+' e\u0301clair Café'
  assert.deepEqual([...literalMatches(book,'é')].map(m=>book.slice(m.from,m.to)),['e\u0301','é'])
})

test('whole words respect identifiers, hyphenated words, contractions and quotes',()=>{
  const text="Run run running run_id pre-run run-on ‘run’ run’s run's rerun. RUN"
  const count=(matchCase:boolean)=>[...literalMatches(text,'run',{wholeWord:true,matchCase})]
  assert.deepEqual(count(false).map(m=>text.slice(m.from,m.to)),['Run','run','run','RUN'])
  assert.equal(count(true).length,2)
  assert.equal([...literalMatches("don't don’t","don't",{wholeWord:true})].length,1)
  assert.equal([...literalMatches("don't don’t","don",{wholeWord:true})].length,0)
  assert.equal([...literalMatches('run_id','run_id',{wholeWord:true})].length,1)
})

test('search covers camel case and file-name separators, and applies source options to every term',async()=>{
  for(const file of ['meeting-notes.md','meeting_notes.md','meetingNotes.md','Meeting Notes.md'])
    assert.ok(Number.isFinite(score(file,'meeting notes')),file)
  const root=await mkdtemp(join(tmpdir(),'moyue-terms-'))
  try {
    const path=join(root,'Meeting Notes.md')
    await writeFile(path,'Run fast\nrun_id FAST\nRun\nrun fast\nrun Running\nCafe\u0301\n')
    const query=(term:string,all=false)=>search([root],[],term,true,()=>false,all,{wholeWord:true,matchCase:true})
    assert.deepEqual((await query('run')).map(hit=>hit.nth),[0,1])
    assert.equal((await query('Run fast')).length,1)
    assert.equal((await query('Run FAST',true)).length,2)
    assert.equal((await query('Run FaST',true)).length,0)
    assert.equal((await query('run fas',true)).length,0)
    assert.equal((await query('Café'))[0]?.snippet,'Cafe\u0301')
  } finally {await rm(root,{recursive:true,force:true})}
})

test('spelling exclusions cover Markdown syntax, code, links and paths while preserving prose',()=>{
  const text=['---','title: Header','---','','A misspellt [label](../site.md) `primitive()`',
    'www.example.org /Users/John/Notes.md words foo_bar', '','```js','let piece = code;','```','',
    '    indented','', 'More prose $formula$ after <code>raw text</code>.',''].join('\n')
  const initial=EditorState.create({doc:text,extensions:[markdown({extensions:GFM})]})
  assert.ok(ensureSyntaxTree(initial,text.length,10000))
  const state=initial.update({}).state
  const excluded=spellingExclusions(state,[{from:0,to:text.length}])
  const skipped=(term:string)=> {
    const at=text.indexOf(term)
    assert.ok(at>=0,term)
    return excluded.some(s=>s.from<=at && s.to>=at+term.length)
  }
  for(const term of ['Header','../site.md','primitive()','piece','www.example.org','John','foo_bar','indented','formula','raw text'])
    assert.ok(skipped(term),term)
  for(const term of ['misspellt','label','words','More prose','after']) assert.equal(skipped(term),false,term)
  const unparsed=EditorState.create({doc:'unknown contents'})
  assert.deepEqual(spellingExclusions(unparsed,[{from:3,to:10}]),[{from:3,to:10}])
})
