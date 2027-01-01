// Object-by-object removal: geometry, color and blending. No DOM access here,
// so the whole file can be tested in Node (tests/erase.test.js).
const MAX_OBJECTS=12;

// A pillow on a bed or a drawer in a cabinet belongs to the larger object:
// removing it separately would leave pieces of furniture behind.
function wholeObjects(parts,gw,gh){
 const list=parts.map(({mask:m})=>{
  const bits=new Uint8Array(gw*gh);let area=0;
  for(let i=0;i<bits.length;i++){
   const x=Math.floor((i%gw+.5)*m.width/gw),y=Math.floor((((i/gw)|0)+.5)*m.height/gh);
   if(m.data[(y*m.width+x)*m.channels]>=128){bits[i]=1;area++}
  }
  return {bits,area};
 }).filter(o=>o.area).sort((a,b)=>b.area-a.area);
 const whole=[];
 for(const o of list){
  const host=whole.find(w=>{let n=0;for(let i=0;i<o.bits.length;i++)n+=o.bits[i]&w.bits[i];return n>o.area*.5});
  if(!host){whole.push(o);continue}
  for(let i=0;i<o.bits.length;i++)host.bits[i]|=o.bits[i];
 }
 return whole.map(o=>o.bits);
}
// Two fragments with a long common edge that together fill a rectangle are one
// piece of furniture labelled twice by the detector. Updates `boxes` so that both ids share one entry.
function joinFragments(ids,gw,gh,boxes){
 const perimeter=new Map(),shared=new Map();
 const edge=(a,b)=>{
  if(a===b)return;
  for(const id of [a,b])if(id)perimeter.set(id,(perimeter.get(id)||0)+1);
  if(a&&b){const key=Math.min(a,b)*65536+Math.max(a,b);shared.set(key,(shared.get(key)||0)+1)}
 };
 for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){
  const i=y*gw+x;
  if(!x)edge(0,ids[i]);
  if(!y)edge(0,ids[i]);
  edge(ids[i],x+1<gw?ids[i+1]:0);edge(ids[i],y+1<gh?ids[i+gw]:0);
 }
 for(const [key,n] of shared){
  const a=Math.floor(key/65536),b=key%65536,p=boxes.get(a),q=boxes.get(b);
  if(p===q||n<.18*Math.min(perimeter.get(a),perimeter.get(b)))continue;
  const o={x0:Math.min(p.x0,q.x0),y0:Math.min(p.y0,q.y0),x1:Math.max(p.x1,q.x1),y1:Math.max(p.y1,q.y1),area:p.area+q.area,ids:[...p.ids,...q.ids]};
  // Only when the whole is compact: a bed and the cabinet next to it are not.
  if(o.area<.75*(o.x1-o.x0)*(o.y1-o.y0))continue;
  for(const id of o.ids)boxes.set(id,o);
 }
}
// Split a selection into objects on a coarse grid. `parts` are the detected
// categories ({mask:{data,width,height,channels}}); painted areas without a
// detection become their own objects. Every selected pixel gets an object.
function splitObjects(alpha,W,H,parts=[]){
 const scale=Math.min(1,480/Math.max(W,H));
 const gw=Math.max(1,Math.round(W*scale)),gh=Math.max(1,Math.round(H*scale)),N=gw*gh;
 const cells=new Uint8Array(N),ids=new Uint16Array(N);
 const column=Int32Array.from({length:W},(_,x)=>Math.min(gw-1,Math.floor(x*gw/W)));
 const row=Int32Array.from({length:H},(_,y)=>Math.min(gh-1,Math.floor(y*gh/H)));
 for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(alpha[4*(y*W+x)+3])cells[row[y]*gw+column[x]]=1;
 const around=(i,visit)=>{
  const x=i%gw,y=(i/gw)|0;
  for(let b=Math.max(0,y-1);b<=Math.min(gh-1,y+1);b++)
   for(let a=Math.max(0,x-1);a<=Math.min(gw-1,x+1);a++)visit(b*gw+a);
 };
 let next=1;
 function components(accept,smallest,seeds){
  const seen=new Uint8Array(N);
  for(let i=0;i<N;i++){
   if(seen[i]||ids[i]||!cells[i]||!accept(i))continue;
   const queue=[i];seen[i]=1;
   for(let k=0;k<queue.length;k++)around(queue[k],j=>{
    if(!seen[j]&&!ids[j]&&cells[j]&&accept(j)){seen[j]=1;queue.push(j)}
   });
   if(queue.length<smallest)continue;
   for(const j of queue){ids[j]=next;seeds?.push(j)}
   next++;
  }
 }
 const front=[];
 for(const bits of wholeObjects(parts,gw,gh))components(i=>bits[i],Math.max(4,N*.0004),front);
 // Margins and gaps between detections go to the nearest object.
 for(let k=0;k<front.length;k++)around(front[k],j=>{
  if(cells[j]&&!ids[j]){ids[j]=ids[front[k]];front.push(j)}
 });
 components(()=>true,1,null);

 const boxes=new Map();
 for(let i=0;i<N;i++){
  if(!ids[i])continue;
  const x=i%gw,y=(i/gw)|0,o=boxes.get(ids[i])||{x0:x,y0:y,x1:x+1,y1:y+1,area:0,ids:[ids[i]]};
  o.x0=Math.min(o.x0,x);o.y0=Math.min(o.y0,y);o.x1=Math.max(o.x1,x+1);o.y1=Math.max(o.y1,y+1);o.area++;
  boxes.set(ids[i],o);
 }
 joinFragments(ids,gw,gh,boxes);
 // Group crumbs with a close neighbor: each object is one paid generation.
 const list=[...new Set(boxes.values())],size=o=>(o.x1-o.x0)*(o.y1-o.y0);
 const join=(a,b)=>({x0:Math.min(a.x0,b.x0),y0:Math.min(a.y0,b.y0),x1:Math.max(a.x1,b.x1),y1:Math.max(a.y1,b.y1),area:a.area+b.area,ids:[...a.ids,...b.ids]});
 list.sort((a,b)=>a.area-b.area);
 for(let k=0;k<list.length&&list.length>1;){
  const small=list[k],crowded=list.length>MAX_OBJECTS;
  if(!crowded&&small.area>=N*.004)break;
  let best=-1,cost=Infinity;
  list.forEach((o,j)=>{
   if(j===k)return;
   const growth=size(join(small,o))-size(o);
   if(growth<cost){cost=growth;best=j}
  });
  if(!crowded&&cost>N*.03){k++;continue}
  const merged=join(small,list[best]);
  list.splice(Math.max(k,best),1);list.splice(Math.min(k,best),1);
  list.push(merged);list.sort((a,b)=>a.area-b.area);k=0;
 }
 // Largest first. What stands in front is still there, and is then removed
 // over an already empty background instead of over invented furniture.
 list.sort((a,b)=>b.area-a.area);
 const owner=new Uint16Array(next);
 list.forEach((o,i)=>o.ids.forEach(id=>owner[id]=i+1));
 const objects=list.map(o=>({
  x0:Math.floor(o.x0*W/gw),y0:Math.floor(o.y0*H/gh),
  x1:Math.min(W,Math.ceil(o.x1*W/gw)),y1:Math.min(H,Math.ceil(o.y1*H/gh))
 }));
 return {objects,at:(x,y)=>owner[ids[row[y]*gw+column[x]]]};
}

