import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const names="splitObjects,cropAround,modelInput,maskDistance,blendAlpha,colorField,blendPatch,stillThere,fillHole";
const {splitObjects,cropAround,modelInput,maskDistance,blendAlpha,colorField,blendPatch,stillThere,fillHole}=
 new Function(readFileSync(new URL("../public/erase.js",import.meta.url),"utf8")+";return {"+names+"}")();

function selection(W,H,rects){
 const d=new Uint8ClampedArray(W*H*4);
 for(const [x0,y0,x1,y1] of rects)for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)d[4*(y*W+x)+3]=255;
 return d;
}
const part=(W,H,r)=>{const a=selection(W,H,[r]);return {mask:{width:W,height:H,channels:1,data:Uint8Array.from({length:W*H},(_,i)=>a[4*i+3])}}};

test("objets séparés, du plus grand au plus petit",()=>{
 const {objects,at}=splitObjects(selection(900,600,[[20,300,140,400],[400,200,800,500]]),900,600);
 assert.equal(objects.length,2);
 assert.equal(at(500,300),1);assert.equal(at(50,350),2);
 assert(objects[0].x0<=400&&objects[0].x1>=800&&objects[0].y0<=200&&objects[0].y1>=500);
});
test("deux catégories qui se touchent sont séparées et tous les pixels attribués",()=>{
 const W=600,H=400,mask=selection(W,H,[[95,95,405,305],[250,295,290,390]]);
 const {objects,at}=splitObjects(mask,W,H,[part(W,H,[100,100,400,300]),part(W,H,[250,300,290,390])]);
 assert.equal(objects.length,2);
 assert.notEqual(at(120,200),at(275,370));
 for(let y=95;y<305;y++)for(let x=95;x<405;x++)assert(at(x,y)>0);
});
test("les miettes proches sont regroupées et le nombre est plafonné",()=>{
 assert.equal(splitObjects(selection(900,600,[[300,200,600,500],[605,300,612,306]]),900,600).objects.length,1);
 const many=Array.from({length:40},(_,i)=>[(i%8)*110+5,Math.floor(i/8)*110+5,(i%8)*110+70,Math.floor(i/8)*110+70]);
 const {objects,at}=splitObjects(selection(900,600,many),900,600);
 assert.equal(objects.length,12);
 for(const [x,y] of many)assert(at(x+20,y+20)>0);
});
test("recadrage : contexte, limites de la photo et tailles FLUX",()=>{
 const W=4000,H=3000;
 for(const box of [{x0:0,y0:1800,x1:700,y1:3000},{x0:3500,y0:0,x1:4000,y1:3000},{x0:1900,y0:1400,x1:1950,y1:1450},{x0:0,y0:0,x1:W,y1:H},{x0:0,y0:1500,x1:W,y1:1560}]){
  const c=cropAround(box,W,H);
  assert(c.x>=0&&c.y>=0&&c.x+c.w<=W&&c.y+c.h<=H);
  assert(c.x<=box.x0&&c.y<=box.y0&&c.x+c.w>=box.x1&&c.y+c.h>=box.y1);
  assert(c.inputWidth<512&&c.inputHeight<512);
  for(const n of [c.width,c.height])assert(n>=256&&n<=1024&&n%32===0);
  assert.equal(Math.max(c.width,c.height),1024);
 }
 const c=cropAround({x0:0,y0:1800,x1:700,y1:3000},W,H);
 assert(c.w>=700+2*.3*1200-1,"le contexte perdu au bord est repris de l’autre côté");
 const tiny=cropAround({x0:0,y0:0,x1:50,y1:50},300,200);
 assert(tiny.w<=300&&tiny.h<=200);
 assert.equal(modelInput(1024,1024).inputWidth,496);
});
test("raccord d’un meuble touchant le bord : plein au bord, doux ailleurs, nul hors zone",()=>{
 const w=200,h=160,mask=new Uint8Array(w*h);
 for(let y=60;y<h;y++)for(let x=0;x<80;x++)mask[y*w+x]=1;
 const distance=maskDistance(mask,w,h),alpha=blendAlpha(distance,3,8);
 for(let y=60;y<h;y++)assert.equal(alpha[y*w],1);
 for(let x=0;x<80;x++)assert.equal(alpha[(h-1)*w+x],1);
 const line=Array.from({length:20},(_,i)=>alpha[120*w+79+i]);
 for(let i=1;i<line.length;i++)assert(line[i]<=line[i-1]);
 assert(line[6]>0&&line[6]<1);assert.equal(line[12],0);

 // Same scene with a color cast: only the zone may change, and it must match.
 const source=new Uint8ClampedArray(4*w*h),generated=source.slice();
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=4*(y*w+x);
  for(let c=0;c<3;c++){source[i+c]=[170,160,150][c]+x*.1;generated[i+c]=source[i+c]+[-18,-6,12][c]}
  if(mask[y*w+x])source[i]=source[i+1]=source[i+2]=30;
  source[i+3]=generated[i+3]=255;
 }
 const out=source.slice(),field=colorField(source,generated,distance,w,h,3,25);
 blendPatch(out,generated,alpha,field,w,h);
 assert.equal(field.mismatch,0);
 for(let i=0;i<w*h;i++)for(let c=0;c<4;c++){
  const k=4*i+c;
  if(!alpha[i]||c===3)assert.equal(out[k],source[k]);
  else if(mask[i])assert(Math.abs(out[k]-([170,160,150][c]+(i%w)*.1))<=3);
 }
});
test("couleur : les contenus différents sur le pourtour sont ignorés",()=>{
 const w=240,h=240,mask=new Uint8Array(w*h);
 for(let y=80;y<160;y++)for(let x=80;x<160;x++)mask[y*w+x]=1;
 const d=maskDistance(mask,w,h),a=new Uint8ClampedArray(4*w*h).fill(140),b=new Uint8ClampedArray(4*w*h).fill(130),skip=new Uint8Array(w*h);
 for(let y=70;y<100;y++)for(let x=160;x<190;x++)for(let c=0;c<3;c++)b[4*(y*w+x)+c]=20;
 const f=colorField(a,b,d,w,h,2,20,skip);
 assert(f.mismatch>0);assert(Math.abs(f.offset(120,120,0)-10)<1);
 skip.fill(1);
 assert.equal(colorField(a,b,d,w,h,2,20,skip).offset(120,120,0),0);
});

