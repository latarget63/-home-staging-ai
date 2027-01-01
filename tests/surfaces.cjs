const assert=require("node:assert/strict");
const s=new Function(require("node:fs").readFileSync("public/surfaces.js","utf8")+";return surfaces")();
const W=360,H=240,N=W*H,map=()=>({width:W,height:H,channels:1,data:new Uint8Array(N)});
for(const slope of [-.18,.18,0]){
 const wall=map(),floor=map(),mask=new Uint8ClampedArray(N*4),src=mask.slice();
 const line=x=>Math.round(155+slope*(x-180));
 for(let k=0;k<N;k++){
  const y=Math.floor(k/W),x=k%W,d=y-line(x);
  (d>=0?floor:wall).data[k]=255;
  src.fill(d< -4?205:d<0?65:135+(x%12)*3,k*4,k*4+3);
  if(x>=110&&x<=240&&y>=95)mask[4*k+3]=255;
 }
 const opts={texture:1,blend:.8},out=src.map((v,i)=>mask[i-i%4+3]?100:v);
 const original=out.slice();
 assert.deepEqual(s.rebuild(src,out,mask,W,H,null,null,opts,false),{walls:0,boards:0,ground:0});
 assert.deepEqual(out,original);
 assert.equal(s.rebuild(src,out,mask,W,H,wall,floor,opts,true).ground,0);
 const result=s.rebuild(src,out,mask,W,H,wall,floor,opts,false);
 for(const count of Object.values(result))assert.ok(count>0);
 for(let i=0;i<out.length;i++)if(!mask[i-i%4+3])assert.equal(out[i],original[i]);
 assert.ok(out[4*(120*W+180)]>140);
 assert.ok(out[4*((line(180)-2)*W+180)]<90);
 assert.ok(s.blurScore(original,mask,W,H));
 assert.ok(!s.blurScore(src,mask,W,H));
 const bits=map().data,rug=bits.slice(),blocked=bits.slice(),k=210*W+120;
 bits[k]=rug[k]=blocked[k+1]=255;
 bits[k+50]=255;
 src[4*(k+51)+1]=45;
 s.contours(bits,rug,blocked,src,W,H,1,floor);
 assert.equal(bits[k+1],0);
 assert.equal(bits[k-1],255);
 assert.equal(bits[k+51],255);
}
console.log("Surface checks passed");