// Crop with context. At a photo border the missing context is taken from the
// other side, never invented outside the picture.
function cropAround(box,W,H){
 const bw=box.x1-box.x0,bh=box.y1-box.y0;
 const margin=Math.max(.3*Math.max(bw,bh),.08*Math.max(W,H),48);
 let w=Math.max(bw+2*margin,256),h=Math.max(bh+2*margin,256);
 w=Math.round(Math.min(W,Math.max(w,h/2)));
 h=Math.round(Math.min(H,Math.max(h,w/2)));
 const place=(a,b,size,limit)=>Math.max(0,Math.min(limit-size,Math.round((a+b-size)/2)));
 const x=place(box.x0,box.x1,w,W),y=place(box.y0,box.y1,h,H);
 // Output up to 1024 px in multiples of 32, input under 512 px.
 const scale=1024/Math.max(w,h);
 const fit=v=>Math.max(256,Math.min(1024,Math.round(v*scale/32)*32));
 const width=fit(w),height=fit(h);
 return {x,y,w,h,width,height,...modelInput(width,height)};
}
function modelInput(width,height){
 return {inputWidth:Math.round(width*31/64),inputHeight:Math.round(height*31/64)};
}

// Distance in pixels from each pixel to the mask. The crop border is not a
// mask edge, so furniture touching the photo border keeps full opacity there.
function maskDistance(mask,w,h){
 const d=new Float32Array(w*h),diagonal=Math.SQRT2;
 for(let i=0;i<d.length;i++)d[i]=mask[i]?0:1e6;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x;let v=d[i];
  if(!v)continue;
  if(x)v=Math.min(v,d[i-1]+1);
  if(y){v=Math.min(v,d[i-w]+1);if(x)v=Math.min(v,d[i-w-1]+diagonal);if(x+1<w)v=Math.min(v,d[i-w+1]+diagonal)}
  d[i]=v;
 }
 for(let y=h-1;y>=0;y--)for(let x=w-1;x>=0;x--){
  const i=y*w+x;let v=d[i];
  if(!v)continue;
  if(x+1<w)v=Math.min(v,d[i+1]+1);
  if(y+1<h){v=Math.min(v,d[i+w]+1);if(x)v=Math.min(v,d[i+w-1]+diagonal);if(x+1<w)v=Math.min(v,d[i+w+1]+diagonal)}
  d[i]=v;
 }
 return d;
}
// 1 on the mask and its margin, smooth fall to exactly 0 at grow+feather.
function blendAlpha(distance,grow,feather){
 return distance.map(d=>{
  if(d<=grow)return 1;
  const t=1-(d-grow)/Math.max(feather,1e-6);
  return t<=0?0:t*t*(3-2*t);
 });
}

