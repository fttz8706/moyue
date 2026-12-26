// A negative test for local substring search. A set bit is only a possibility.
// We always read the file and verify matches before showing a snippet.
function mix(value:number) {
  return Math.imul(value^(value>>>16),0x9e3779b1)>>>8
}
function pair(a:number,b:number) {
  return Math.imul(a,65599)+b | 0
}

export function signature(lower:string) {
  // Budget the bitmap by document length. Very large documents are scanned
  // directly, since a saturated bitmap cannot rule out any matches.
  if(lower.length>65536) return
  const size=2**Math.min(19,Math.max(11,Math.ceil(Math.log2(lower.length*16))))
  const bits=new Uint32Array(size>>>5)
  const add=(code:number)=>{
    const bit=mix(code)&(size-1)
    bits[bit>>>5]|=1<<(bit&31)
  }
  let prev=0,two=0
  for(let i=0;i<lower.length;i++) {
    const c=lower.charCodeAt(i)
    add(c)
    if(i) add(pair(prev,c))
    if(i>=2) add(pair(two,c))
    two=pair(prev,c)
    prev=c
  }
  return bits
}

export function probes(key:string) {
  const values:number[]=[]
  // Try the rarer trigrams first. For shorter queries also test the individual
  // characters, so collisions on a single pair don't cause many file reads.
  for(let i=key.length-1;i>=2;i--)
    values.push(mix(pair(pair(key.charCodeAt(i-2),key.charCodeAt(i-1)),key.charCodeAt(i))))
  if(key.length===2) values.push(mix(pair(key.charCodeAt(0),key.charCodeAt(1))))
  if(key.length<3) for(let i=0;i<key.length;i++) values.push(mix(key.charCodeAt(i)))
  return values
}

export function possible(bits:Uint32Array,values:number[]) {
  const mask=bits.length*32-1
  for(const value of values) {
    const bit=value&mask
    if(!(bits[bit>>>5]&(1<<(bit&31)))) return false
  }
  return true
}
