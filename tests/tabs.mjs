import assert from 'node:assert/strict'
import {join} from 'node:path'
import {readFile,writeFile} from 'node:fs/promises'
import {fixture} from './editor-fixture.mjs'

const test=await fixture('tabs')
const {dir,launch,stop,open,step,see,hide,click,wait,key,shortcut,resize,screen}=test
const files=['湖畔清晨','沿途笔记','出发清单','雪中行记'].map(name=>join(dir,name+'.md'))
const tab=i=>'.tab[data-path="'+files[i]+'"]'
const item=label=>'#tab-actions button:text-is("'+label+'")'
const title=i=>see('#filename[title="'+files[i]+'"]')
async function context(i) {
  const target=await test.p.locator('#tabs').isVisible()?tab(i)+' button:nth-child(2)':'#filename'
  await test.p.locator(target).click({button:'right'})
  await see('#tab-actions:popover-open')
}
async function choose(i,label) {
  await context(i)
  await click(item(label))
  await hide('#tab-actions')
}
async function checkTabs(order,active) {
  const paths=order.map(i=>files[i])
  await wait(paths=>JSON.stringify([...document.querySelectorAll('#tabs .tab')].map(t=>t.dataset.path))===JSON.stringify(paths),paths)
  assert.deepEqual(await test.p.evaluate(()=>JSON.parse(localStorage.tabs).map(t=>t.path)),paths)
  if(!paths.length) return see('#home')
  assert.equal(await test.p.locator('#tabs').isVisible(),order.length>1)
  assert.equal(await test.p.locator(tab(active)).getAttribute('aria-current'),'page')
  await title(active)
  await see('#filename[title="'+files[active]+'"]')
}
try {
  for(const [i,path] of files.entries()) await writeFile(path,'# 文档 '+i)
  await launch(files[0])
  for(const i of [1,2,3]) {await open(files[i]);await title(i)}
  await step('right click targets a background tab without activating it, dismissal and keyboard navigation',async()=>{
    await context(0)
    await title(3)
    assert.ok(await test.p.isDisabled(item('关闭左侧标签页')))
    assert.ok(await test.p.isDisabled(item('重新打开关闭的标签页')))
    await key('ArrowDown')
    await key('ArrowDown')
    await see(item('关闭右侧标签页')+':focus')
    await key('Escape')
    await hide('#tab-actions')
    await context(1)
    await screen('tab-menu')
    await click('main h1')
    await hide('#tab-actions')
    await checkTabs([0,1,2,3],3)
    await choose(1,'关闭当前标签页')
    await checkTabs([0,2,3],3)
    await choose(2,'重新打开关闭的标签页')
    await checkTabs([0,1,2,3],1)
  })
  await step('left and right follow pinned order and only switch when the active tab closes',async()=>{
    await choose(2,'固定标签页')
    await checkTabs([2,0,1,3],1)
    await see(tab(2)+'.pinned')
    await choose(0,'关闭右侧标签页')
    await checkTabs([2,0],0)
    await shortcut('Shift+t')
    await checkTabs([2,0,1],1)
    await shortcut('Shift+t')
    await checkTabs([2,0,1,3],3)
    await choose(1,'关闭左侧标签页')
    await checkTabs([1,3],3)
    await shortcut('Shift+t')
    await checkTabs([0,1,3],0)
    await shortcut('Shift+t')
    await checkTabs([2,0,1,3],2)
    await see(tab(2)+'.pinned')
  })
  await step('close others, restore positions and return home on close all',async()=>{
    await resize(665,480)
    await context(3)
    assert.ok(await test.p.isDisabled(item('关闭右侧标签页')))
    assert.ok(await test.p.locator('#tab-actions').evaluate(el=>el.getBoundingClientRect().right<=innerWidth))
    await key('Escape')
    await choose(1,'关闭其他标签页')
    await checkTabs([1],1)
    await context(1)
    for(const side of ['其他','左侧','右侧']) assert.ok(await test.p.isDisabled(item('关闭'+side+'标签页')))
    await click(item('重新打开关闭的标签页'))
    await checkTabs([2,1],2)
    await choose(1,'关闭所有标签页')
    await checkTabs([])
    await hide('#home-return')
    await shortcut('Shift+t')
    await checkTabs([2],2)
    assert.equal(await test.p.locator(tab(2)+'.pinned').count(),1)
    await choose(2,'关闭当前标签页')
    await checkTabs([])
    await stop()
    await launch()
    await checkTabs([])
    for(const [i,path] of files.entries()) assert.equal(await readFile(path,'utf8'),'# 文档 '+i)
  })
  test.done()
  await stop()
} finally {await test.cleanup()}
