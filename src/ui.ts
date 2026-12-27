import {t} from '../shared/i18n'
import {icon,type Icon} from './icons'
export const $ = <T extends HTMLElement = HTMLElement>(s:string)=>document.querySelector<T>(s)!
export function el<K extends keyof HTMLElementTagNameMap>(tag:K,text='',cls='') {
  const node=document.createElement(tag)
  if (cls) node.className=cls
  if (text) node.textContent=text
  return node
}
export function control(glyph:Icon,title:string,fn:()=>void,size=15) {
  const button=el('button')
  button.append(icon(glyph,size))
  button.ariaLabel=title
  button.title=title
  button.onclick=event=>{event.stopPropagation();fn()}
  return button
}
export function read<T>(key:string,fallback:T):T {
  try {return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback}
  catch {return fallback}
}
export const nameOf=(path:string)=>path.split('/').at(-1)||t('快速入门.md')
export function pop(card:HTMLElement,rect:DOMRect,side=false) {
  card.hidden=false
  const x=side ? rect.right+14 : rect.left+rect.width/2-card.offsetWidth/2
  const y=side ? rect.y-16 : rect.top-card.offsetHeight-10
  card.style.left=Math.max(10,Math.min(innerWidth-card.offsetWidth-10,x))+'px'
  card.style.top=Math.max(10,Math.min(innerHeight-card.offsetHeight-10,y<10 ? rect.bottom+10:y))+'px'
}
