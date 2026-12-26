import {test} from 'node:test'
import assert from 'node:assert/strict'
import {filterMarks,notesMarkdown,noFilters,localDate,fileLabels} from '../src/note-library'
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
test('Markdown export escapes active syntax in quotes, notes and file names and never mutates the records',()=>{
  const item={...blue,path:'/资料/自选#章节.md',note:'<style>正文</style>\n# 标题',quote:'第一行\r\n![图片](https://example.invalid/p.png)\n# 第二行'}
  const copy=structuredClone(item)
  const md=notesMarkdown([item])
  assert.deepEqual(item,copy)
  assert.ok(md.includes('自选\\#章节.md'))
  assert.ok(md.includes('> 第一行\n> \\!\\[图片\\]'))
  assert.ok(!md.includes('\n# 标题')&&!md.includes('<style>')&&!md.includes('![图片]'))
})
