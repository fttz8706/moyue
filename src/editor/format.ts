import {t} from '../../shared/i18n'
import type {EditorState,TransactionSpec} from '@codemirror/state'
import {isolateHistory} from '@codemirror/commands'
import {syntaxTree} from '@codemirror/language'

export type Inline = 'bold'|'italic'|'strike'|'code'
export type Block = 'quote'|'bullet'|'ordered'|'task'|number
export type Format = Block|Inline|'fence'|'rule'
const markers={bold:'**',italic:'*',strike:'~~',code:'`'}

function edit(from:number,to:number,insert:string,offset:number,length=0):TransactionSpec {
  return {
    changes:{from,to,insert},selection:{anchor:from+offset,head:from+offset+length},
    annotations:isolateHistory.of('full'),scrollIntoView:true,userEvent:'input.format'
  }
}

function delimiter(text:string,min:number) {
  let count=min
  for(const match of text.matchAll(/`+/g)) count=Math.max(count,match[0].length+1)
  return '`'.repeat(count)
}

// Inline emphasis belongs after a heading, quote or list marker. Apply this
// to single-line selections too, even without a trailing newline.
const blockLead=/^[ \t]*(?:>[ \t]*)*(?:(?:#{1,6}|[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?/

function inlineLines(from:number,to:number,value:string,mark:string,startsLine:boolean) {
  // Emphasis cannot span Markdown paragraphs. Keep list/heading markers,
  // indentation, blank lines and hard breaks outside the new delimiters.
  const lines=value.split('\n').map((line,index)=>{
    const start=startsLine || index>0
      ? line.match(blockLead)![0]
      : line.slice(0,line.length-line.trimStart().length)
    const text=line.slice(start.length).trimEnd()
    const end=line.slice(start.length+text.length)
    const wrapped=text.length>2*mark.length && text.startsWith(mark) && text.endsWith(mark) &&
      !(mark==='*' && text.startsWith('**') && text.endsWith('**') && !text.startsWith('***'))
    return {start,text,end,wrapped}
  })
  const unwrap=lines.every(l=>!l.text || l.wrapped)
  const result=lines.map(({start,text,end,wrapped})=>{
    if(!text) return start+end
    const content=unwrap?text.slice(mark.length,-mark.length):wrapped?text:mark+text+mark
    return start+content+end
  }).join('\n')
  return edit(from,to,result,0,result.length)
}

function inline({doc,selection}:EditorState,action:Inline) {
  let {from,to}=selection.main
  let value=doc.sliceString(from,to)
  if(value.includes('\n')) return action==='code'?fenced({doc,selection}):
    inlineLines(from,to,value,markers[action],from===doc.lineAt(from).from)
  if(action!=='code' && from===doc.lineAt(from).from) {
    const prefix=value.match(blockLead)![0]
    if(prefix.trim()) {
      from+=prefix.length
      value=value.slice(prefix.length)
    }
  }
  if(value.trim() && action!=='code') {
    from+=value.length-value.trimStart().length
    to-=value.length-value.trimEnd().length
    value=value.trim()
  }
  const mark=action==='code'?delimiter(value,1):markers[action]
  const pad=action==='code' && (/^`|`$/.test(value) || /^ .* $/.test(value) && value.trim())?' ':''
  const left=mark+pad,right=pad+mark
  const before=doc.sliceString(Math.max(0,from-left.length-2),from)
  const after=doc.sliceString(to,Math.min(doc.length,to+right.length+2))
  // A single * must not unwrap half of a **bold** marker.
  const bold=action==='italic' && before.endsWith('**') && after.startsWith('**') &&
    !(before.endsWith('***') && after.startsWith('***'))
  if(!bold && before.endsWith(left) && after.startsWith(right))
    return edit(from-left.length,to+right.length,value,0,value.length)
  // When typing inside a pair, pressing the same shortcut at the closing
  // delimiter should continue in plain text, without adding empty markers.
  if(from===to && !bold && after.startsWith(right)) {
    const line=doc.lineAt(from)
    const previous=doc.sliceString(line.from,from)
    if(previous.includes(left)) return {selection:{anchor:from+right.length},scrollIntoView:true}
  }
  if(action==='code') {
    const wrapped=value.match(/^(`+)(?!`)(.+?)(?<!`)\1$/)
    if(wrapped) {
      const content=wrapped[2]
      const inner=/^ .* $/.test(content) && content.trim()?content.slice(1,-1):content
      return edit(from,to,inner,0,inner.length)
    }
  }
  if(value.length>mark.length*2 && value.startsWith(mark) && value.endsWith(mark) &&
     !(action==='italic' && value.startsWith('**') && value.endsWith('**'))) {
    const inner=value.slice(mark.length,-mark.length)
    return edit(from,to,inner,0,inner.length)
  }
  return edit(from,to,left+value+right,left.length,value.length)
}

const listPrefix=/^(?:[-*+]|\d{1,9}[.)])\s+(?:\[[ xX]\](?:\s+|$))?/
const headingPrefix=/^#{1,6}(?:[ \t]+|$)/
const quotePrefix=/^> ?/

export function blockType(line:string):Block {
  const body=line.trimStart()
  const level=body.match(/^(#{1,6})(?:[ \t]|$)/)
  if(level) return level[1].length
  if(quotePrefix.test(body)) return 'quote'
  const prefix=body.match(listPrefix)?.[0]
  if(!prefix) return 0
  if(prefix.includes('[')) return 'task'
  return /^\d/.test(prefix)?'ordered':'bullet'
}

function block({doc,selection}:EditorState,action:Block) {
  const {from,to,empty}=selection.main
  const first=doc.lineAt(from)
  // A line selection often ends at column zero on the following line.
  const last=doc.lineAt(empty?to:to-1)
  const lines=doc.sliceString(first.from,last.to).split('\n')
  const active=lines.filter(line=>line.trim())
  const remove=action===0 || active.length>0 && active.every(line=>blockType(line)===action)
  let number=1
  const values=lines.map(line=>{
    if(!line.trim() && lines.length>1) return line
    const text=line.trimStart()
    const space=line.slice(0,line.length-text.length)
    let prefix='',body=text
    if(typeof action==='number') {
      body=text.replace(headingPrefix,'')
      if(!remove) prefix='#'.repeat(action)+' '
    } else if(action==='quote') {
      if(remove) body=text.replace(quotePrefix,'')
      else if(!quotePrefix.test(text)) prefix='> '
    } else {
      const old=text.match(listPrefix)?.[0] || ''
      body=text.slice(old.length)
      if(!remove) {
        if(action==='task') prefix=/\[[xX]\]/.test(old)?'- [x] ':'- [ ] '
        else prefix=action==='ordered'?(number++)+'. ':'- '
      }
    }
    return space+prefix+body
  })
  const insert=values.join('\n')
  if(!empty) return edit(first.from,last.to,insert,0,insert.length)
  const at=Math.min(insert.length,Math.max(0,from-first.from+insert.length-first.length))
  return edit(first.from,last.to,insert,at)
}

type Range=Pick<EditorState,'doc'|'selection'>
function asBlock({doc,selection}:Range,body:string,offset:number,length=0) {
  const {from,to}=selection.main
  const before=doc.sliceString(Math.max(0,from-2),from)
  const after=doc.sliceString(to,Math.min(doc.length,to+2))
  const start=!before || before.endsWith('\n\n') || before==='\n'?'':before.endsWith('\n')?'\n':'\n\n'
  const end=!after || after.startsWith('\n\n') || after==='\n'?'':after.startsWith('\n')?'\n':'\n\n'
  return edit(from,to,start+body+end,start.length+offset,length)
}

function fenced(range:Range) {
  const {from,to}=range.selection.main
  const code=range.doc.sliceString(from,to)
  const fence=delimiter(code,3)
  const newline=code.endsWith('\n')?'':'\n'
  return asBlock(range,fence+'\n'+code+newline+fence,fence.length+1,code.length)
}

export function format(state:EditorState,action:Format):TransactionSpec {
  if(action==='fence') return fenced(state)
  if(action==='rule') {
    // Inserting a separator must never discard a selected paragraph.
    const range=state.selection.main
    const at=range.empty?range.to:range.to-1
    let node=syntaxTree(state).resolve(at,-1)
    while(node.parent && node.name!=='FencedCode') node=node.parent
    const line=state.doc.lineAt(node.name==='FencedCode'?node.to:at)
    const end=line.to
    const prefix=line.length?'\n\n':''
    const value=prefix+'---'+(end===state.doc.length?'\n\n':'\n')
    return edit(end,end,value,value.length)
  }
  if(action==='bold' || action==='italic' || action==='strike' || action==='code') return inline(state,action)
  return block(state,action)
}

export function makeLink({selection}:EditorState,label:string,href:string,image=false) {
  const {from,to}=selection.main
  const title=label.replace(/[\r\n]+/g,' ').replace(/[\\[\]]/g,'\\$&')
  const url=href.trim().replace(/[\s<>\\]/gu,s=>encodeURIComponent(s)).replaceAll('(','%28').replaceAll(')','%29')
  const result=(image?'!':'')+'['+title+']('+url+')'
  return edit(from,to,result,result.length)
}

// Toggle the current task or all tasks in a selection. Replacing only the
// checkmark keeps indentation, list numbering, selection and cursor intact.
export function checkTasks({doc,selection}:EditorState):TransactionSpec|null {
  const {from,to,empty}=selection.main
  const first=doc.lineAt(from).number,last=doc.lineAt(empty?to:to-1).number
  const tasks:{from:number,done:boolean}[]=[]
  for(let n=first;n<=last;n++) {
    const line=doc.line(n)
    const match=line.text.match(/^(\s*(?:>\s*)*(?:[-*+]|\d{1,9}[.)])[ \t]+\[)([ xX])\](?:\s|$)/)
    if(match) tasks.push({from:line.from+match[1].length,done:match[2]!==' '})
  }
  if(!tasks.length) return null
  const done=tasks.every(task=>task.done)
  return {
    changes:tasks.filter(task=>task.done===done).map(t=>({from:t.from,to:t.from+1,insert:done?' ':'x'})),
    selection,annotations:isolateHistory.of('full'),scrollIntoView:true,userEvent:'input.format'
  }
}

export function makeTable(state:EditorState,columns:number,rows:number) {
  const {from,to}=state.selection.main
  const text=state.doc.sliceString(from,to)
  const records=text?text.split('\n').map(line=>line.split('\t')):[]
  // Tab-separated selections from a spreadsheet retain all rows and columns.
  const width=records.reduce((n,row)=>Math.max(n,row.length),columns)
  const height=Math.max(records.length,rows+1)
  if(width<1 || width>20 || height<2 || height>201) return null
  const line=(i:number)=>'| '+Array.from({length:width},(_,j)=>{
    if(i===-1) return '---'
    const value=records[i]?.[j]??(i===0?t('列 ')+(j+1):'')
    return value.replaceAll('|','\\|')
  }).join(' | ')+' |'
  const header=line(0)
  const body=[header,line(-1),...Array.from({length:height-1},(_,i)=>line(i+1))].join('\n')
  return asBlock(state,body,2,(records[0]?.[0]?.replaceAll('|','\\|')??t('列 1')).length)
}
