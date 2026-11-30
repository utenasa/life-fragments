import {readdir,readFile,writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {deflateSync} from 'node:zlib'
function chunk(type,data){
 const payload=Buffer.concat([Buffer.from(type),data])
 let crc=-1
 for(const b of payload){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
 const output=Buffer.alloc(payload.length+8)
 output.writeUInt32BE(data.length);payload.copy(output,4);output.writeUInt32BE((~crc)>>>0,output.length-4)
 return output
}
for(const size of [180,192,512]){
 const head=Buffer.alloc(13)
 head.writeUInt32BE(size);head.writeUInt32BE(size,4);head[8]=8;head[9]=2
 const pixels=Buffer.alloc(size*(1+3*size))
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const u=x/size-.50,v=y/size-.49,a=(u-v)*.707,b=(u+v)*.707
  const leaf=(a/.29)**2+(b/.135)**2<1
  const stem=Math.abs(b)<.009&&a>-.31&&a<.20
  const color=stem?[220,231,206]:leaf?[64,92,68]:[233,237,221]
  pixels.set(color,y*(1+3*size)+1+x*3)
 }
 await writeFile('dist/icon-'+size+'.png',Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]))
}
const paths=(await readdir('dist',{recursive:true,withFileTypes:true})).filter(f=>f.isFile()&&!['sw.js','_headers','.nojekyll'].includes(f.name)).map(f=>f.parentPath.replaceAll('\\','/').slice(4)+'/'+f.name).sort()
const hash=createHash('sha256')
hash.update(await readFile(new URL(import.meta.url)))
for(const p of paths)hash.update(await readFile('dist'+p))
await writeFile('dist/sw.js',`
const prefix='life-fragments:'+self.registration.scope+':'
const cacheName=prefix+${JSON.stringify(hash.digest('hex').slice(0,16))}
const urls=${JSON.stringify(paths)}.map(path=>new URL('.'+path,self.registration.scope).href)
const home=new URL('index.html',self.registration.scope).href
self.addEventListener('install',event=>event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(urls.map(url=>new Request(url,{cache:'reload'}))))))
self.addEventListener('message',event=>{if(event.data==='ACTIVATE')self.skipWaiting()})
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 await Promise.all((await caches.keys()).filter(key=>key.startsWith(prefix)&&key!==cacheName).map(key=>caches.delete(key)))
 await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
 const req=event.request
 if(req.method!=='GET'||!req.url.startsWith(self.registration.scope))return
 if(req.mode==='navigate'||urls.includes(req.url))event.respondWith((async()=>{
  const cache=await caches.open(cacheName)
  return (await cache.match(req.mode==='navigate'?home:req.url))||fetch(req)
 })())
})
`)
