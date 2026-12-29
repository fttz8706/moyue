import {test} from 'node:test'
import assert from 'node:assert/strict'
import {filterMarks,notesMarkdown,noFilters,localDate,fileLabels,feedbackText,feedbackFor} from '../src/note-library'
import {locateQuote} from '../src/quote-anchor'
import type {Mark} from '../src/marks'

const today=new Date(2026,0,4,9,10)
const original:Mark={
  id:'1',start:200,quote:'风从山边来',context:'字',note:'',color:'jade',bookmark:true,path:'/账号/书架/古诗/手记.md'
}
const blue:Mark={...original,id:'2',color:'sky',bookmark:false,note:'Blue Morning',updated:+today-4000}
const rose:Mark={...blue,id:'3',color:'rose',note:'',path:'/账号/旅行/古诗/手记.md',updated:+new Date(2025,11,29,1)}
const older:Mark={...rose,id:'4',updated:+new Date(2025,11,28,23,59)}
const marks=[original,blue,rose,older]
test('inclusive local date ranges across month and year boundaries, old notes retain unknown dates',()=>{
  const hits=(date:string,day='')=>filterMarks(marks,'',{...noFilters,date,day},today).map(m=>m.id)
  assert.equal(localDate(rose.updated),'2025-12-29')
  assert.equal(localDate(undefined),'')
  assert.deepEqual(hits('undated'),['1'])
  assert.deepEqual(hits('1'),['2'])
  assert.deepEqual(hits('7'),['2','3'])
  assert.deepEqual(hits('30'),['2','3','4'])
  assert.deepEqual(hits('day','2025-12-29'),['3'])
})
test('filters intersect without conflating bookmarks and color, queries include notes and paths',()=>{
  assert.deepEqual(filterMarks(marks,'blue',{...noFilters,color:'sky',kind:'note',date:'1',file:blue.path},today),[blue])
  assert.deepEqual(filterMarks(marks,'风',{...noFilters,color:'jade'},today),[])
  assert.deepEqual(filterMarks(marks,'古诗',{...noFilters,kind:'bookmark'},today),[original])
  assert.deepEqual(filterMarks(marks,'旅行',{...noFilters,kind:'highlight'},today),[rose,older])
})
test('disambiguate identically named files without including unrelated private directory names',()=>{
  const paths=marks.map(m=>m.path)
  const labels=fileLabels(paths)
  assert.equal(labels.get(original.path),'书架/古诗 / 手记.md')
  assert.equal(labels.get(rose.path),'旅行/古诗 / 手记.md')
  assert.equal(fileLabels([blue.path]).get(blue.path),'手记.md')
  const md=notesMarkdown(marks)
  assert.match(md,/2 篇文档 · 4 条记录/)
  assert.ok(md.includes('书签') && md.includes('天蓝') && md.includes('2025-12-29'))
  assert.ok(!md.includes('账号'))
})
test('each name only exposes as much of its directory as needed, including a shallow third file',()=>{
  const a='/用户/甲/东区/资料/方案.md',b='/用户/甲/西区/资料/方案.md',c='/用户/档案/方案.md'
  const names=fileLabels([a,b,a,c])
  assert.deepEqual([...names.values()],['东区/资料 / 方案.md','西区/资料 / 方案.md','档案 / 方案.md'])
  assert.equal(fileLabels([a,a]).get(a),'方案.md')
  assert.equal(fileLabels([a,c]).get(a),'资料 / 方案.md')
  assert.equal(fileLabels(['/资料/方案.md',a]).get('/资料/方案.md'),'/资料 / 方案.md')
})
test('Markdown export escapes active syntax in quotes, notes and file names and never mutates the records',()=>{
  const item={...blue,path:'/资料/自选#章节.md',note:'<style>正文</style>\n# 标题',quote:'第一行\r\n![图片](https://example.invalid/p.png)\n# 第二行'}
  const copy=structuredClone(item)
  const md=notesMarkdown([item])
  assert.deepEqual(item,copy)
  assert.ok(md.includes('自选\\#章节.md'))
  assert.ok(md.includes('> 第一行\n> \\!\\[图片\\]'))
  assert.ok(!md.includes('\n# 标题')&&!md.includes('<style>')&&!md.includes('![图片]'))
})

