import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EditorState} from '@codemirror/state'
import {history,undo,redo} from '@codemirror/commands'
import {markdown} from '@codemirror/lang-markdown'
import {blockType,checkTasks,format,makeLink,makeTable,type Format} from '../src/editor/format'

function state(doc:string,from=0,to=doc.length) {
  return EditorState.create({doc,selection:{anchor:from,head:to},extensions:[history()]})
}
function apply(s:EditorState,action:Format) {return s.update(format(s,action)).state}
function value(s:EditorState) {return s.doc.toString()}
function selected(s:EditorState) {return s.sliceDoc(s.selection.main.from,s.selection.main.to)}

test('inline formats toggle without swallowing whitespace, emoji and Unicode',()=>{
  for(const [action,marker] of [['bold','**'],['italic','*'],['strike','~~'],['code','`']] as const) {
    const original=state('🪶  中文 macOS  末',4,12)
    const result=apply(original,action)
    assert.equal(selected(result),selected(original))
    assert.equal(value(result),'🪶  '+marker+'中文 macOS'+marker+'  末')
    assert.equal(value(apply(result,action)),value(original))
    assert.equal(value(apply(state(marker+'选中'+marker),action)),'选中')
  }
  const trimmed=apply(state('  内容   '),'bold')
  assert.equal(value(trimmed),'  **内容**   ')
  assert.equal(selected(trimmed),'内容')
  assert.equal(value(apply(state('**内容**',2,4),'italic')),'***内容***')
  const typed=apply(state('**已输入**',5,5),'bold')
  assert.equal(value(typed),'**已输入**')
  assert.equal(typed.selection.main.head,7)
})

test('insert paired markers at an empty caret with a single undo and redo',()=>{
  let s=apply(state('位置',1,1),'bold')
  assert.equal(value(s),'位****置')
  assert.equal(s.selection.main.head,3)
  assert.equal(value(apply(s,'bold')),'位置')
  const dispatch=(tx:ReturnType<EditorState['update']>)=>{s=tx.state}
  assert.ok(undo({state:s,dispatch}))
  assert.equal(value(s),'位置')
  assert.ok(redo({state:s,dispatch}))
  assert.equal(value(s),'位****置')
})

test('formatting several paragraphs keeps Markdown block markers and hard line breaks intact',()=>{
  const text='## 小标题\n\n- [ ] 待办  \n- 项目\n\n> 引用\n'
  const bold=apply(state(text),'bold')
  assert.equal(value(bold),'## **小标题**\n\n- [ ] **待办**  \n- **项目**\n\n> **引用**\n')
  assert.equal(value(apply(bold,'bold')),text)
})

test('a whole single line retains its heading, quote and task prefix when formatting',()=>{
  for(const prefix of ['## ','  - ','- [x] ','3. ', '> ', '> 1) [ ] ']) {
    for(const [action,mark] of [['bold','**'],['italic','*'],['strike','~~']] as const) {
      const original=prefix+'单行标题  '
      const result=apply(state(original),action)
      assert.equal(value(result),prefix+mark+'单行标题'+mark+'  ')
      assert.equal(selected(result),'单行标题')
      assert.equal(value(apply(result,action)),original)
    }
  }
  assert.equal(value(apply(state('### '),'bold')),'### ****')
  assert.equal(value(apply(state('正文里有 # 符号',5,9),'bold')),'正文里有 **# 符号**')
})

test('start/end boundaries and indentation survive multiline toggles and type changes',()=>{
  const initial=state('甲\n  乙\n\n丙\n丁',0,9)
  const ordered=apply(initial,'ordered')
  assert.equal(value(ordered),'1. 甲\n  2. 乙\n\n3. 丙\n丁')
  assert.equal(value(apply(ordered,'ordered')),value(initial))
  const tasks=apply(ordered,'task')
  assert.equal(value(tasks),'- [ ] 甲\n  - [ ] 乙\n\n- [ ] 丙\n丁')
  assert.equal(value(apply(tasks,'bullet')),'- 甲\n  - 乙\n\n- 丙\n丁')
  assert.equal(value(apply(state('- [x] done\nlater'),'task')),'- [x] done\n- [ ] later')
  assert.equal(value(apply(state('> 甲\n乙'),'quote')),'> 甲\n> 乙')
  assert.equal(blockType('  + [X] 做完'),'task')
  assert.equal(blockType('   1) ordered'),'ordered')
  assert.equal(blockType('> 字'),'quote')
})

test('title levels and plain paragraph never double-prefix headings',()=>{
  for(let level=1;level<=6;level++) {
    const s=apply(state('第一章\n内容',2,2),level)
    assert.equal(value(s),'#'.repeat(level)+' 第一章\n内容')
    assert.equal(blockType(s.doc.line(1).text),level)
    assert.equal(value(apply(s,level)),'第一章\n内容')
    assert.equal(value(apply(s,0)),'第一章\n内容')
  }
  assert.equal(value(apply(state('### 跨级'),2)),'## 跨级')
  assert.equal(value(apply(state(''),3)),'### ')
  assert.equal(value(apply(state('#标签'),2)),'## #标签')
})

