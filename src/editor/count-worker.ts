import {longStatistics} from '../prose-parser'

self.onmessage=({data}:{data:{id:number,text:string}})=>{
  try {self.postMessage({id:data.id,stats:longStatistics(data.text)})}
  catch {self.postMessage({id:data.id})}
}
