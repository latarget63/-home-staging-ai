const assert=require("node:assert/strict");
const s=new Function(require("node:fs").readFileSync("public/surfaces.js","utf8")+";return surfaces")();
const W=120,H=80,N=W*H;
for(const offset of [-3,3]){
 const rgb=new Uint8ClampedArray(4*N),a=rgb.slice();
 for(let i=0;i<N;i++){
  const x=i%W,y=Math.floor(i/W);
  rgb.fill(x>=30&&x<80?30:190,i*4,i*4+3);
  const gap=x>=52&&x<=54&&y>=32&&y<=35;
  a[i*4+3]=(x>=30+offset&&x<80+offset&&!gap)||x===97?255:0;
 }
 s.outline(rgb,a,W,H,7);
 const hit=(x,y)=>a[(y*W+x)*4+3];
 assert.equal(hit(53,34),255);
 assert.equal(hit(97,40),255);
 for(let x=23;x<87;x++)assert.equal(hit(x,40),x>=30&&x<80?255:0);
}
console.log("Outline checks passed");