test('feedback includes only opted-in, anchored notes for one document, ordered by live positions',()=>{
  const first={...blue,note:'请核对。\r\n说明原因。',quote:'第一行\n第二行',feedback:true}
  const last={...first,id:'最后',note:'预留预算',quote:'确认项目'}
  const changed={...first,id:'旧',note:'不确定能否定位'}
  const list=[{...rose,note:'同名文件',feedback:true},original,{...blue,id:'其他'},last,first,
    changed,{...first,id:'空白',note:'  '},{...first,id:'书签',bookmark:true}]
  const {ready,pending}=feedbackFor(first.path,list,m=>m.id==='旧'?undefined:
    {section:'预算',start:m.id==='最后'?200:2})
  assert.deepEqual(ready.map(r=>r.mark),[first,last])
  assert.deepEqual(pending,[changed])
  const text=feedbackText(first.path,ready)
  assert.equal(text,'《手记.md》修改意见（2 条）\n\n1. 预算\n   原文｜第一行\n   原文｜第二行\n   意见｜请核对。\n   意见｜说明原因。\n\n2. 预算\n   原文｜确认项目\n   意见｜预留预算')
  assert.equal(feedbackText(rose.path,ready),'')
  assert.equal(feedbackText(first.path,[]),'')
})
test('a previously repeated quote cannot attach to a different surviving copy or choose an arbitrary distance',()=>{
  const mark={start:4,quote:'甲',context:'市内费用',following:'不报销',repeated:true,version:20}
  const text='市内费用甲不报销，市内费用甲不报销'
  assert.equal(locateQuote(text,mark,20),4)
  assert.equal(locateQuote(text,mark,21),undefined)
  assert.equal(locateQuote('高铁费用甲可报销',mark,21),undefined)
  assert.equal(locateQuote('高铁费用甲不报销',mark,21),undefined)
  assert.equal(locateQuote('高铁费用甲可报销，市内费用甲不报销',mark,21),13)
  assert.equal(locateQuote('高铁费用甲可报销，市内费用乙不报销',mark,21),undefined)
  assert.equal(locateQuote('新版字'+blue.quote,blue,20),3)
})

test('a single matching quote in a replacement document needs independent context, even under the same heading',()=>{
  const verse='雨天统一前往会展大厅。'
  const marker={start:3,quote:verse,context:'旧标题',following:'原本的负责人。',version:3,section:'预案'}
  const other='新项目'+verse+'不同的联系人。'
  assert.equal(locateQuote(other,marker,4),undefined)
  assert.equal(locateQuote('旧标题'+verse+'负责人变更。',marker,4),3)
  assert.equal(locateQuote('新标题'+verse+marker.following,marker,4),3)
  const section='应对突发恶劣天气的预案'
  const heading={...marker,section,context:'学校运动会\n'+section+'\n'}
  assert.equal(locateQuote('河道工程\n'+section+'\n'+verse+'换场地。',heading,4),undefined)
  assert.equal(locateQuote('预案\n'+verse+'换场地。',{...marker,context:'预案\n'},4),undefined)
  const alone={start:0,quote:verse,context:'',following:'\n',version:1}
  assert.equal(locateQuote(verse+'\n',alone,1),0)
  assert.equal(locateQuote(verse+'\n新项目',alone,2),undefined)
  assert.equal(locateQuote(verse+'。\n新项目',{...alone,following:'。\n'},2),undefined)
})

test('a complete heading match can use unchanged body text further along the saved context of a unique quote',()=>{
  const title='会议议程\n东区\n',quote='雨天统一前往会展大厅。'
  const following='\n这里是原先的安排。\n预算\n总计八万元。\n现场\n摊位编号 1。开'
  const revised=following.replace('原先','后来').replace('八','九')
  const mark={quote,start:title.length,context:title,following,version:1}
  const text=title+quote+revised
  const heading=(at:number)=>at<title.length
  assert.equal(locateQuote(text,mark,2,heading),title.length)
  assert.equal(locateQuote(text.replace('摊位','巡检'),mark,2,heading),undefined)
  assert.equal(locateQuote(text,mark,2,()=>true),undefined)
  assert.equal(locateQuote(text,{...mark,repeated:true},2,heading),undefined)
  assert.equal(locateQuote(text+quote,mark,2,heading),undefined)
  const earlier={...mark,context:following,following:title,start:following.length}
  const changed=following.replace('摊位','展位')
  const nextHeading=(at:number)=>at>=changed.length+quote.length
  assert.equal(locateQuote(changed+quote+title,earlier,2,nextHeading),changed.length)
})
