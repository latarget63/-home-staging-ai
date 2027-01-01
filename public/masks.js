// Device-only, exact-file selection cache. Store binary geometry only.
const localMasks=(()=>{
 const limit=20;
 function pack(m,channel=0){
  if(!m)return null;
  const {width,height,data,channels=4}=m,n=width*height;
  const bits=new Uint8Array(Math.ceil(n/8));
  for(let i=0;i<n;i++)if(data[i*channels+channel]>=128)bits[i>>3]|=1<<(i&7);
  return {width,height,bits};
 }
 function unpack(m,canvas=false){
  if(!m)return null;
  const {width,height,bits}=m,n=width*height;
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||n>24000000||bits.length!==Math.ceil(n/8))throw Error("Masque invalide");
  const data=new Uint8Array(n);
  for(let i=0;i<n;i++)if(bits[i>>3]&(1<<(i&7)))data[i]=255;
  if(!canvas)return {width,height,channels:1,data};
  const c=document.createElement("canvas");c.width=width;c.height=height;
  const g=c.getContext("2d"),im=g.createImageData(width,height);
  for(let i=0;i<n;i++)if(data[i])im.data.set([239,66,58,255],4*i);
  g.putImageData(im,0,0);return c;
 }
 const raster=c=>c?pack(c.getContext("2d").getImageData(0,0,c.width,c.height),3):null;
 async function fingerprint(file){
  const hash=await crypto.subtle.digest("SHA-256",await file.arrayBuffer());
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("");
 }
 const key=(digest,room,w,h)=>["59",digest,room,w,h].join("/");
 function transaction(write,run){
  return new Promise((resolve,reject)=>{
   const open=indexedDB.open("home-staging-masks",1);
   open.onupgradeneeded=()=>open.result.createObjectStore("masks").createIndex("date","at");
   open.onerror=open.onblocked=()=>reject(Error("Stockage indisponible"));
   open.onsuccess=()=>{
    const db=open.result;
    try{
     const tx=db.transaction("masks",write?"readwrite":"readonly");
     tx.onabort=()=>reject(tx.error);
     const req=run(tx.objectStore("masks"));
     tx.oncomplete=()=>resolve(req?.result);
    }catch(error){reject(error)}
    finally{db.close()}
   };
  });
 }
 function save(id,c,floor,keep){
  const {group,vector}=c.learning;
  const entry={at:Date.now(),mask:raster(c),floor:pack(floor),wall:pack(c.wall),
   shield:raster(c.shield),keep:raster(keep),room:!!c.structure,group,vector,coverage:c.coverage,
   edited:!!(c.edited||c.edits?.length)};
  return transaction(true,store=>{
   store.put(entry,id);
   const cursor=store.index("date").openKeyCursor(null,"prev");
   let seen=0;
   cursor.onsuccess=()=>{
    const v=cursor.result;
    if(v){if(++seen>limit)store.delete(v.primaryKey);v.continue()}
   };
  });
 }
 async function restore(id,c,guards,apply){
  const e=await transaction(false,store=>store.get(id));
  if(!e||e.mask.width!==c.width||e.mask.height!==c.height)return null;
  const mask=unpack(e.mask,true),floor=unpack(e.floor),wall=unpack(e.wall);
  const shield=unpack(e.shield,true),keep=unpack(e.keep,true);
  apply(c,e.group,e.vector);
  Object.assign(c,{shield,wall,structure:e.room||null,coverage:e.coverage,edited:e.edited,
   restored:true,views:0,roomInfo:"Sélection locale retrouvée. "});
  if(keep)guards.set(c,keep);
  c.getContext("2d").drawImage(mask,0,0);
  return {floor};
 }
 return {key,fingerprint,save,restore,pack,unpack,clear:()=>transaction(true,s=>s.clear())};
})();