test('code delimiters grow around backticks and block inserts do not eat surrounding text',()=>{
  const code=apply(state('`a` + b'),'code')
  assert.equal(value(code),'`` `a` + b ``')
  assert.equal(value(apply(code,'code')),'`a` + b')
  const source='原文```\n示例结束'
  const block=apply(state(source,2,8),'fence')
  assert.equal(value(block),'原文\n\n````\n```\n示例\n````\n\n结束')
  assert.equal(selected(block),'```\n示例')
  assert.equal(value(apply(state('保留全文'),'rule')),'保留全文\n\n---\n\n')
})

test('links preserve Markdown delimiters and local image paths only once',()=>{
  const s=state('★文本。',1,3)
  assert.equal(value(s.update(makeLink(s,'[文本]','https://example.org/a (b)?q=1#尾声')).state),
    '★[\\[文本\\]](https://example.org/a%20%28b%29?q=1#尾声)。')
  assert.equal(value(s.update(makeLink(s,'图','img/1%20a.png',true)).state),'★![图](img/1%20a.png)。')
  assert.equal(value(s.update(makeLink(s,'空格','甲　乙.md')).state),'★[空格](甲%E3%80%80乙.md)。')
})

test('checking tasks preserves existing marks, quoting and surrounding text',()=>{
  const s=state('> - [ ] 收拾行李\n  1. [X] 打印车票\n文本 [ ] 不改')
  const checked=s.update(checkTasks(s)!).state
  assert.equal(value(checked),'> - [x] 收拾行李\n  1. [X] 打印车票\n文本 [ ] 不改')
  assert.equal(value(checked.update(checkTasks(checked)!).state),'> - [ ] 收拾行李\n  1. [ ] 打印车票\n文本 [ ] 不改')
  assert.equal(checkTasks(state('普通段落')),null)
})

test('a thematic break after formatting code goes outside the fenced block',()=>{
  const s=EditorState.create({doc:'样例',selection:{anchor:0,head:2},extensions:[markdown()]})
  assert.equal(value(apply(apply(s,'fence'),'rule')),'```\n样例\n```\n\n---\n\n')
  assert.equal(value(apply(state('一\n二',0,2),'rule')),'一\n\n---\n\n二')
})

test('table insertion selects first cell, handles tabs and pipes and never truncates a large selection',()=>{
  const empty=state('')
  const table=empty.update(makeTable(empty,3,2)!).state
  assert.equal(selected(table),'列 1')
  assert.equal(table.doc.lines,4)
  const s=state('分组\t名称\t结果\n一\ta|b\t3')
  assert.equal(value(s.update(makeTable(s,2,1)!).state),'| 分组 | 名称 | 结果 |\n| --- | --- | --- |\n| 一 | a\\|b | 3 |')
  assert.equal(makeTable(state('a\n'.repeat(201)),3,5),null)
})

test('seeded Unicode documents, forward and backward selections keep every format operation reversible',()=>{
  // Use complete strings as selection boundaries to keep surrogate pairs and
  // joined emoji intact. A fixed seed makes every failing case reproducible.
  let seed=240
  function pick<T>(list:T[]) {
    seed=(Math.imul(1664525,seed)+1013904223)>>>0
    return list[seed%list.length]
  }
  const actions:(Format|'cell'|'link'|'done')[]=[
    0,1,2,3,4,5,6,'bold','strike','italic','code','bullet','task','ordered','quote','rule','fence','cell','link','done'
  ]
  const head=['','## ','* ','     ','> - [ ] ','1. ','> ### ','\t','- [x] ']
  const parts=[' ','\n','中文','👩🏼‍💻','ß','\t','C++','***','---','\n\n','```','~','𠮷','abc','📝','|','[x]','>','#','[测试]']
  for(let trial=0;trial<160;trial++) {
    const chunks=Array.from({length:1+trial%9},()=>
      [pick(head),...Array.from({length:trial%13},()=>pick(parts)),'\n']).flat()
    const original=chunks.join('')
    const offsets=[0]
    for(const chunk of chunks) offsets.push(offsets[offsets.length-1]+chunk.length)
    const start=trial%3?state(original,pick(offsets),pick(offsets)):state(original)
    for(const action of actions) {
      const spec=action==='cell'?makeTable(start,2,3):action==='link'?makeLink(start,'文字 [📝]','a (b) 文.md'):
        action==='done'?checkTasks(start):format(start,action)
      if(!spec) continue
      let s=start.update(spec).state
      const result=value(s)
      const why='trial '+trial+', action '+action
      const dispatch=(tx:ReturnType<EditorState['update']>)=>{s=tx.state}
      assert.ok(result.isWellFormed(),why)
      assert.ok(s.selection.main.from>=0 && s.selection.main.to<=result.length,why)
      if(result===original) continue
      assert.ok(undo({state:s,dispatch}),why)
      assert.equal(value(s),original,why)
      assert.ok(redo({state:s,dispatch}),why)
      assert.equal(value(s),result,why)
    }
  }
})
