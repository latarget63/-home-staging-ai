const assert=require("node:assert/strict"),fs=require("fs");
const database=new Map();
const indexedDB={open(){
 const req={result:{close(){},transaction(){
  const tx={objectStore:()=>({
   put:(v,k)=>database.set(k,structuredClone(v)),
   get:k=>({result:structuredClone(database.get(k))}),
   clear:()=>database.clear(),
   index:()=>({openKeyCursor(){
    const keys=[...database.keys()].reverse();
    const cursor={};
    function advance(){
     const k=keys.shift();
     cursor.result=k?{primaryKey:k,continue:advance}:null;
     cursor.onsuccess();
    }
    queueMicrotask(advance);return cursor;
   }}),delete:k=>database.delete(k)
  })};
  setImmediate(()=>tx.oncomplete());return tx;
 }}};
 queueMicrotask(()=>req.onsuccess());return req;
}};
function canvas(){
 const c={width:3,height:2};
 const g={createImageData:(width,height)=>({width,height,data:new Uint8ClampedArray(width*height*4)}),
 putImageData:im=>c.im=im,getImageData:()=>c.im,drawImage:other=>c.im=other.im};
 c.getContext=()=>g;c.im=g.createImageData(3,2);
 return c;
}
const m=new Function("document","indexedDB","crypto",fs.readFileSync("public/masks.js","utf8")+";return localMasks")({createElement:canvas},indexedDB,require('crypto').webcrypto);
const html=fs.readFileSync("public/index.html","utf8");
(async()=>{
 const hash=await m.fingerprint(new Blob(["a"]));
 assert.notEqual(hash,await m.fingerprint(new Blob(["b"])));
 const id=m.key(hash,"auto",3,2);
 assert.notEqual(id,m.key(hash,"living",3,2));
 const c=canvas();c.im.data.fill(135);c.im.data[7]=0;
 const surface={width:3,height:2,channels:1,data:Uint8Array.of(0,255,255,0,0,255)};
 c.wall=surface;c.shield=canvas();c.structure=true;c.learning={group:"lounge",vector:[1,0,0,1,1]};
 await m.save(id,c,surface,c.shield);
 assert.equal(database.get(id).mask.bits.length,1);
 const guards=new WeakMap(),out=canvas();
 const restored=await m.restore(id,out,guards,(c,group)=>c.group=group);
 assert.deepEqual(restored.floor,surface);assert.deepEqual(out.wall,surface);
 assert(out.shield&&guards.has(out));assert.equal(out.group,"lounge");
 assert.equal(out.im.data[7],0);assert.equal(out.im.data[3],255);
 assert.equal(await m.restore("other",canvas()),null);
 for(let i=0;i<22;i++)await m.save("test"+i,c,surface,c.shield);
 assert.equal(database.size,20);assert(!database.has(id));
 await m.clear();assert.equal(database.size,0);
 let calls=0;
 const stage=new Function("predictLama",html.slice(html.indexOf("async function regionPasses"),html.indexOf("function reviewRoom"))+";return stagedLama")(async()=>++calls);
 await stage(new Float32Array(400),10,0,0,10,10,{fast:true,structure:true});
 assert.equal(calls,1);
 const s=new Function(fs.readFileSync("public/surfaces.js","utf8")+";return surfaces")();
 const W=100,H=80,L=W*H,src=new Uint8ClampedArray(L*4).fill(180),mask=src.slice().fill(0),d=src.slice();
 const wall={width:W,height:H,channels:1,data:new Uint8Array(L).fill(255)};
 const floor={...wall,data:new Uint8Array(L)};
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
  const i=y*W+x;
  if(y>=50){wall.data[i]=0;floor.data[i]=255;src.fill(125,4*i,4*i+3)}
  if(x>=30&&x<60&&y>=10&&y<70){mask[4*i+3]=255;d.fill(10,4*i,4*i+3)}
 }
 assert(s.planes(src,d,mask,W,0,0,W,H,wall,floor)>0);
 assert(d[4*(20*W+40)]>120);assert(d[4*(60*W+40)]<100);
 assert.equal(d[4*25],180);
 console.log("Mask storage, eviction, single pass and plane tests passed");
})().catch(err=>{console.error(err);process.exitCode=1});
