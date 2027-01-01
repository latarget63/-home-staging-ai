const assert=require("node:assert/strict"),fs=require("node:fs");
const html=fs.readFileSync("public/index.html","utf8");
const part=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
const s=new Function(fs.readFileSync("public/surfaces.js","utf8")+";return surfaces")();
const W=360,H=240,N=W*H;
const layer=()=>({width:W,height:H,channels:1,data:new Uint8Array(N)});
for(const [start,end] of [[0,230],[130,360],[55,305]]){
 const wall=layer(),floor=layer(),src=new Uint8ClampedArray(4*N),mask=src.slice();
 for(let i=0;i<N;i++){
  const x=i%W,y=Math.floor(i/W),d=y-Math.round(145+.16*x);
  (d<0?wall:floor).data[i]=255;
  src.fill(d< -4?185:d<0?60:135,i*4,i*4+3);
  if(x>=start&&x<end&&y>95)mask[4*i+3]=255;
 }
 const result=s.rebuild(src,src.slice(),mask,W,H,wall,floor,{blend:.8,texture:1},true);
 assert.equal(result.boards,0);
}
(async()=>{
 const S=100,n=S*S,buf=new Float32Array(4*n),context=new Float32Array(3*n).fill(.5);
 buf.set(context);
 for(let y=10;y<25;y++)for(let x=10;x<25;x++){
  for(const i of [y*S+x,y*S+x+50]){
   buf[3*n+i]=1;
   for(let c=0;c<3;c++)buf[c*n+i]=0;
  }
 }
 const calls=[];
 const predict=async v=>{
  const count=v.slice(3*n).reduce((a,b)=>a+b,0);
  calls.push(count);
  if(count===225)assert.ok(v[1010]===.5||v[1060]===.5||v[1060]===1);
  structuredClone(v,{transfer:[v.buffer]});
  return new Float32Array(3*n).fill(calls.length===1?1:calls.length===2?.5:.6);
 };
 const stage=new Function("predictLama",part("async function regionPasses","function reviewRoom")+";return stagedLama")(predict);
 const selection={context,structure:true};
 const out=await stage(buf,S,0,0,S,S,selection);
 assert.deepEqual(calls,[225,225,450]);
 assert.equal(out[0],.5);
 assert.equal(out[1010],.5);
 assert.ok(Math.abs(out[1060]-.6)<.001);
 assert.equal(selection.context,undefined);
 console.log("OK — unsupported boards, separate regions and fallback");
})().catch(err=>{console.error(err);process.exitCode=1});
const pic=new Uint8ClampedArray(4*N).fill(180),selectionMask=pic.slice().fill(255);
assert(!s.stripe(pic,selectionMask,W,H));
for(let x=30;x<300;x++)for(let d=0;d<6;d++)pic[(Math.floor(132+x*.15+d)*W+x)*4+1]=65;
assert(s.stripe(pic,selectionMask,W,H));
assert(!s.stripe(pic,selectionMask.fill(0),W,H));
