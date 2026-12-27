import assert from 'node:assert/strict'
import {literalMatches} from '../shared/matches.ts'
import {graphemeCount,statistics} from '../shared/statistics.ts'
import {longStatistics,markdownStatistics} from '../src/prose-parser.ts'

// A deterministic stress check for mapping equivalent Unicode spellings
// back into original UTF-16 ranges. Run with node --import tsx.
const canonical=(s,matchCase)=>matchCase?s.normalize('NFC'):s.normalize('NFC').toLowerCase()
const segmenter=new Intl.Segmenter(undefined,{granularity:'grapheme'})
let seed=273010
const random=max=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%max
const options=['👩🏻‍💻','🎁','🇨🇦','🇺🇸','𠀀','中','文','語','아','아','a','B','r','e\u0301','É','á','Ä','ß','ñ','İ','0','3','’','‘','-','_',' ','\n','\r\n','f','é','x','o\u0308','ü','_','c\u0327','\u0301','✓','⛰️','\u200D']
let checked=0
for(let i=0;i<2500;i++) {
  const input=Array.from({length:1+random(96)},()=>options[random(options.length)]).join('')
  const expected=[...segmenter.segment(input)].length
  assert.equal(graphemeCount(input),expected,input)
  assert.equal(statistics(input).characters,expected,input)
  // Only use complete tokens for these normalization and mapping checks.
  const words=['Café','Cafe\u0301','İstanbul','élève','Å','A\u030a','ß','chapter','Written','he\u0301llo','中文','a','아','아']
  const terms=Array.from({length:1+random(32)},()=>words[random(words.length)])
  const doc=terms.join(' ')
  for(const matchCase of [false,true]) {
    const term=terms[random(terms.length)]
    let offset=0
    const spans=[]
    for(const word of terms) {
      if(canonical(word,matchCase)===canonical(term,matchCase)) spans.push({from:offset,to:offset+word.length})
      offset+=word.length+1
    }
    assert.deepEqual([...literalMatches(doc,term,{matchCase,wholeWord:true})],spans,JSON.stringify({doc,term,matchCase}))
    checked++
  }
}
console.log('OK',checked,'literal search comparisons and 2500 grapheme comparisons, seed 273010')
for (const chapter of [
  "## A linked heading\n\nDon't stop. A [quiet walk](https://example.org) near the river.\n\n",
  "## Trees\n\n中文、English and a well-known term.\n\n```js\nconst word = 5\n```\n\n",
  "A [link](relative.md) and a `literal`. Press **Return**.\n\n",
]) {
  const article=chapter.repeat(Math.ceil(250000/chapter.length))
  assert.deepEqual(longStatistics(article),markdownStatistics(article))
}
console.log('OK three independent long-form Markdown comparisons against a full parse')
