// A mod author may include a UTF-8 web definition as a named Windows RCDATA
// resource. Only read the resource table and that single bounded payload.
export async function webResource(file, pe, size, count, is32) {
  const end=pe+24+size+40*count
  if (end>1024*1024) throw Error('Oversized DLL header.')
  const header=new DataView(await file.slice(0,end).arrayBuffer())
  const dirs=pe+24+(is32?96:112)
  if (dirs+24>pe+24+size || header.getUint32(dirs-4,true)<3) return
  const addr=header.getUint32(dirs+16,true)
  const length=header.getUint32(dirs+20,true)
  if(!addr || !length) return
  const offset=(rva,n)=>{
    for(let i=0;i<count;i++){
      const base=pe+24+size+40*i
      const rel=rva-header.getUint32(base+12,true)
      if(rel<0 || rel+n>header.getUint32(base+16,true))continue
      const pos=header.getUint32(base+20,true)+rel
      if(pos>=end && pos+n<=file.size)return pos
    }
    throw Error('Invalid DLL resource range.')
  }
  const bytes=Math.min(length,512000)
  const start=offset(addr,bytes)
  const table=new DataView(await file.slice(start,start+bytes).arrayBuffer())
  function entries(at){
    const count=table.getUint16(at+12,true)+table.getUint16(at+14,true)
    if(count>4096 || at+16+8*count>bytes)throw Error('Oversized resource directory.')
    return Array.from({length:count},(_,i)=>{
      const key=table.getUint32(at+16+i*8,true)
      const ptr=table.getUint32(at+20+i*8,true)
      return {key,folder:!!(ptr>>>31),at:ptr&0x7fffffff}
    })
  }
  const type=entries(0).find(e=>e.folder&&e.key===10)
  if(!type)return
  const names=entries(type.at).filter(e=>{
    if(!e.folder || !(e.key>>>31)) return false
    const n=e.key&0x7fffffff
    const len=table.getUint16(n,true)
    if(len>32||n+2+len*2>bytes)return false
    const name=new TextDecoder('utf-16le').decode(new Uint8Array(table.buffer,n+2,len*2))
    return /^(webdashers|webgeodemod)(\.json)?$/i.test(name)
  })
  if(!names.length)return
  if(names.length!==1)throw Error('Ambiguous web resources.')
  const variants=entries(names[0].at)
  if(variants.length!==1 || variants[0].folder)throw Error('Expected a single web definition.')
  const pos=variants[0].at
  const n=table.getUint32(pos+4,true)
  if(!n || n>512000)throw Error('Web resource exceeds 512 KB.')
  const from=offset(table.getUint32(pos,true),n)
  return JSON.parse((await file.slice(from,from+n).text()).replace(/\0+$/,''))
}
