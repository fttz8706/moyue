import assert from 'node:assert/strict'
import {test} from 'node:test'
import {sentences} from '../src/speech'

test('speech follows punctuation and DOM offsets including spaces and inline English',()=>{
  const text='  天晴了！\nHe said “Hello.”  走吧？'
  const parts=[...sentences(text)]
  assert.deepEqual(parts.map(p=>p.value),['天晴了！','He said “Hello.”','走吧？'])
  for(const {start,value} of parts) assert.equal(text.slice(start,start+value.length),value)
})

test('long utterances keep emoji and accents intact with no missing text',()=>{
  const value='湖'.repeat(197)+'👩‍💻'+'e\u0301'.repeat(345)+'。'
  const parts=[...sentences(value)]
  assert.ok(parts.every(p=>p.value.length<=200 && !p.value.startsWith('\u0301')))
  assert.ok(parts.some(p=>p.value.includes('👩‍💻')))
  assert.equal(parts.map(p=>p.value).join(''),value)
})
