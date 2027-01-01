const assert=require("node:assert/strict"),fs=require("node:fs");
const s=new Function(fs.readFileSync("public/surfaces.js","utf8")+";return surfaces")();
const W=360,H=240,N=W*H;
function run(pattern,expected){
 const floor={width:W,height:H,channels:1,data:new Uint8Array(N)};
 const src=new Uint8ClampedArray(N*4),out=src.slice().fill(140),mask=src.slice();
 for(let i=0;i<N;i++){
  const x=i%W,y=Math.floor(i/W);
  if(y>=120)floor.data[i]=255;
  if(x>=133&&x<=226)mask[4*i+3]=255;
  src[4*i+1]=pattern(x,y);
 }
 const n=s.repeat(src,out,mask,W,H,floor,1);
 let hits=0,miss=0;
 for(let i=0;i<N;i++){
  if(!mask[4*i+3]||i<120*W)assert.equal(out[4*i+1],140);
  if(mask[4*i+3]&&i>160*W&&src[4*i+1]<110){
   if(out[4*i+1]<136)hits++;else miss++;
  }
 }
 if(expected){assert.ok(n>4000);assert.ok(hits>miss)}else assert.equal(n,0);
}
run((x,y)=>x%24===0||y%23===0?95:145,true);
run((x,y)=>(y+Math.abs(x%32-16))%12===0?95:145,true);
run((x,y)=>(x+Math.round(y*.3))%(y<168?16:21)===0?95:145,true);
run(()=>150,false);
let seed=23;
run(()=>100+((seed=seed*16807%2147483647)%90),false);
const a=new Function(fs.readFileSync("public/adaptive.js","utf8")+";return adaptive")();
const clean={checked:true,residuals:[]};
assert.ok(a.penalty(clean)<a.penalty({...clean,blur:true}));
assert.ok(a.penalty(clean)<a.penalty({...clean,residuals:["lit"]}));
console.log("Pattern and retry tests passed");
