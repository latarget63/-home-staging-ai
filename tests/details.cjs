const assert=require("node:assert/strict");
const s=new Function(require("node:fs").readFileSync("public/surfaces.js","utf8")+";return surfaces")();
const W=400,H=300,N=W*H,rgb=new Uint8ClampedArray(4*N).fill(170),a=new Uint8ClampedArray(4*N);
const map=f=>({width:W,height:H,channels:1,data:Uint8Array.from({length:N},(_,i)=>f(i%W,Math.floor(i/W))?255:0)});
const rect=(l,t,r,b)=>(x,y)=>x>=l&&x<r&&y>=t&&y<b;
const parts=[];
function object(label,test){
 const mask=map(test);
 parts.push({label,mask});
 for(let i=0;i<N;i++)if(mask.data[i])a[i*4+3]=255;
}
const index=(x,y)=>(y*W+x)*4;
const hit=(x,y)=>a[index(x,y)+3]>0;
object("television",(x,y)=>rect(25,45,95,120)(x,y)&&!rect(32,54,46,99)(x,y));
object("plant",rect(120,98,145,124));
object("pot",rect(120,158,145,165));
object("sofa",rect(215,138,353,215));
for(let y=124;y<158;y++)rgb[index(132,y)+1]=45;
for(let x=134;x<177;x++)rgb[index(x,105)+1]=201;
for(let x=240;x<300;x++)for(let y=215;y<233;y++)rgb[index(x,y)+1]=32;
for(let y=215;y<H;y++)rgb[index(315,y)+1]=32;
s.details(rgb,a,W,H,parts,map((x,y)=>y>=215));
assert(hit(39,77)&&!hit(24,78));
assert(hit(148,105)&&!hit(172,105));
assert(hit(132,136)&&!hit(131,136));
assert(hit(255,230)&&!hit(255,233)&&!hit(315,219));
assert(!hit(180,172));
console.log("Screen, foliage, stem and contact shadow checks passed");
