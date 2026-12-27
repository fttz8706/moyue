import {documentLanguage,type DocumentLanguage} from './prose'
export interface Statistics {
  words:number
  cjk:number
  characters:number
  language:DocumentLanguage
}

const characters=new Intl.Segmenter(undefined,{granularity:'grapheme'})
function points(text:string) {
  if(!/[\uD800-\uDBFF]/.test(text)) return text.length
  let count=0
  for(const _ of text) count++
  return count
}
export function graphemeCount(input:string) {
  const text=input.replace(/\r\n/g,'\n')
  let count=points(text)
  // Visit only clusters that can contain multiple code points. A single flag
  // or ZWJ emoji in a long manuscript must not force segmenting every letter.
  const special=/[\p{M}\p{Cf}\p{Emoji_Modifier}\p{Regional_Indicator}\u1100-\u11ff\ua960-\ua97f\ud7b0-\ud7ff\u0e33\u0eb3]/gu
  let spans:Intl.Segments|undefined,hit:RegExpExecArray|null
  while((hit=special.exec(text))) {
    spans??=characters.segment(text)
    const part=spans.containing(hit.index)
    if(!part) break
    count-=points(part.segment)-1
    special.lastIndex=part.index+part.segment.length
  }
  return count
}

// Count each Han character and kana once, including supplementary planes.
// Keep typographic and straight apostrophes and in-word hyphens together.
// Punctuation alone, including an em dash between words, is never a word.
const units=/([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+)|[[\p{L}\p{N}]--[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]]+[\p{M}]*(?:(?:['’\u2010\u2011\x2d_]|(?<=\p{N})[,.](?=\p{N}))?[[\p{L}\p{N}\p{M}]--[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]]+)*/gv
export function statistics(text:string):Statistics {
  const input=text.normalize('NFC')
  let words=0,cjk=0,hit:RegExpExecArray|null
  while((hit=units.exec(input))) {
    const run=hit[1]
    if(!run) {words++;continue}
    for(let i=0;i<run.length;i++) if((run.charCodeAt(i)&0xfc00)!==0xdc00) cjk++
  }
  return {words,cjk,characters:graphemeCount(input),language:documentLanguage(input)}
}
export function minutes({words,cjk}:Statistics,wpm:number) {
  // Round once after combining both rates, including for short mixed text.
  const rate=Number.isInteger(wpm) && wpm>=60 && wpm<=1000 ? wpm:240
  return Math.ceil((words*350+cjk*rate)/(350*rate))
}
export function wordCount(text:string) {
  const {words,cjk}=statistics(text)
  return words+cjk
}
