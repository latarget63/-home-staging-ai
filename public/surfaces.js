// Local surface completion for generic living rooms. All measurements are
// derived from the current input. Never learn colours or pixel coordinates.
const surfaces=(()=>{
 const clip=(v,l=0,h=1)=>Math.max(l,Math.min(h,v));
 const median=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)];
 const read=(m,x,y,W,H)=>m&&m.data[(Math.floor(y*m.height/H)*m.width+Math.floor(x*m.width/W))*m.channels]>=128;

 // Estimate the dominant baseboard on each side independently. Restrict
 // each fit to the region supported by a continuous run of visible edges.
 function fit(points,W,H){
  const models=[],tol=Math.max(2,H*.006);
  let rest=points;
  for(let pass=0;pass<2&&rest.length>=10;pass++){
   let best=[];
   const stride=Math.max(1,Math.ceil(rest.length/35));
   for(let i=0;i<rest.length;i+=stride)for(let j=i+stride;j<rest.length;j+=stride){
    const p=rest[i],q=rest[j];
    if(q.x-p.x<W*.055)continue;
    const a=(q.y-p.y)/(q.x-p.x);
    if(Math.abs(a)>.85)continue;
    const inliers=rest.filter(t=>Math.abs(t.y-p.y-a*(t.x-p.x))<=tol);
    if(inliers.length>best.length)best=inliers;
   }
   if(best.length<10)break;
   const lo=best[0].x,hi=best.at(-1).x;
   if(hi-lo<W*.07)break;
   const mean=f=>best.reduce((s,p)=>s+f(p),0)/best.length;
   const x=mean(p=>p.x),y=mean(p=>p.y);
   const slope=mean(p=>(p.x-x)*(p.y-y))/mean(p=>(p.x-x)**2);
   const reach=Math.min(W*.22,(hi-lo)*1.5);
   models.push({lo,hi,reach,points:best,line:u=>y+(u-x)*slope});
   const covered=new Set(best);
   rest=rest.filter(p=>!covered.has(p));
  }
  return models;
 }

 // Complete short holes in rug silhouettes, extend frayed edges, then
 // follow dark contact shadows only if they rejoin brighter visible floor.
 function contours(bits,rug,blocked,rgb,W,H,strength,floor){
  const start=bits.slice(),r=Math.max(1,Math.round(H*(.002+.002*strength)));
  for(let y=Math.floor(H*.4);y<H;y++){
   let prev=-1;
   for(let x=0;x<W;x++){
    const i=y*W+x;
    if(blocked[i]){prev=-1;continue}
    if(!rug[i])continue;
    if(prev>=0&&x-prev<W*.14)bits.fill(255,y*W+prev,i);
    prev=x;
    if(x>0&&x<W-1&&y<H-1&&rug[i-1]&&rug[i+1]&&rug[i-W]&&rug[i+W])continue;
    for(let d=-r;d<=r;d++)for(let u=-r;u<=r;u++){
     const j=i+d*W+u;
     if(x+u<0||x+u>=W||y+d<0||y+d>=H||blocked[j]||u*u+d*d>r*r)continue;
     if(read(floor,x+u,y+d,W,H)||rug[j])bits[j]=255;
    }
   }
  }
  if(!floor)return;
  for(let y=Math.floor(H*.45);y<H-2;y++)for(let x=1;x<W-1;x++){
   const k=y*W+x;
   if(!start[k]||blocked[k])continue;
   for(const step of [1,-1,W]){
    if(start[k+step])continue;
    const max=Math.min(Math.round(H*(.018+strength*.006)),step===1?W-1-x:step===-1?x:H-1-y);
    let n=1;
    for(;n<=max;n++){
     const j=k+n*step;
     if(start[j]||blocked[j]||!read(floor,j%W,Math.floor(j/W),W,H))break;
    }
    if(n<5)continue;
    const bright=rgb[4*(k+(n-1)*step)+1];
    if(bright-rgb[4*(k+step)+1]<15)continue;
    for(let j=1;j<n-1;j++){
     const i=k+j*step;
     if(rgb[4*i+1]>bright-6)break;
     bits[i]=255;
    }
   }
  }
 }

 function rebuild(src,out,mask,W,H,wall,floor,settings,tiles){
  const N=W*H,visible=new Uint8Array(N),points=[];
  const base=Math.max(4,Math.round(H*.018)),step=Math.max(1,Math.round(W/360));
  const channel=(x,y)=>src[(y*W+x)*4+1];
  for(let i=0;i<N;i++){
   if(mask[i*4+3]>8)continue;
   const x=i%W,y=Math.floor(i/W);
   visible[i]=read(floor,x,y,W,H)?2:read(wall,x,y,W,H)?1:0;
  }
  for(let x=0;x<W;x+=step){
   for(let y=Math.floor(.39*H);y<H-base;y++){
    if(visible[y*W+x]!==2||visible[(y+base)*W+x]!==2)continue;
    if(visible[(y-2*base)*W+x]!==1)break;
    let edge=y,peak=5;
    for(let t=y-base;t<y+base;t++){
     if(!visible[(t-2)*W+x]||!visible[(t+2)*W+x])continue;
     const v=Math.abs(channel(x,t+2)-channel(x,t-2))-.6*Math.abs(t-y);
     if(v>peak){edge=t;peak=v}
    }
    if(peak>8)points.push({x,y:edge});
    break;
   }
  }
  const lines=fit(points,W,H);
  for(const l of lines){
   l.profile=[];
   for(let t=-base;t<=2;t++){
    const donors=l.points.filter(p=>visible[(p.y+t)*W+p.x]);
    if(donors.length<6)continue;
    l.profile[t+base]=[0,1,2].map(c=>median(donors.map(p=>src[4*((p.y+t)*W+p.x)+c])));
   }
  }
  const blend=settings.blend;
  let walls=0,boards=0;
  const put=(k,c,value,a)=>{out[4*k+c]+=a*(value-out[4*k+c])};
  for(let x=0;x<W;x++){
   const candidates=lines.filter(l=>x>=l.lo-l.reach&&x<=l.hi+l.reach);
   const model=candidates.sort((a,b)=>b.line(x)-a.line(x))[0];
   const edge=model?Math.round(model.line(x)):H;
   if(!model||edge<H*.39||edge>H-3)continue;
   // Require real wall/floor contacts on both sides of the gap.
   let left=-1,right=W;
   for(const p of model.points){
    if(p.x<=x)left=p.x;
    if(p.x>=x){right=p.x;break}
   }
   if(left<0||right===W||right-left>W*.38)continue;
   const distance=Math.max(model.lo-x,x-model.hi,0);
   const confidence=clip(1-distance/model.reach);
   // Sample only flat wall stretches above a gap. Estimate the vertical
   // illumination gradient from two patches rather than a constant fill.
   let start=-1;
   for(let y=Math.floor(H*.12);y<H;y++){
    const k=y*W+x;
    if(mask[4*k+3]<128){start=-1;continue}
    if(start<0)start=y;
    if(y<edge-base){
     if(y!==start)continue;
     const samples=[[],[]];
     for(let dx=-14;dx<=14;dx+=2)for(let t=3;t<base*3;t+=2){
      if(x+dx<0||x+dx>=W||y<t)continue;
      const j=k-t*W+dx;
      if(visible[j]===1)samples[+(t>base*1.5)].push(j);
     }
     if(samples.some(a=>a.length<9))continue;
     const colors=samples.map(a=>[0,1,2].map(c=>median(a.map(j=>src[4*j+c]))));
     if(samples.some((a,i)=>median(a.map(j=>Math.abs(src[4*j+1]-colors[i][1])))>7))continue;
     for(let t=y;t<edge-base&&mask[4*(t*W+x)+3]>=128;t++){
      const j=t*W+x;
      for(let c=0;c<3;c++){
       const slope=clip((colors[0][c]-colors[1][c])/(base*1.5),-.035,.03);
       const value=colors[0][c]+slope*(t-y);
       put(j,c,value,confidence*blend*clip((t-y)/12)*clip(Math.min(samples[0].length,samples[1].length)/(base*7)));
      }
      walls++;
     }
    }else if(y<=edge+2){
     // Do not draw a floating baseboard over a fragmented object.
     if(right-left>W*.04&&(!mask[4*((edge-base-3)*W+x)+3]||edge+base>=H||!mask[4*((edge+base)*W+x)+3]))continue;
     const profile=model.profile[y-edge+base];
     if(!profile)continue;
     for(let c=0;c<3;c++)put(k,c,profile[c],confidence*.97);
     boards++;
    }
   }
  }
  const ground=tiles?0:repeat(src,out,mask,W,H,floor,settings.texture);
  return {walls,boards,ground};
 }
 function blurScore(out,mask,W,H){
  let checked=0,flat=0;
  const radius=Math.max(10,Math.round(W*.025));
  for(let y=Math.floor(H*.65);y+radius<H;y+=radius){
   for(let x=0;x+radius<W;x+=radius){
    let n=0,detail=0;
    for(let v=y+1;v<y+radius;v++)for(let u=x+1;u<x+radius;u++){
     const i=4*(v*W+u);
     if(mask[i+3]<128)continue;
     n++;detail+=Math.abs(4*out[i+1]-out[i-3]-out[i+5]-out[i+1-W*4]-out[i+1+W*4]);
    }
    if(n<radius*radius*.7)continue;
    checked++;if(detail/n<2.1)flat++;
   }
  }
  return checked>=5&&flat>checked*.28;
 }
 // Estimate a horizontal translation of the actual 2D motif. Diagonal
 // boards and paired chevrons retain their slopes by copying whole bands.
 // Keep illumination from the prediction, transfer only local detail.
 function repeat(src,out,mask,W,H,floor,amount){
  if(!floor)return 0;
  const N=W*H,detail=new Float32Array(N),valid=new Uint8Array(W*H);
  const from=Math.floor(.42*H),r=Math.max(3,Math.round(W/150));
  const top=new Int32Array(W).fill(H);
  for(let y=from;y<H;y++){
   let run=0,sum=0;
   for(let x=0;x<W;x++){
    const i=y*W+x,v=src[4*i+1];
    if(mask[4*i+3]>8||!read(floor,x,y,W,H)||v<24||v>250){run=sum=0;continue}
    run++;sum+=v;
    if(run>2*r+1)sum-=src[4*(i-2*r-1)+1];
    if(run<2*r+1)continue;
    const j=i-r;
    detail[j]=clip(src[4*j+1]-sum/(2*r+1),-20,20);
    valid[j]=1;
    top[x-r]=Math.min(top[x-r],y);
   }
  }
  const ridge=detail.slice(),traced=new Uint8Array(N);
  for(let i=from*W;i<N;i++)if(valid[i]&&valid[i-r*W]&&valid[i+r*W]){
   const vertical=src[4*i+1]-(src[4*(i-r*W)+1]+src[4*(i+r*W)+1])/2;
   if(Math.abs(vertical)>Math.abs(detail[i]))ridge[i]=clip(vertical,-20,20);
  }
  const safe=top.slice();
  for(let x=0;x<W;x++)for(let d=1;d<W*.29;d++)
   safe[x]=Math.min(safe[x],Math.min(top[x-d]??H,top[x+d]??H)+d*.5);
  const band=Math.max(12,Math.round(H/23)),min=Math.max(6,Math.round(W*.012));
  let changed=0;
  for(let y0=from;y0<H;y0+=band){
   const end=Math.min(H,y0+band),samples=[];
   for(let y=y0;y<end;y+=3)for(let x=0;x<W-min;x+=2){
    const j=y*W+x;
    if(valid[j]&&Math.abs(detail[j])>.7)samples.push(j);
   }
   if(samples.length<36)continue;
   let best=0,period=0;
   const scores=[];
   for(let d=min-2;d<=W*.26;d++){
    let a=0,b=0,c=0,n=0,first=H,last=0;
    for(const j of samples){
     if(j%W+d>=W||!valid[j+d])continue;
     const u=detail[j],v=detail[j+d];
     a+=u*u;b+=v*v;c+=u*v;n++;
     const y=Math.floor(j/W);first=Math.min(first,y);last=Math.max(last,y);
    }
    const score=n>=Math.max(32,samples.length*.22)&&last-first>=band*.45&&b>n*1.6?c/Math.sqrt(a*b):0;
    scores[d]=score;
    if(d>=min+1&&scores[d-1]>.62&&scores[d-1]>best+.035&&scores[d-1]>score&&scores[d-1]>=scores[d-2]){
     period=d-1;best=scores[period];
    }
   }
   if(!period){
    // Trace short oblique joints from each exposed edge. Allow local
    // direction changes between rows. Fade before crossing a new board.
    const span=Math.max(12,Math.round(W*.022));
    for(let y=y0;y<end;y++)for(let x=1;x<W-1;x++){
     const j=y*W+x;
     if(mask[j*4+3]<180||y<safe[x]+5)continue;
     const dir=mask[(j-1)*4+3]<16?1:mask[(j+1)*4+3]<16?-1:0;
     if(!dir)continue;
     const fromX=x-dir*(r+1);
     if(fromX<0||fromX>=W||!valid[y*W+fromX]||Math.abs(ridge[y*W+fromX])<2)continue;
     let peak=.76,slope=null;
     const sign=Math.sign(ridge[y*W+fromX]);
     for(let k=-12;k<=12;k++){
      let total=0,support=0,energy=0;
      for(let d=0;d<span;d++){
       const u=fromX-dir*d,v=y-Math.round(dir*d*k/12);
       if(u<0||u>=W||!valid[v*W+u])break;
       const h=sign*ridge[v*W+u];
       total+=h;energy+=h*h;
       if(h>1)support++;
      }
      const score=support/span;
      if(total>span*2&&energy<span*165&&score>peak){peak=score;slope=k/12}
     }
     if(slope===null)continue;
     for(let d=0;d<span;d++){
      const u=x+dir*d,v=y+Math.round(dir*(d+r+1)*slope),p=v*W+u;
      if(u<0||u>=W||v>=end||v<y0||v<safe[u]+5||mask[4*p+3]<180)break;
      const gx=fromX-dir*d,gy=y-Math.round(dir*d*slope);
      if(gx<0||gx>=W||!valid[gy*W+gx])break;
      if(traced[p])continue;
      traced[p]=1;
      const delta=clip(ridge[gy*W+gx],-10,10)*peak*(1-d/span)*amount;
      for(let c=0;c<3;c++)out[4*p+c]+=delta;
      changed++;
     }
    }
    continue;
   }
   for(let y=y0;y<end;y++)for(let x=0;x<W;x++){
    const j=y*W+x;
    if(mask[j*4+3]<180||y<safe[x]+5)continue;
    let q=-1;
    for(let d=period;d<=Math.min(W*.38,period*6);d+=period){
     if(x>=d&&valid[j-d]){q=j-d;break}
     if(x+d<W&&valid[j+d]){q=j+d;break}
    }
    if(q<0)continue;
    // Horizontal grout has no horizontal contrast. Measure it vertically
    // only where the complete cross-section belongs to visible flooring.
    let grain=detail[q],sum=0,n=0;
    for(let k=-r;k<=r;k++)if(valid[q+k*W]){sum+=src[4*(q+k*W)+1];n++}
    if(n===2*r+1){
     const vertical=clip(src[4*q+1]-sum/n,-20,20);
     if(Math.abs(vertical)>Math.abs(grain))grain=vertical;
    }
    if(traced[j])continue;
    traced[j]=1;
    const delta=grain*Math.min(1,amount*best)*clip(Math.min(y-y0+1,end-y)/3);
    for(let c=0;c<3;c++)out[4*j+c]+=delta;
    changed++;
   }
  }
  return changed;
 }
 // Flag long, newly introduced dark strips in a reconstructed surface.
 function stripe(rgb,mask,W,H){
  const reach=Math.max(6,Math.round(H*.018)),step=Math.max(1,Math.round(W/480));
  const points=[];
  for(let x=0;x<W;x+=step)for(let y=Math.floor(H*.46);y<H-reach;y+=2){
   const i=(y*W+x)*4;
   if(mask[i+3]<160)continue;
   const v=rgb[i+1];
   if(Math.min(rgb[i+1-reach*W*4],rgb[i+1+reach*W*4])-v>28)points.push([x,y]);
  }
  if(points.length<W*.23/step)return false;
  const bins=new Int32Array(H+W+10),last=bins.slice(),start=bins.slice();
  for(let k=-15;k<=15;k++){
   bins.fill(0);last.fill(-1);
   const slope=k*.025;
   for(const [x,y] of points){
    const b=Math.round((y-slope*x+W*.4)/4);
    if(last[b]===x)continue;
    if(last[b]===-1||x-last[b]>step*4){start[b]=x;bins[b]=0}
    last[b]=x;bins[b]++;
    if(x-start[b]>W*.32&&bins[b]*step>(x-start[b])*.8)return true;
   }

  }
  return false;
 }
 function finish(layer,source,selection,floor){
  const scale=Math.min(1,1200/Math.max(source.width,source.height));
  const canvas=document.createElement("canvas"),g=canvas.getContext("2d",{willReadFrequently:true});
  const W=canvas.width=Math.round(source.width*scale),H=canvas.height=Math.round(source.height*scale);
  if(W<160||H<140)return;
  const frame=image=>{g.clearRect(0,0,W,H);g.drawImage(image,0,0,W,H);return g.getImageData(0,0,W,H)};
  const src=frame(source).data,mask=frame(selection).data,result=frame(layer.canvas);
  const raw=result.data.slice();
  const stats=rebuild(src,result.data,mask,W,H,selection.wall,floor,selection.learning,false);
  if(stripe(result.data,mask,W,H)){
   if(!stripe(raw,mask,W,H)){
    result.data.set(raw);
    stats.walls=stats.boards=stats.ground=0;
   }else selection.review=(selection.review||"")+" Vérifiez la ligne entre le mur et le sol.";
  }
  stats.pattern=stats.ground;
  selection.surfaces=stats;
  if(blurScore(result.data,mask,W,H)){
   selection.review=(selection.review||"")+" Vérifiez la netteté du sol.";
   selection.blur=true;
  }
  if(stats.walls+stats.boards+stats.ground){
   g.putImageData(result,0,0);
   layer.drawImage(canvas,0,0,source.width,source.height);
  }
 }
 // Resolve uncertain pixels by their cheapest path to the interior or
 // exterior of the object. High contrast edges are expensive to cross.
 function outline(rgb,alpha,W,H,radius){
  const N=W*H,fg=new Uint8Array(N),dist=new Uint16Array(N),q=new Int32Array(N);
  for(let i=0;i<N;i++)fg[i]=alpha[4*i+3]>=128?1:0;
  // Repair enclosed gaps only. Reapply the fixture exclusion after this step.
  for(let i=0;i<N;i++){
   if(fg[i]||dist[i])continue;
   let head=0,end=1,touches=false;
   q[0]=i;dist[i]=1;
   while(head<end){
    const j=q[head++],x=j%W;
    if(!x||x===W-1||j<W||j>=N-W)touches=true;
    for(const k of [x?j-1:-1,x<W-1?j+1:-1,j-W,j+W]){
     if(k<0||k>=N||dist[k]||fg[k])continue;
     dist[k]=1;q[end++]=k;
    }
   }
   if(!touches&&end<N*.0025)for(let k=0;k<end;k++)fg[q[k]]=1;
  }
  dist.fill(65535);
  for(let i=0;i<N;i++){
   if(i%W&&fg[i]!==fg[i-1])dist[i]=dist[i-1]=0;
   if(i>=W&&fg[i]!==fg[i-W])dist[i]=dist[i-W]=0;
  }
  for(let i=0;i<N;i++){
   if(i%W)dist[i]=Math.min(dist[i],dist[i-1]+1);
   if(i>=W)dist[i]=Math.min(dist[i],dist[i-W]+1);
  }
  const inside=new Float32Array(N),outside=new Float32Array(N);
  let n=0;
  for(let i=N-1;i>=0;i--){
   if(i%W<W-1)dist[i]=Math.min(dist[i],dist[i+1]+1);
   if(i+W<N)dist[i]=Math.min(dist[i],dist[i+W]+1);
   if(dist[i]<radius-1)q[n++]=i;
   inside[i]=fg[i]?0:1e6;outside[i]=fg[i]?1e6:0;
   // Soft seeds keep narrow legs and leaves that lack a solid core.
   if(dist[i]<radius-1)(fg[i]?inside:outside)[i]=radius*3-dist[i]*1.8;
  }
  function visit(i,j){
   const a=4*i,b=4*j;
   const diff=Math.max(Math.abs(rgb[a]-rgb[b]),Math.abs(rgb[a+1]-rgb[b+1]),Math.abs(rgb[a+2]-rgb[b+2]));
   const cost=1+Math.min(radius*3,Math.max(0,diff-5)*.58);
   inside[i]=Math.min(inside[i],inside[j]+cost);
   outside[i]=Math.min(outside[i],outside[j]+cost);
  }
  for(let pass=0;pass<2;pass++){
   for(let p=0;p<n;p++){
    const i=q[p];
    if(i%W<W-1)visit(i,i+1);
    if(i+W<N)visit(i,i+W);
   }
   for(let p=n-1;p>=0;p--){
    const i=q[p];
    if(i%W)visit(i,i-1);
    if(i>=W)visit(i,i-W);
   }
  }
  for(let p=0;p<n;p++){
   const i=q[p],bias=dist[i]*.65;
   // No hard seed on the same side typically means a fine structure.
   // Preserve it rather than eroding it into a low-contrast background.
   if(fg[i]&&inside[i]>=radius*3-dist[i]*1.8-.001){
    const x=i%W;
    const core=j=>fg[j]&&dist[j]>=radius-1;
    if(!(x>=radius&&core(i-radius)||x+radius<W&&core(i+radius)||core(i-radius*W)||core(i+radius*W)))continue;
   }
   if(inside[i]+bias<outside[i])fg[i]=1;
   if(outside[i]+bias<inside[i])fg[i]=0;
  }
  for(let i=0;i<N;i++){
   const a=i*4;
   alpha[a]=239;alpha[a+1]=66;alpha[a+2]=58;alpha[a+3]=fg[i]*255;
  }
 }
 // Work on category-specific evidence, never the bounding box of the
 // whole selection. Fixture masks are subtracted again after this pass.
 function details(rgb,a,W,H,parts,floor){
  const N=W*H,kind=new Uint8Array(N);
  const hit=i=>a[4*i+3]>=128;
  const add=i=>{a[4*i]=239;a[4*i+1]=66;a[4*i+2]=58;a[4*i+3]=255};
  const green=i=>rgb[4*i+1];
  for(const item of parts){
   const label=item.label.split(",")[0].trim().toLowerCase();
   const bit=/^(television|tv|monitor|screen|tv-merged|crt screen|television receiver)$/.test(label)?1:
    /^(plant|flower|potted plant)$/.test(label)?2:
    /^(sofa|couch|armchair|bed|bench)$/.test(label)?4:
    /^(pot|flowerpot)$/.test(label)?8:0;
   if(!bit)continue;
   for(let i=0;i<N;i++)if(read(item.mask,i%W,Math.floor(i/W),W,H))kind[i]|=bit;
  }
  // Fill narrow interruptions in a screen only when bounded on both
  // axes by the same class. Reflections can otherwise look like a window.
  const horizontal=new Uint8Array(N);
  for(let y=0;y<H;y++){
   let prev=-1;
   for(let x=0;x<W;x++){
    const i=y*W+x;
    if(!(kind[i]&1)||!hit(i))continue;
    if(prev>=0&&x-prev<W*.055)horizontal.fill(1,y*W+prev+1,i);
    prev=x;
   }
  }
  for(let x=0;x<W;x++){
   let prev=-1;
   for(let y=0;y<H;y++){
    const i=y*W+x;
    if(!(kind[i]&1)||!hit(i))continue;
    if(prev>=0&&y-prev<H*.20)for(let t=prev+1;t<y;t++)if(horizontal[t*W+x])add(t*W+x);
    prev=y;
   }
  }
  // Grow connected green foliage only near classified leaves.
  const queue=new Int32Array(N);
  let head=0,end=0;
  for(let i=0;i<N;i++)if(kind[i]&2&&hit(i))queue[end++]=i;
  for(let d=0;d<Math.round(Math.min(W,H)*.036)&&head<end;d++){
   const stop=end;
   while(head<stop){
    const i=queue[head++],x=i%W;
    for(const j of [x?i-1:-1,x<W-1?i+1:-1,i-W,i+W]){
     if(j<0||j>=N||kind[j]&2)continue;
     const g=green(j);
     if(g<24||g<rgb[4*j]+2||g<rgb[4*j+2]+9||Math.abs(g-green(i))>68)continue;
     kind[j]|=2;add(j);queue[end++]=j;
    }
   }
  }
  const span=Math.max(3,Math.round(W*.009));
  for(let x=span;x<W-span;x++){
   let leaf=-1,seat=-1;
   for(let y=0;y<H;y++){
    const i=y*W+x;
    if(kind[i]&2)leaf=y;
    if(kind[i]&4)seat=y;
    if(kind[i]&8&&leaf>=0&&y-leaf<H*.14){
     // A thin dark stem should continue from foliage to a detected pot.
     let count=0;
     const stem=j=>green(j)+12<Math.min(green(j-span),green(j+span));
     for(let t=leaf+1;t<y;t++)if(stem(t*W+x))count++;
     if(count>(y-leaf)*.62)for(let t=leaf+1;t<y;t++)if(stem(t*W+x))add(t*W+x);
     leaf=-1;
    }
   }
   if(!floor||seat<H*.48||seat>=H-6)continue;
   let y=seat+1;
   while(y<H&&hit(y*W+x)&&y-seat<H*.05)y++;
   if(y>=H||!read(floor,x,y,W,H))continue;
   const dark=green(y*W+x);
   let t=y;
   while(t<H&&t-y<H*.085&&!hit(t*W+x)&&read(floor,x,t,W,H)){
    if(green(t*W+x)>dark+65)break;
    t++;
   }
   if(t>=H||hit(t*W+x)||!read(floor,x,t,W,H)||green(t*W+x)<=dark+65)continue;
   for(let v=y;v<t;v++)add(v*W+x);
  }
 }
 function refineSelection(canvas,source,parts=[],floor=null){
  const scale=Math.min(1,1536/Math.max(canvas.width,canvas.height));
  const c=document.createElement("canvas"),g=c.getContext("2d",{willReadFrequently:true});
  const W=c.width=Math.max(1,Math.round(canvas.width*scale)),H=c.height=Math.max(1,Math.round(canvas.height*scale));
  g.drawImage(canvas,0,0,W,H);
  const a=g.getImageData(0,0,W,H);
  g.drawImage(source,0,0,W,H);
  const rgb=g.getImageData(0,0,W,H).data;
  outline(rgb,a.data,W,H,Math.max(3,Math.round(Math.max(W,H)*.009)));
  details(rgb,a.data,W,H,parts,floor);
  g.putImageData(a,0,0);
  const target=canvas.getContext("2d");
  target.clearRect(0,0,canvas.width,canvas.height);
  target.drawImage(c,0,0,canvas.width,canvas.height);
 }
 // Compare flat surface samples on opposite sides of a masked span.
 // Never interpolate between wall and floor. Leave patterned walls to LaMa.
 function planes(src,out,mask,S,X,Y,W,H,wall,floor){
  const at=(x,y)=>(Y+y)*S+X+x;
  const labels=new Uint8Array(S*S),support=new Uint8Array(S*S);
  const guesses=new Float32Array(S*S*3);
  const margin=Math.max(3,Math.round(Math.min(W,H)*.012));
  let repaired=0;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
   const j=at(x,y);
   if(mask[j*4+3]>16)continue;
   if(y>=H*.42&&read(floor,x,y,W,H))labels[j]=2;
   else if(read(wall,x,y,W,H))labels[j]=1;
  }
  function sample(j,d){
   const type=labels[j],mean=[0,0,0];
   if(!type)return;
   let low=255,high=0;
   for(let p=0;p<margin;p++){
    const k=j+p*d;
    if(labels[k]!==type)return;
    const g=src[4*k+1];
    low=Math.min(low,g);high=Math.max(high,g);
    for(let c=0;c<3;c++)mean[c]+=src[4*k+c]/margin;
   }
   if(high-low>(type===1?12:23))return;
   return mean;
  }
  for(const [base,count,len,step,stride] of [[at(0,0),H,W,1,S],[at(0,0),W,H,S,1]]){
   for(let v=0;v<count;v++){
    const first=base+v*stride;
    for(let u=0;u<len;){
     if(mask[(first+u*step)*4+3]<128){u++;continue}
     const start=u;
     while(u<len&&mask[(first+u*step)*4+3]>=128)u++;
     const length=u-start;
     if(start<margin+2||u+margin+2>len||length<5||length>len*.56)continue;
     const l=first+(start-3)*step,r=first+(u+2)*step,type=labels[l];
     if(!type||labels[r]!==type)continue;
     const a=sample(l,-step),b=sample(r,step);
     if(!a||!b||a.some((val,c)=>Math.abs(val-b[c])>(type===1?32:52)))continue;
     for(let t=0;t<length;t++){
      const i=first+(start+t)*step;
      if(support[i]&&labels[i]!==type){labels[i]=0;continue}
      labels[i]=type;support[i]++;
      for(let c=0;c<3;c++)guesses[i*3+c]+=a[c]+(b[c]-a[c])*(t+1)/(length+1);
     }
    }
   }
  }
  for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){
   const i=at(x,y),type=labels[i];
   if(!support[i]||!type)continue;
   let n=0;const shade=[0,0,0];
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
    const j=i+dy*S+dx;
    if(!support[j]||labels[j]!==type)continue;
    n++;
    for(let c=0;c<3;c++)shade[c]+=guesses[3*j+c]/support[j];
   }
   if(n<5)continue;
   const weight=(n/9)*(type===1?.92:.64)*(support[i]===2?1:.8);
   for(let c=0;c<3;c++)out[4*i+c]+=weight*(shade[c]/n-out[4*i+c]);
   repaired++;
  }
  return repaired;
 }
 return {planes,details,outline,refineSelection,stripe,repeat,fit,rebuild,contours,finish,blurScore};
})();
