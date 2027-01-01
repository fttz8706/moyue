// Standalone, offline observer kit. Always create fresh participant copies.
import {build} from 'esbuild'
import {mkdir,mkdtemp,copyFile,writeFile} from 'node:fs/promises'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {people} from '../trials/protocol.mjs'
import {samples} from '../trials/samples.mjs'

// Each step is its own page. The quotations in the feedback task include
// the budget, so showing every prompt up front gives the first answer away.
function cards({file,sentence,notes,target}) {
  const prompts=[
    ['这份方案的预算够吗？','请找到依据，说说哪些费用还需要向作者确认。'],
    ['读完脚注，接着读上一句','请读到「'+sentence+'」附近，看看这条注释补充了什么。读完后指出刚才那句话。'],
    ['这些话里，只有两条要给作者','请先说说你准备复制哪些内容，再试着把两条意见一起粘贴到空白草稿中。不要发出。',
      ...notes.slice(0,3).map(([quote,note,shared])=>'读到「'+quote+'」时，'+(shared===false?'给自己留个提醒':'想对作者说')+'「'+note+'」')],
    ['作者又改了一版，你会重新看哪里？','请停在「'+target+'」附近，让主持人换稿。看看这版改了什么，找到后告诉主持人。说说你比较的是哪两版。'],
    ['现在继续刚才的阅读','请回到换稿前正在读的那一段。你觉得刚才的更新提示还会出现吗？']
  ]
  return prompts.map(([title,...lines],i)=>[
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    '<title>墨阅 · '+file.slice(0,-3)+'</title><link rel="stylesheet" href="../../style.css">',
    '<main class="prompt"><div class="kicker">'+file.slice(0,-3)+'　/　第 '+(i+1)+' 题，共 5 题</div>',
    '<h1>'+title+'</h1>',...lines.map(line=>'<p>'+line+'</p>'),
    '<div class="actions">',i?'<a href="'+i+'.html">上一题</a>':'',
    i+1<prompts.length?'<a href="'+(i+2)+'.html">下一题 →</a>':'<b>本轮结束，谢谢参与。</b>',
    '</div><small>只使用虚构材料，不需要登录或发送消息。可以随时停下。</small></main></html>'
  ].join('\n'))
}
export async function prepareTrial(parent=resolve('test-results'),builds=null) {
  await mkdir(parent,{recursive:true})
  const dir=await mkdtemp(join(parent,'trial-'))
  async function copy(source,...target) {
    const dest=join(dir,...target)
    await mkdir(dirname(dest),{recursive:true})
    await copyFile(source,dest)
  }
  await build({entryPoints:['trials/observer.mjs'],outfile:join(dir,'observer.js'),bundle:true,
    define:{MOYUE_READING_BUILDS:JSON.stringify(builds)},format:'iife',target:'safari15',charset:'utf8'})
  for(const file of ['index.html','style.css']) await copy('trials/'+file,file)
  for(const file of ['mark.svg','mountains.webp']) await copy('src/'+file,file)
  for(const file of ['沿河流动图书馆.md','试读说明.md']) await copy('examples/'+file,'设备与版心',file)
  // V01 replaces only the right-hand copy. Keep the host and participant
  // materials independent so a device check cannot change a reader's task.
  for(const side of ['主文','参考'])
    await copy(join('examples','初稿',samples.A.file),'设备与版心','分栏核对',side,samples.A.file)
  await mkdir(join(dir,'任务卡'))
  for(const [id,sample] of Object.entries(samples)) {
    const {file}=sample
    const prompts=join(dir,'任务卡',id)
    await mkdir(prompts)
    for(const [i,html] of cards(sample).entries()) await writeFile(join(prompts,(i+1)+'.html'),html)
    for(const phase of ['初稿','修订稿']) {
      await copy(join('examples',phase,file),'主持人',phase,file)
      await copy(join('examples',phase,file),'设备与版心',phase,file)
    }
  }
  for(const {id,rounds} of people) {
    for(const [i,{sample}] of rounds.entries()) {
      const {file}=samples[sample]
      await copy(join('examples','初稿',file),'试读',id,String(i+1),file)
    }
  }
  await copy('trials/README.md','先读我.md')
  return dir
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  console.log('双击打开',join(await prepareTrial(),'index.html'))
}
