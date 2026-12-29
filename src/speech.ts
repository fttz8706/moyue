import {visiblePassages} from './text-index'
import {el,control} from './ui'
import {icon} from './icons'

// Pick up at the paragraph intersecting the reading line, even when the
// preceding text fills many screens. In a plain text file use a line break.
function fromHere(main:HTMLElement,article:HTMLElement) {
  const focus=article.querySelector('[data-reading]')
  if(focus) {
    const r=new Range()
    r.selectNodeContents(article)
    r.setStartBefore(focus)
    return r
  }
  if(!main.scrollTop) return
  const frame=main.getBoundingClientRect(),x=article.getBoundingClientRect().left+10
  for(const dy of [32,54,12,86,120]) {
    const caret=document.caretPositionFromPoint(x,frame.top+dy)
    if(!caret || !article.contains(caret.offsetNode)) continue
    const node=caret.offsetNode
    const block=node.parentElement?.closest('p,li,h1,h2,h3,h4,h5,h6,td,th,pre,summary,blockquote')
    if(!block || block.closest('thead')) continue
    const r=new Range()
    r.selectNodeContents(article)
    if(block.matches('pre.raw') && node instanceof Text)
      r.setStart(node,node.data.lastIndexOf('\n',Math.max(0,caret.offset-1))+1)
    else r.setStartBefore(block)
    return r
  }
}

export function* sentences(text:string) {
  const sentence=new Intl.Segmenter('zh',{granularity:'sentence'})
  for(const {segment,index} of sentence.segment(text)) {
    // Bound the work per utterance without splitting a grapheme or losing
    // offsets in emoji, combining marks or text spanning several inline nodes.
    const graphemes=segment.length>200?new Intl.Segmenter('zh').segment(segment):undefined
    let i=0
    while(i<segment.length) {
      let end=segment.length
      if(graphemes && end-i>200) {
        const cut=graphemes.containing(i+199)!
        end=cut.index>i?cut.index:cut.index+cut.segment.length
        const space=segment.lastIndexOf(' ',end-1)
        if(space>i+100) end=space+1
      }
      const raw=segment.slice(i,end),value=raw.trim()
      if(value) yield {start:index+i+raw.indexOf(value),value}
      i=end
    }
  }
}

function* utterances(article:HTMLElement,range?:Range) {
  for(const block of visiblePassages(article,range)) {
    for(const {start,value} of sentences(block.text)) {
      const at=block.range(start,start+value.length)
      if(article.contains(at.commonAncestorContainer) && at.getClientRects().length) yield {value,at}
    }
  }
}

function localVoice(voices:SpeechSynthesisVoice[],value:string) {
  const lang=/\p{Script=Han}/u.test(value)?'zh':/[a-z]/i.test(value)?'en':''
  const matching=voices.filter(v=>v.lang.toLowerCase().split(/[-_]/)[0]===lang)
  return matching.find(v=>v.default)??matching.find(v=>/^zh[-_]CN$|^en[-_]US$/i.test(v.lang))??
    matching[0]??voices.find(v=>v.default)??voices[0]
}

export function readAloud(main:HTMLElement,article:()=>HTMLElement,toast:(message:string)=>void) {
  const bar=el('div','','floating')
  bar.id='speech'
  bar.role='group'
  bar.ariaLabel='朗读'
  bar.hidden=true
  const line=el('button')
  line.title='定位到正在朗读的句子'
  const toggle=control('Pause','暂停朗读',pause,16)
  const finish=control('Square','停止朗读',stop,15)
  bar.append(icon('Volume2',17),line,toggle,finish)
  main.after(bar)

  let engine:SpeechSynthesis|undefined,current:SpeechSynthesisUtterance|undefined
  let pending:ReturnType<typeof utterances>|undefined
  let voices:SpeechSynthesisVoice[]=[],paused=false,wait=0
  function stop() {
    if(!engine) return
    const old=engine
    clearTimeout(wait)
    old.removeEventListener('voiceschanged',ready)
    engine=current=pending=undefined
    voices=[]
    old.cancel()
    if(paused) old.resume()
    paused=false
    CSS.highlights.delete('spoken')
    if(bar.contains(document.activeElement)) main.focus({preventScroll:true})
    bar.hidden=true
    line.textContent=''
    line.onclick=null
  }
  function unavailable() {
    stop()
    toast('没有可用的本机语音，请在系统设置中添加朗读语音后重试')
  }
  function paint() {
    toggle.title=toggle.ariaLabel=paused?'继续朗读':'暂停朗读'
    toggle.replaceChildren(icon(paused?'Play':'Pause',16))
    bar.dataset.paused=String(paused)
  }
  function pause() {
    if(!engine || !voices.length) return
    paused=!paused
    paint()
    if(paused) engine.pause()
    else {
      engine.resume()
      if(!current) next()
    }
  }
  function next() {
    if(!engine || paused) return
    const part=pending?.next().value
    if(!part) {
      if(line.disabled) toast('此处没有可朗读的文字')
      return stop()
    }
    const {value,at}=part
    const message=current=new SpeechSynthesisUtterance(value)
    const voice=localVoice(voices,value)
    message.voice=voice
    message.lang=voice.lang
    message.onend=()=>{
      if(current!==message) return
      current=undefined
      next()
    }
    message.onerror=()=>{
      if(current!==message) return
      stop()
      toast('朗读中断，请检查系统语音设置')
    }
    line.disabled=false
    line.textContent=value
    line.onclick=()=>{
      main.scrollTop+=at.getBoundingClientRect().top-main.getBoundingClientRect().top-main.clientHeight*.32
    }
    CSS.highlights.set('spoken',new Highlight(at))
    try {engine.speak(message)} catch {unavailable()}
  }
  function ready() {
    if(!engine) return
    voices=engine.getVoices().filter(v=>v.localService)
    if(!voices.length) return
    clearTimeout(wait)
    engine.removeEventListener('voiceschanged',ready)
    toggle.disabled=false
    next()
  }
  function start(selection?:Range) {
    stop()
    if(!window.speechSynthesis || !window.SpeechSynthesisUtterance) return unavailable()
    const root=article()
    pending=utterances(root,selection??fromHere(main,root))
    engine=window.speechSynthesis
    bar.hidden=false
    line.disabled=toggle.disabled=true
    paint()
    line.textContent='正在查找本机语音…'
    // Chromium may publish macOS voices after the first request.
    wait=window.setTimeout(unavailable,2500)
    engine.addEventListener('voiceschanged',ready)
    ready()
  }
  window.addEventListener('pagehide',stop)
  return {start,stop,active:()=>!bar.hidden}
}
