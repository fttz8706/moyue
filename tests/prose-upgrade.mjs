import {fixture} from './editor-fixture.mjs'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {copyFile,writeFile,readFile} from 'node:fs/promises'
// Start from a reader with saved comparisons enabled. An unchanged document
// must not be reported as a revision after updating the Markdown renderer.
const {TEST_LEGACY_ASAR,TEST_ASAR,METRICS}=process.env
if(!TEST_LEGACY_ASAR || !TEST_ASAR) throw new Error('Specify two app.asar files via TEST_LEGACY_ASAR and TEST_ASAR')
const f=await fixture('prose-upgrade')
const {root,wait,step,launch,stop,shortcut,open}=f
const digest=b=>createHash('sha256').update(b).digest('hex')
const paragraphs=Array.from({length:130},(_,n)=>'第 '+n+' 段。'+('过桥之后，沿着河岸向东走，经过钟楼和墙上的画。'.repeat(4+(n%4)))).join('\n\n')
const sparse=[
  '> [!TIP]\n> 带上水壶。','- [x] 已到达\n- [ ] 待确认','[出发](#终点) 以及 **集合**',
  '|日期|预算|\n|---|---:|\n|周末|2,000|','请见[^1]','~~~js\nconst path = "A & B"\n~~~',
  '距离 $x^2+y^2$','![远景](https://example.invalid/landscape.webp)'
].flatMap((part,i)=>[part,paragraphs.slice(0,2300),'路段 '+i+' &lt;div&gt;'])
const samples=[
  ['交错混排',[...sparse,'## 终点','[^1]: 步行路线。'].join('\n\n')],
  ['纯文字','# 写给读者 🙂\n\n'+paragraphs+'\n\n## 终章\n\n落款。'],
  ['实体与转义',['# &amp; &#x1f680;', '邮箱以外的内容 &lt;em&gt;标签&lt;/em&gt; \\*星号\\* &#39; &nbsp; &quot; &#13; &#10;。',paragraphs,'a & b “c” &nbsp;小路。'].join('\n\n')],
  ['分级标题',['车站\n====','桥头\n----',paragraphs,'# 界碑 #',paragraphs,'# 界碑','## 尾声','北门\n------'].join('\r\n\r\n')],
  ['本地图片',['# 山路','![山](mountains.webp)',paragraphs,'[返回](#山路)'].join('\n\n')],
  ['列表和表格',['# 清单','> 准备工作\n>\n> 1. 清点\n> 2. 记录',paragraphs,'- [ ] 邮件\n- [x] 水杯',paragraphs,'|成员|组别|\n|---|---:|\n|甲|3|','底部'].join('\n\n')],
  ['脚注与链接',['# 调研','请看[^1] 和 [网址](https://example.invalid)。','___',paragraphs,'此处[^2] 另有一条。','[^1]: 第一步。\n\n[^2]: 第二步。'].join('\n\n')],
  ['代码与公式',['# 记号',paragraphs,'~~~js\nconst raw = "&lt;"\n~~~','之后是公式 $a^2+b^2=c^2$。',paragraphs,'$$\nx^2+1=2\n$$','尾声'].join('\n\n')],
  ['提醒和换行',['# 备忘录','> [!TIP]\n> 要带伞。',paragraphs,'前文\n紧接着这一行。  \n另起一行。',paragraphs,'最后一行。'].join('\n\n')],
  ['文档属性','---\ntitle: 试阅\n---\n\n# 目录\n\n'+paragraphs],
  ['内嵌标签',['# 复核','<details><summary>注释</summary>正文</details>',paragraphs,'<b style="text-align:right">尾声</b>'].join('\n\n')],
  ['加粗与多行',Array.from({length:8},(_,i)=>'## 片段 '+i+'\n\n'+paragraphs.slice(0,2200)+'\n\n**集合**\n\n'+i+' 点出发。').join('\n\n')],
  ['连续标题与多种空白',['# 概要','## 计划','### 任务',paragraphs,'\u2003分隔\u200b\u00a0符号  ','\u3000\u3000书车。','\u00a0','#### 提醒'].join('\n\n')],
]
const original=[]
const builds=[]
try {
  const setup=join(root,'首页.md')
  await writeFile(setup,'# 切换测试')
  await copyFile('src/mountains.webp',join(root,'mountains.webp'))
  for(const [title,source] of samples) await writeFile(join(root,title+'.md'),source)
  for(const [index,file] of [TEST_LEGACY_ASAR,TEST_ASAR].entries()) {
    const isOld=index===0
    process.env.TEST_ASAR=resolve(file)
    builds.push(digest(await readFile(process.env.TEST_ASAR)))
    if(!isOld) assert.notEqual(builds[0],builds[1],'Use two distinct builds')
    await launch(setup)
    assert.equal(await f.app.evaluate(({app})=>app.getPath('userData')),f.profile)
    await f.p.emulateMedia({reducedMotion:'reduce'})
    await f.resize(1220,860)
    if(isOld) {
      await shortcut(',')
      await f.p.check('#remember-changes')
      await f.key('Escape')
    } else {
      // Confirm the old snapshots are actually present before the new build
      // opens any of the samples and could silently establish new baselines.
      const saved=await f.p.evaluate(()=>JSON.parse(localStorage.getItem('moyue.comparisons')||'{}').files)
      for(const row of original) {
        const record=saved?.find(file=>file.path===join(root,row.title+'.md'))
        assert.ok(record,row.title+' was not restored')
        assert.equal(digest(JSON.stringify(record.keys)),row.keys)
      }
    }
    for(const [i,[title,source]] of samples.entries()) {
      const path=join(root,title+'.md')
      assert.equal(await readFile(path,'utf8'),source)
      await open(path)
      await wait(path=>document.querySelector('#filename')?.title===path,path)
      if(title==='本地图片') await wait(()=>document.querySelector('main article:not([aria-hidden]) img')?.naturalWidth>0)
      const got=await f.p.evaluate(async path=>{
        await document.fonts.ready
        await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))
        const el=document.querySelector('main article:not([aria-hidden])')
        // Compare in an inert document so copying a local image does not
        // cause a second load with a synthetic source URL.
        const content=document.createElement('template').content.ownerDocument.importNode(el,true)
        // Ignore the changed fold icons and session-specific resource URLs.
        content.querySelectorAll('.section-toggle').forEach(b=>b.remove())
        content.querySelectorAll('img[src^="blob:"]').forEach(im=>im.setAttribute('src','blob:placeholder'))
        const file=JSON.parse(localStorage.getItem('moyue.comparisons')||'{}')?.files?.find(f=>f.path===path)
        return {html:content.innerHTML,words:document.querySelector('#count').textContent,keys:file?.keys,
          height:el.getBoundingClientRect().height,noChange:document.querySelector('#changes').hidden}
      },path)
      assert.equal(got.noChange,true,title+' unexpected update')
      assert.ok(got.keys?.length>60,title+' missing comparison '+got.keys?.length)
      const record={title,bytes:Buffer.byteLength(source),source:digest(source),html:digest(got.html),
        blocks:got.keys.length,keys:digest(JSON.stringify(got.keys)),words:got.words,height:got.height}
      if(isOld) {original.push(record);console.log('Saved',title,record.blocks,record.words)}
      else {
        await step('identical body, word count, height, comparison and no reported changes for '+title,async()=>{
          assert.deepEqual(record,original[i])
        })
      }
    }
    await stop()
    for(const [title,source] of samples) assert.equal(await readFile(join(root,title+'.md'),'utf8'),source)
  }
  f.done()
  if(METRICS) await writeFile(METRICS,JSON.stringify({builds,documents:original},null,2)+'\n')
} finally{await f.cleanup()}