test("un élément posé sur un meuble est retiré avec lui",()=>{
 const W=600,H=400,bed=[100,150,400,350],pillow=[150,140,250,200],lamp=[450,100,500,200];
 const mask=selection(W,H,[bed,pillow,lamp]);
 const {objects,at}=splitObjects(mask,W,H,[part(W,H,pillow),part(W,H,bed),part(W,H,lamp)]);
 assert.equal(objects.length,2);
 assert.equal(at(200,145),at(300,300));assert.notEqual(at(470,150),at(300,300));
});
test("objet resté en place : reconnu même décalé, pas confondu avec un retrait",()=>{
 const w=240,h=160,mask=new Uint8Array(w*h),a=new Uint8ClampedArray(4*w*h),moved=a.slice(),empty=a.slice();
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=4*(y*w+x),draw=(d,dx)=>{const v=((Math.floor((x+dx)/30)+Math.floor(y/30))%2)?60:190;d[i]=v;d[i+1]=v*.8;d[i+2]=v*.6};
  if(x>20&&x<220&&y>20&&y<140)mask[y*w+x]=1;
  draw(a,0);draw(moved,3);empty[i]=170+x*.1;empty[i+1]=150;empty[i+2]=130;
 }
 assert.equal(stillThere(a,moved,mask,w,h),true);
 assert.equal(stillThere(a,empty,mask,w,h),false);
 assert.equal(stillThere(empty,empty,mask,w,h),false);
});
test("remplissage : l’objet disparaît, le reste est intact",()=>{
 const w=100,h=80,a=new Uint8ClampedArray(4*w*h).fill(200),alpha=new Float32Array(w*h);
 for(let y=30;y<h;y++)for(let x=0;x<50;x++){alpha[y*w+x]=1;a[4*(y*w+x)]=0}
 const out=fillHole(a,alpha,w,h);
 for(let i=0;i<out.length;i++)assert.equal(out[i],200);
});

test("deux fragments partageant un long bord forment un seul meuble",()=>{
 const W=600,H=400,a=[100,50,180,350],b=[180,50,260,350];
 assert.equal(splitObjects(selection(W,H,[a,b]),W,H,[part(W,H,a),part(W,H,b)]).objects.length,1);
 const tall=[260,20,330,350],low=[330,200,500,350];
 assert.equal(splitObjects(selection(W,H,[tall,low]),W,H,[part(W,H,tall),part(W,H,low)]).objects.length,2);
});
