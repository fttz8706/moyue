import {control,el} from './ui'
import {icon} from './icons'
import {saveCard} from './export'

const width=540,margin=45,measure=width-2*margin
const tooLong='摘录过长，无法完整放入一张图片。请缩短选文后重试。'

// Prefer word boundaries in mixed-language paragraphs. Emergency breaks in
// unspaced words (e.g. URLs) must still leave graphemes intact.
function wrap(ctx:CanvasRenderingContext2D,text:string) {
  const words=new Intl.Segmenter('zh',{granularity:'word'})
  const glyphs=new Intl.Segmenter('zh')
  const lines:string[]=[]
  const fits=(s:string)=>ctx.measureText(s).width<=measure
  for(const paragraph of text.split(/\r\n?|\n/)) {
    let line=''
    for(const {segment} of words.segment(paragraph)) {
      if(fits(line+segment)) {line+=segment;continue}
      if(line && /^[，。？！、；：」』）”’.,!?;:]/.test(segment) && ctx.measureText(line+segment).width<=measure+18) {
        line+=segment
        continue
      }
      if(line) lines.push(line)
      line=''
      if(fits(segment)) {line=segment;continue}
      for(const glyph of glyphs.segment(segment)) {
        if(!fits(glyph.segment)) throw new Error(tooLong)
        if(!fits(line+glyph.segment)) {lines.push(line);line=''}
        line+=glyph.segment
      }
    }
    lines.push(line)
  }
  return lines
}

function paint(canvas:HTMLCanvasElement,text:string,source:string) {
  if(source.length>10000) throw new Error(tooLong)
  const ctx=canvas.getContext('2d')!
  const theme=getComputedStyle(document.documentElement)
  const size=text.length<100?23:20,leading=size+15
  const body=size+'px '+theme.getPropertyValue('--serif')
  const credit='14px '+theme.getPropertyValue('--sans')
  ctx.font=body
  const lines=wrap(ctx,text)
  ctx.font=credit
  const footer=source?wrap(ctx,source):[]
  const end=86+lines.length*leading
  const height=end+(footer.length?footer.length*23+68:46)
  if(height*2>16384) throw new Error(tooLong)
  canvas.width=width*2
  canvas.height=height*2
  canvas.ariaLabel=[text,source].filter(Boolean).join('\n')
  ctx.scale(2,2)
  ctx.fillStyle='#faf9f3'
  ctx.fillRect(0,0,width,height)
  ctx.fillStyle='#2b725b'
  ctx.save()
  ctx.translate(margin,37)
  for(let i=0;i<2;i++) {
    ctx.fill(new Path2D('M 14 0 C 4 4 0 10 0 18 A 7 7 0 1 0 7 11 Q 8 6 15 3 Z'))
    ctx.translate(20,0)
  }
  ctx.restore()
  ctx.fillStyle='#cfdbd0'
  ctx.fillRect(margin+53,50,measure-53,1)
  ctx.font=body
  ctx.fillStyle='#1e332d'
  lines.forEach((line,i)=>ctx.fillText(line,margin,86+size+leading*i))
  if(source) {
    ctx.fillStyle='#45836a'
    ctx.fillRect(margin,end+17,32,2)
    ctx.fillStyle='#536961'
    ctx.font=credit
    footer.forEach((line,i)=>ctx.fillText(line,margin,end+52+i*23))
  }
}

export function quoteCard(text:string,file:string,chapter:string,toast:(s:string)=>void) {
  if(!text) return toast('请先选中要摘录的文字')
  const dialog=el('dialog','','sheet')
  dialog.id='quote-card'
  dialog.ariaLabel='摘录卡片'
  const head=el('div','','sheet-head')
  const badge=el('span','','note-badge')
  badge.append(icon('ImageDown',17))
  const dimensions=el('small')
  const close=control('X','关闭',()=>dialog.close(),16)
  head.append(badge,el('strong','摘录卡片'),dimensions,close)
  const preview=el('div','','card-preview')
  const canvas=el('canvas')
  canvas.role='img'
  const message=el('p')
  message.role='status'
  const actions=el('div','','sheet-actions')
  const label=el('label'),hide=el('input')
  hide.type='checkbox'
  label.append(hide,'隐藏来源')
  const cancel=el('button','取消','cancel')
  const save=el('button','保存图片…','primary')
  actions.append(label,cancel,save)
  dialog.append(head,preview,message,actions)
  function render() {
    try {
      paint(canvas,text,hide.checked?'':[file,chapter].filter(Boolean).join('  ·  '))
      preview.replaceChildren(canvas)
      dimensions.textContent=canvas.width+' × '+canvas.height+' px'
      save.disabled=false
      message.textContent=''
    } catch {
      preview.replaceChildren()
      dimensions.textContent=''
      save.disabled=true
      message.textContent=tooLong
    }
  }
  hide.onchange=render
  cancel.onclick=()=>dialog.close()
  dialog.onclose=()=>dialog.remove()
  save.onclick=async()=>{
    save.disabled=cancel.disabled=close.disabled=hide.disabled=true
    message.textContent='正在准备图片…'
    dialog.oncancel=e=>e.preventDefault()
    try {
      const result=await saveCard(canvas)
      if(result.saved) {
        dialog.close()
        toast('摘录卡片已保存')
      } else message.textContent=result.error??''
    } catch {message.textContent='无法保存图片，请重试'}
    finally {
      save.disabled=cancel.disabled=close.disabled=hide.disabled=false
      dialog.oncancel=null
    }
  }
  document.body.append(dialog)
  render()
  dialog.showModal()
}