// Compare original and generated pixels around the mask and spread the
// difference smoothly inside it. `skip` marks pixels that are no reference,
// such as furniture still waiting for removal.
function colorField(source,generated,distance,w,h,from,to,skip){
 const median=v=>v.sort((a,b)=>a-b)[v.length>>1];
 const cell=Math.max(6,Math.round(Math.max(w,h)/24)),cols=Math.ceil(w/cell);
 const buckets=new Map(),step=Math.max(1,Math.floor(cell/12));
 for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step){
  const i=y*w+x;
  if(distance[i]<=from||distance[i]>to||skip?.[i])continue;
  const key=Math.floor(y/cell)*cols+Math.floor(x/cell);
  let b=buckets.get(key);
  if(!b)buckets.set(key,b={x:0,y:0,n:0,d:[[],[],[]]});
  b.x+=x;b.y+=y;b.n++;
  for(let c=0;c<3;c++)b.d[c].push(source[4*i+c]-generated[4*i+c]);
 }
 let samples=[...buckets.values()].filter(b=>b.n>=6).map(b=>({x:b.x/b.n,y:b.y/b.n,d:b.d.map(median)}));
 if(!samples.length)return {offset:()=>0,mismatch:0};
 const middle=[0,1,2].map(c=>median(samples.map(s=>s.d[c])));
 const gap=s=>Math.max(...s.d.map((v,c)=>Math.abs(v-middle[c])));
 // Ignore places where the model changed the content, not the color.
 const mismatch=samples.filter(s=>gap(s)>36).length/samples.length;
 samples=samples.filter(s=>gap(s)<=36);
 if(!samples.length)samples=[{x:w/2,y:h/2,d:middle}];
 const gx=Math.ceil(w/cell)+1,gy=Math.ceil(h/cell)+1,field=new Float32Array(3*gx*gy);
 for(let j=0;j<gy;j++)for(let i=0;i<gx;i++){
  let total=0;const sum=[0,0,0];
  for(const s of samples){
   const k=1/((s.x-i*cell)**2+(s.y-j*cell)**2+cell*cell*.25);
   total+=k;for(let c=0;c<3;c++)sum[c]+=k*s.d[c];
  }
  for(let c=0;c<3;c++)field[3*(j*gx+i)+c]=Math.max(-70,Math.min(70,sum[c]/total));
 }
 return {mismatch,offset(x,y,c){
  const u=x/cell,v=y/cell,i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j,k=3*(j*gx+i)+c;
  return (1-b)*((1-a)*field[k]+a*field[k+3])+b*((1-a)*field[k+3*gx]+a*field[k+3*gx+3]);
 }};
}

