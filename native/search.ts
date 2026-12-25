import {basename} from 'node:path'
import {realpath} from 'node:fs/promises'
import {readDocument} from './files'
import {folderEntries, isMarkdown} from './folders'
import type {Hit} from './shared'

export function score(name:string, query:string) {
  const lower = name.normalize('NFC').toLowerCase()
  const key = query.normalize('NFC').toLowerCase()
  const at = lower.indexOf(key)
  if (at>=0) return at ? 100+at : 0
  let cursor = -1, gaps = 0
  for (const c of key.replaceAll(' ','')) {
    const i = lower.indexOf(c,cursor+1)
    if (i<0) return Infinity
    gaps += i-cursor-1
    cursor = i
  }
  return 500+gaps
}

// Traverse on demand without subscribing watchers or caching private document text.
export async function search(roots:string[], known:string[], query:string, body:boolean, cancelled:()=>boolean) {
  const key = query.trim().slice(0,200).toLowerCase()
  const queue = [...roots], visited = new Set<string>(), paths = new Set(known.filter(isMarkdown))
  for (const path of queue) {
    if (cancelled()) return []
    if (visited.has(path)) continue
    visited.add(path)
    if (await realpath(path).catch(()=>null)!==path) continue
    for (const file of await folderEntries(path).catch(()=>[])) {
      if (file.directory) queue.push(file.path)
      else paths.add(file.path)
    }
  }
  if (!body || !key) {
    return [...paths].map(path=>({path,rank:score(basename(path),key)}))
      .filter(row=>Number.isFinite(row.rank)).sort((a,b)=>a.rank-b.rank).slice(0,100)
  }
  const hits:Hit[] = []
  let sequence = 0
  const files = [...paths]
  async function worker() {
    while (sequence<files.length && hits.length<100 && !cancelled()) {
      const path = files[sequence++]
      const file = await readDocument(path).catch(()=>null)
      if (!file || cancelled()) continue
      const text = file.text
      const lower = text.toLowerCase()
      let nth = 0, last = -1, count = 0
      for (let i=lower.indexOf(key);i!==-1 && count<5;i=lower.indexOf(key,i+key.length)) {
        if (i>last) {
          const start = text.lastIndexOf('\n',i)+1
          last = text.indexOf('\n',i)
          if (last<0) last=text.length
          const snippet = text.slice(Math.max(start,i-38),Math.min(last,i+key.length+78)).trim()
          hits.push({path,snippet,nth})
          count++
        }
        nth++
      }
    }
  }
  await Promise.all([worker(),worker(),worker()])
  return hits.slice(0,100)
}