// Write the corrected patch into `target` (RGBA crop of the working photo).
// Pixels with a zero alpha are never written.
function blendPatch(target,generated,alpha,field,w,h){
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x,a=alpha[i];
  if(!a)continue;
  for(let c=0;c<3;c++){
   const k=4*i+c,value=Math.max(0,Math.min(255,generated[k]+field.offset(x,y,c)));
   target[k]=Math.round(target[k]+a*(value-target[k]));
  }
 }
}

// True when the generated patch still shows the structure of the original
// object, even slightly shifted. Compares block averages, not single pixels.
function stillThere(source,generated,mask,w,h){
 const size=Math.max(4,Math.round(Math.max(w,h)/40)),pairs=[];
 for(let y=0;y+size<=h;y+=size)for(let x=0;x+size<=w;x+=size){
  let n=0;const a=[0,0,0],b=[0,0,0];
  for(let j=y;j<y+size;j++)for(let i=x;i<x+size;i++){
   const k=j*w+i;if(!mask[k])continue;
   n++;for(let c=0;c<3;c++){a[c]+=source[4*k+c];b[c]+=generated[4*k+c]}
  }
  if(n>size*size*.6)pairs.push([a.map(v=>v/n),b.map(v=>v/n)]);
 }
 if(pairs.length<6)return false;
 let sa=0,sb=0,cross=0,gap=0;
 for(let c=0;c<3;c++){
  const ma=pairs.reduce((v,p)=>v+p[0][c],0)/pairs.length,mb=pairs.reduce((v,p)=>v+p[1][c],0)/pairs.length;
  gap+=Math.abs(ma-mb)/3;
  for(const [a,b] of pairs){sa+=(a[c]-ma)**2;sb+=(b[c]-mb)**2;cross+=(a[c]-ma)*(b[c]-mb)}
 }
 // A plain surface has no structure to compare.
 if(sa/pairs.length/3<60)return false;
 return gap<25&&cross/Math.sqrt(sa*sb+1)>.82;
}

// Smooth interpolation between the nearest visible pixels on four sides.
function fillHole(source,alpha,w,h){
 const out=new Uint8ClampedArray(source),sum=new Float32Array(3*w*h),total=new Float32Array(w*h);
 const sweep=(start,step,length)=>{
  let last=-1,far=0;
  for(let n=0,i=start;n<length;n++,i+=step){
   if(!alpha[i]){last=i;far=0;continue}
   if(last<0)continue;
   const k=1/++far;total[i]+=k;
   for(let c=0;c<3;c++)sum[3*i+c]+=k*source[4*last+c];
  }
 };
 for(let y=0;y<h;y++){sweep(y*w,1,w);sweep(y*w+w-1,-1,w)}
 for(let x=0;x<w;x++){sweep(x,w,h);sweep((h-1)*w+x,-w,h)}
 for(let i=0;i<w*h;i++)if(alpha[i]&&total[i])for(let c=0;c<3;c++)out[4*i+c]=sum[3*i+c]/total[i];
 return out;
}
