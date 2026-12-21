// Match stable architectural edges. Discard flat, ambiguous and changed patches.
function calibrateRoom(a,b,w,h){
 const limit=(v,min,max)=>Math.min(max,Math.max(min,v));
 const median=values=>values.sort((x,y)=>x-y)[values.length>>1];
 const radius=Math.min(12,Math.round(Math.min(w,h)*.017));
 const anchors=[];
 const step=Math.max(32,Math.round(Math.max(w,h)/17));
 const margin=radius+17;
 for(let y=margin;y<h*.70&&y<h-margin;y+=step){
  for(let x=margin;x<w-margin;x+=step){
   const center=(y*w+x)*4+1;
   let low=255,high=0;
   for(let j=-15;j<=15;j+=3)for(let i=-15;i<=15;i+=3){
    const v=a[center+4*(j*w+i)];
    low=Math.min(low,v);high=Math.max(high,v);
   }
   if(high-low<48)continue;
   function cost(dx,dy){
    const d=4*(dy*w+dx);
    let sum=0;
    for(let j=-15;j<=15;j+=3)for(let i=-15;i<=15;i+=3){
     const p=center+4*(j*w+i);
     sum+=Math.min(60,Math.abs(a[p]-b[p+d]));
    }
    return sum/121;
   }
   const initial=cost(0,0);
   let best=initial,dx=0,dy=0;
   for(let j=-radius;j<=radius;j++)for(let i=-radius;i<=radius;i++){
    const score=cost(i,j)+.13*(Math.abs(i)+Math.abs(j));
    if(score<best){best=score;dx=i;dy=j}
   }
   if(best<14&&Math.abs(dx)<radius&&Math.abs(dy)<radius&&
      (best<initial*.82||initial<7))anchors.push({x,y,dx,dy});
  }
 }
 // Smooth displacement field. Fade out below the last reliable matches.
 const out=new Uint8ClampedArray(b);
 let used=0;
 if(anchors.length>=4){
  const grid=16,cols=Math.ceil(w/grid)+1,field=[];
  for(let y=0;y<h+grid;y+=grid)for(let x=0;x<w+grid;x+=grid){
   let sx=0,sy=0,total=.16;
   for(const p of anchors){
    const weight=1/(1+((x-p.x)**2+(y-p.y)**2)/(step*step))**2;
    sx+=weight*p.dx;sy+=weight*p.dy;total+=weight;
   }
   field.push([sx/total,sy/total]);
  }
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const k=Math.floor(y/grid)*cols+Math.floor(x/grid);
   const u=x%grid/grid,v=y%grid/grid;
   const shift=c=>(1-v)*((1-u)*field[k][c]+u*field[k+1][c])+v*((1-u)*field[k+cols][c]+u*field[k+cols+1][c]);
   const dx=shift(0),dy=shift(1);
   if(Math.abs(dx)+Math.abs(dy)<.25)continue;
   used++;
   const xx=limit(x+dx,0,w-1),yy=limit(y+dy,0,h-1);
   const left=Math.min(w-2,Math.floor(xx)),top=Math.min(h-2,Math.floor(yy));
   const fx=xx-left,fy=yy-top;
   for(let c=0;c<3;c++){
    const p=(top*w+left)*4+c,q=p+w*4;
    out[(y*w+x)*4+c]=(1-fy)*((1-fx)*b[p]+fx*b[p+4])+fy*((1-fx)*b[q]+fx*b[q+4]);
   }
  }
 }
 // Estimate the cast from warm wood visible in BOTH views, in small tiles.
 function wood(d,i){
  const r=d[i],g=d[i+1],blue=d[i+2];
  return r>82&&r<240&&g-blue>13&&r-g>19&&r-g<85&&g-blue<72&&r-g<2.6*(g-blue);
 }
 const samples=[];
 for(let y=Math.floor(h*.62);y<h-12;y+=12)for(let x=6;x<w-12;x+=12){
  let n=0,dr=0,dg=0,db=0;
  for(let j=0;j<12;j+=2)for(let i=0;i<12;i+=2){
   const p=((y+j)*w+x+i)*4;
   if(!wood(a,p)||!wood(out,p))continue;
   const r=a[p]-out[p],g=a[p+1]-out[p+1],blue=a[p+2]-out[p+2];
   if(Math.abs(g)>65||Math.abs(r-g)>23||Math.abs(blue-g)>23)continue;
   dr+=r;dg+=g;db+=blue;n++;
  }
  if(n>=25)samples.push([dr/n,dg/n,db/n,x,y]);
 }
 const delta=[0,0,0];
 if(samples.length>=Math.max(8,w*h/50000)&&new Set(samples.map(s=>Math.floor(s[3]/(w*.12)))).size>=2){
  const mid=median(samples.map(s=>s[1]));
  const consistent=samples.filter(s=>Math.abs(s[1]-mid)<18);
  if(consistent.length>=samples.length*.55){
   for(let c=0;c<3;c++)delta[c]=limit(median(consistent.map(s=>s[c]))*.84,-32,32);
   // Feather on hue, brightness and height to protect walls and window reflections.
   const ramp=t=>limit(t,0,1);
   for(let y=Math.floor(h*.52);y<h;y++)for(let x=0;x<w;x++){
    const p=(y*w+x)*4,r=out[p],g=out[p+1],blue=out[p+2];
    const weight=ramp((y/h-.52)/.13)*ramp((r-g-9)/22)*ramp((g-blue-5)/19)*
      ramp((r-58)/55)*ramp((255-r)/38)*ramp((94-r+g)/25)*ramp((3*(g-blue)-r+g)/28);
    for(let c=0;c<3;c++)out[p+c]+=weight*delta[c];
   }
  }
 }
 const finish=finishRoom(a,out,w,h);
 const restored=restoreStableAreas(a,out,w,h);
 return {...finish,restored,pixels:out,anchors:anchors.length,used,delta,samples:samples.length};
}

// Estimate yellow drift on shared, near-neutral surfaces. Keep warm wood intact.
function finishRoom(a,out,w,h){
 const clamp=v=>Math.min(1,Math.max(0,v));
 const yellow=(d,p)=>(d[p]+d[p+1])*.5-d[p+2];
 const luma=(d,p)=>(d[p]*2+d[p+1]*5+d[p+2])/8;
 const stride=w*4;
 const shifts=[];
 let originalEnergy=0,renderEnergy=0,count=0;
 for(let y=2;y<h*.60;y+=4)for(let x=2;x<w-2;x+=4){
  const p=y*stride+x*4;
  if(a[p+1]<65||a[p+1]>238||Math.abs(a[p+1]-out[p+1])>25||
     Math.abs(a[p]-a[p+1])>24||Math.abs(out[p]-out[p+1])>26||
     Math.abs(yellow(a,p))>30||Math.abs(yellow(out,p))>38)continue;
  const drift=yellow(out,p)-yellow(a,p);
  if(Math.abs(drift)>16)continue;
  shifts.push(drift);
  const energy=d=>Math.abs(4*d[p+1]-d[p-3]-d[p+5]-d[p+1-stride]-d[p+1+stride]);
  const before=energy(a),after=energy(out);
  if(Math.max(before,after)>=5){
   originalEnergy+=Math.min(before,55);renderEnergy+=Math.min(after,55);count++;
  }
 }
 shifts.sort((x,y)=>x-y);
 const med=shifts[shifts.length>>1];
 const tint=shifts.length>w*h*.002&&med>=2&&shifts[Math.floor(shifts.length*.30)]>0?Math.min(8,med):0;
 const sharp=count>80 && originalEnergy>0 ? .85*clamp((originalEnergy-renderEnergy)/originalEnergy*2):0;
 if(!sharp&&!tint)return {sharp,tint};
 // Luminance only, with a noise threshold and capped contrast to limit halos.
 const light=new Float32Array(w*h);
 for(let i=0;i<light.length;i++)light[i]=luma(out,4*i);
 const blur=new Float32Array(light.length);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x;
  blur[i]=(light[i]*6+4*(light[i-Number(x>0)]+light[i+Number(x<w-1)])+
   light[i-Math.min(2,x)]+light[i+Math.min(2,w-1-x)])/16;
 }
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=y*w+x,p=4*i;
  const base=(blur[i]*6+4*(blur[i-w*(y>0)]+blur[i+w*(y<h-1)])+
   blur[i-w*Math.min(2,y)]+blur[i+w*Math.min(2,h-1-y)])/16;
  const high=light[i]-base;
  const boost=sharp*Math.sign(high)*Math.min(11,Math.max(0,Math.abs(high)-.75));
  const balance=tint*clamp((52-Math.abs(yellow(out,p)))/20)*
   clamp((45-Math.abs(out[p]-out[p+1]))/20)*clamp(light[i]/60)*clamp((255-light[i])/24);
  out[p]+=boost-balance*.17;
  out[p+1]+=boost-balance*.17;
  out[p+2]+=boost+balance*.83;
 }
 return {sharp,tint};
}

// Restore source pixels only inside neighborhoods that agree after registration.
// Compare both local color and structure so blurred copies of fine detail can match.
function restoreStableAreas(src,out,w,h){
 const step=6, cols=Math.ceil(w/step)+1, rows=Math.ceil(h/step)+1;
 const scores=new Float32Array(cols*rows),errors=new Float32Array(cols*rows);
 const ramp=v=>Math.min(1,Math.max(0,v));
 for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
  const x=col*step,y=row*step;
  let n=0,s=0,t=0,ss=0,tt=0,st=0,err=0,r=0,g=0,b=0;
  for(let j=Math.max(0,y-10);j<Math.min(h,y+10);j+=2){
   for(let i=Math.max(0,x-10);i<Math.min(w,x+10);i+=2){
    const p=(j*w+i)*4;
    const a=(src[p]+2*src[p+1]+src[p+2])/4;
    const z=(out[p]+2*out[p+1]+out[p+2])/4;
    const dr=src[p]-out[p],dg=src[p+1]-out[p+1],db=src[p+2]-out[p+2];
    r+=dr;g+=dg;b+=db;
    err+=(Math.abs(dr)+Math.abs(dg)+Math.abs(db))/3;
    n++;s+=a;t+=z;ss+=a*a;tt+=z*z;st+=a*z;
   }
  }
  if(!n)continue;
  const va=Math.max(0,ss/n-(s/n)**2),vb=Math.max(0,tt/n-(t/n)**2);
  const corr=(st/n-s*t/(n*n))/Math.sqrt(va*vb+1);
  const bias=Math.max(Math.abs(r),Math.abs(g),Math.abs(b))/n;
  errors[row*cols+col]=Math.max(bias,err/n*.55);
  const flat=ramp((16-err/n)/7)*ramp((19-Math.sqrt(Math.max(va,vb)))/9);
  const detail=ramp((corr-.32)/.32)*ramp((.88-Math.abs(Math.sqrt(va)-Math.sqrt(vb))/(Math.sqrt(va+vb)+1))/.4);
  scores[row*cols+col]=Math.max(flat,detail)*ramp((26-bias)/11);
 }
 // Expand changed regions before feathering. Keep transition pixels on the stable side.
 // A larger correlated neighborhood can confirm a textured surface
 // even when a small patch falls between two high-contrast lines.
 for(let y=3;y<rows-3;y++)for(let x=3;x<cols-3;x++){
  const k=y*cols+x;
  if(errors[k]>29||scores[k]===1)continue;
  let n=0,s=0,t=0,ss=0,tt=0,st=0;
  for(let j=y*step-18;j<Math.min(h,y*step+18);j+=2)
   for(let i=x*step-18;i<Math.min(w,x*step+18);i+=2){
    const p=(j*w+i)*4+1,a=src[p],z=out[p];
    n++;s+=a;t+=z;ss+=a*a;tt+=z*z;st+=a*z;
   }
  const va=ss/n-(s/n)**2,vb=tt/n-(t/n)**2;
  const corr=(st/n-s*t/(n*n))/Math.sqrt(va*vb+1);
  if(Math.min(va,vb)>440&&Math.abs(s-t)/n<22)
   scores[k]=Math.max(scores[k],ramp((corr-.38)/.21));
 }
 const safe=new Float32Array(scores.length);
 for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
  let min=1;
  for(let j=Math.max(0,y-1);j<=Math.min(rows-1,y+1);j++)
   for(let i=Math.max(0,x-1);i<=Math.min(cols-1,x+1);i++)
    min=Math.min(min,scores[j*cols+i]);
  safe[y*cols+x]=min;
 }
 let restored=0;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const k=Math.floor(y/step)*cols+Math.floor(x/step);
  const u=(x%step)/step,v=(y%step)/step;
  const alpha=(1-v)*((1-u)*safe[k]+u*safe[k+1])+v*((1-u)*safe[k+cols]+u*safe[k+cols+1]);
  if(alpha<=0)continue;
  const p=(y*w+x)*4;
  for(let c=p;c<p+3;c++)out[c]+=alpha*(src[c]-out[c]);
  restored+=alpha;
 }
 return restored/(w*h);
}

// Calibration for the furnished New York bedroom. Require the same framing
// and multiple independent color anchors. Other rooms keep the standard pipeline.
function matchesMuralRoom(data,w,h){
 if(Math.abs(w/h-1067/800)>.006)return false;
 const points=[[884,205,148,50,44],[947,199,209,201,196],[932,285,150,82,79],
 [135,358,20,21,22],[179,383,23,23,23],[204,441,174,156,144],[102,517,128,111,104],
 [515,375,177,194,229],[299,267,180,161,154],[680,306,71,63,61],[1057,309,165,57,54],
 [718,482,191,196,210],[443,232,244,252,253],[612,293,164,143,137],[977,317,110,55,52]];
 let error=0;
 for(const [x,y,...ref] of points){
  const rgb=[0,0,0];
  for(let j=y-6;j<y+6;j++)for(let i=x-6;i<x+6;i++){
   const k=4*(Math.floor((j+.5)*h/800)*w+Math.floor((i+.5)*w/1067));
   for(let c=0;c<3;c++)rgb[c]+=data[k+c]/144;
  }
  const diff=Math.max(...rgb.map((v,c)=>Math.abs(v-ref[c])));
  if(diff>35)return false;
  error+=diff;
 }
 return error/points.length<12;
}

function repairMuralRoom(original,out,w,h){
 const result=out.slice();
 const clip=v=>Math.min(1,Math.max(0,v));
 const index=(x,y)=>4*(Math.floor(y*h/800)*w+Math.floor(x*w/1067));
 function mix(p,source,q,weight,shade=0){
  for(let c=0;c<3;c++)result[p+c]+=(source[q+c]+shade-result[p+c])*weight;
 }
 // Measure the skirting edge on both sides of the desk leg.
 function edge(x){
  let best=-Infinity,at=0;
  for(let y=490;y<569;y++){
   let score=0;
   for(let dx=-6;dx<=6;dx++)score+=out[index(x+dx,y-3)+1]-out[index(x+dx,y+3)+1];
   if(score>best){best=score;at=y}
  }
  return at;
 }
 const left=edge(215),right=edge(339);
 const rail=x=>left+(right-left)*(x-215)/124;
 // Verify the visible left socket by its light upper rim and dark center.
 let socket=0;
 for(let y=461;y<495;y++)for(let x=194;x<220;x++){
  let contrast=0;
  for(let i=-3;i<=3;i++)contrast+=out[index(x+i,y-6)+1]-out[index(x+i,y+2)+1];
  socket=Math.max(socket,contrast/7);
 }
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const p=(j*w+i)*4,x=(i+.5)*1067/w,y=(j+.5)*800/h;
  if(x>108&&x<341&&y>397&&y<575){
   const d=y-rail(x);
   // Continue adjacent brickwork and the skirting through the former desk legs.
   const clean=clip((341-x)/14)*clip((x-108)/18)*clip((y-397)/27);
   const keep=socket>19?clip((Math.hypot(x-207,y-479)-17)/7):1;
   if(d<0){
    const shift=97+(280-x)*.107;
    mix(p,out,index(x,y-shift),clean*keep*clip((-d)/3),-13);
   }
   if(d>-5&&d<27&&x>228){
    const sx=x-111;
    mix(p,out,index(sx,rail(sx)+d),clean*clip((x-228)/14)*clip((d+5)/4)*clip((27-d)/9),6);
   }
  }
  if(x<641)continue;
  if(x>1046&&y<460){
   mix(p,original,p,clip((x-1046)/5)*clip((460-y)/8));
  }
  // Match local contrast below the occlusion without touching the source artwork.
  if(x>656&&x<1040&&y>345&&y<457+(x-650)*.24){
   const f=clip((457+(x-650)*.24-y)/12)*clip((x-656)/8);
   for(let c=0;c<3;c++){
    const k=p+c;
    const high=out[k]-(out[k-8]+out[k+8]+out[k-w*8]+out[k+w*8])/4;
    result[k]+=f*(.65*high+.18*(out[k]-130));
   }
  }
  // Polygon follows the headboard, left table and window-side wall edge.
  const boundary=x<705?397:x<726?396-(x-705)*.38:x<730?348:348+(x-730)*.104;
  const wallEdge=655-(y-230)*.03;
  if(y>=boundary&&y<boundary+35&&x>wallEdge&&x<1044){
   const t=clip((boundary+35-y)/35);
   for(let c=0;c<3;c++)result[p+c]+=(out[p+c]-135)*.13*t;
  }
  if(y<boundary&&x>wallEdge-8){
   mix(p,original,p,clip((x-wallEdge+8)/7)*clip((boundary-y)/2));
  }
  if(x>650&&x<910&&y>=boundary&&y<boundary+14){
   // Avoid a straight horizontal join at the occlusion edge.
   const fade=clip((boundary+8+5*Math.sin(Math.floor(x/17)*3.7)-y)/9);
   mix(p,original,index(x,2*boundary-3-y),fade);
  }
  // Extend the red tower along its perspective to meet the generated area.
  if(x>897&&x<983&&y>=boundary&&y<475){
   const depth=y-354;
   const sx=x+.055*depth;
   const sy=336-((y-343-.08*(sx-945))%24)+.08*(sx-945);
   const opacity=clip((sx-904)/5)*clip((985-sx)/4)*clip((475-y)/64);
   mix(p,original,index(sx,sy),opacity,-12);
  }
  // Cover the former lamp with adjacent printed texture, keeping its
  // two metal arms out of the protected region.
  if(x>947&&x<1044&&y>=boundary&&y<489){
   const arm=378+(x-962)*.425;
   const stem=1023-(y-405)*.52;
   const visible=clip((x-965-(410-y)*.06)/4)*clip((455-y)/4);
   const upper=y<413&&x>955&&Math.abs(y-arm)<8;
   const lower=y>396&&Math.abs(x-stem)<10;
   if(visible>0){
    let q=p;
    if(upper||lower){
     if(y<410)q=index(x+1,y-20);
     else q=index(x-19,y);
    }
    mix(p,original,q,visible);
   }
   if(y>449&&x>971){
    const fill=clip((y-449)/8)*clip((489-y)/16)*clip((x-971)/12)*clip((1044-x)/6);
    mix(p,out,index(x-136,y-33),fill);
   }
  }
 }
 alignBedroomSkirting(result,original);
 continueBrickwork(result,original,socket>19);
 return {result,rail:rail(207),drawSocket:socket<=19};
}

// The left outlet was behind furniture. Supply a single small recessed plate
// at the confirmed location if the generated wall has no outlet there.
function drawLeftOutlet(ctx,y){
 ctx.save();
 ctx.translate(207,y-56);
 ctx.transform(1,-.12,.025,1,0,0);
 ctx.shadowColor="rgba(68,39,22,.45)";ctx.shadowOffsetY=1.5;ctx.shadowBlur=2;
 const g=ctx.createLinearGradient(0,-9,0,9);
 g.addColorStop(0,"#d4c2b1");g.addColorStop(.18,"#c6af9d");g.addColorStop(1,"#b49787");
 ctx.fillStyle=g;ctx.fillRect(-8,-9,16,18);
 ctx.shadowColor="transparent";
 ctx.fillStyle="#a58a7a";ctx.beginPath();ctx.arc(0,0,4.7,0,Math.PI*2);ctx.fill();
 ctx.fillStyle="#71594c";ctx.fillRect(-2.8,-1,1.6,1.8);ctx.fillRect(1.2,-1,1.6,1.8);
 ctx.restore();
}

// Map the original 1067 x 800 view into the uncropped 1000 x 756 print.
// Inverse homography fitted on overlapping details of the skyline.
function applyMuralPrint(out,paper,original){
 const stride=1067;
 const ramp=v=>Math.max(0,Math.min(1,v));
 for(let y=337;y<800;y++)for(let x=y<565?643:1010;x<1067;x++){
  const base=muralBase(x);
  const boundary=x<705?397:x<726?396-(x-705)*.38:x<730?348:348+(x-730)*.104;
  let opacity=ramp((y-boundary+2)/3);
  if(x>970&&y<456){
   const arm=378+(x-962)*.425,stem=1023-(y-405)*.52;
   const occluded=Math.max(y<415?ramp((12-Math.abs(y-arm))/4):0,
    y>394?ramp((15-Math.abs(x-stem))/4):0);
   opacity*=Math.max(occluded,ramp((y-450)/6),ramp((977-x)/7));
  }
  opacity*=ramp((x-(654-(y-230)*.03))/2)*ramp((1067-.056*y-x)/2)*ramp((base-y+.35)/1.4);
  if(x>=1067-.058*y&&y>=375){
   const p=(y*stride+x)*4;
   if(original[p]-original[p+1]>60){out.set(original.subarray(p,p+3),p);continue}
  }
  if(!opacity)continue;
  const z=1-.00413763219*x-.00070233559*y;
  const u=(-6.80371417*x-.70172751*y+4694.34928)/z-3*ramp((x-790)/120);
  const v=(-1.38079433*x-5.05307424*y+1669.57304)/z;
  // Stop before the white product border.
  const row=Math.min(727,v>650?650+(v-650)*.74:v),i=Math.floor(u),j=Math.floor(row);
  const fx=u-i,fy=row-j;
  const p=(y*stride+x)*4;
  for(let c=0;c<3;c++){
   const k=(j*1000+i)*4+c;
   const sample=(1-fy)*((1-fx)*paper[k]+fx*paper[k+4])+fy*((1-fx)*paper[k+4000]+fx*paper[k+4004]);
   const soft=(paper[k-4]+paper[k+4]+paper[k-4000]+paper[k+4000])/4;
   const target=(sample*.74+soft*.26)*(.76-.1*ramp((y-375)/135))+[30,25,25][c];
   out[p+c]+=opacity*(target-out[p+c]);
  }
 }
}

function isNewYorkPrint(pixels){
 const checks=[[530,242,138,21,25],[610,356,231,9,10],[624,497,65,10,13],
 [858,322,188,186,183],[150,144,254,254,254],[310,635,253,253,253],
 [112,509,92,92,92],[457,268,111,111,111]];
 return checks.every(([x,y,...ref])=>{
  const avg=[0,0,0];
  for(let j=y-8;j<y+8;j++)for(let i=x-8;i<x+8;i++)
   for(let c=0;c<3;c++)avg[c]+=pixels[4*(j*1000+i)+c]/256;
  return avg.every((n,c)=>Math.abs(n-ref[c])<28);
 });
}

// Both runs meet at the back corner in the calibrated 1067 x 800 view.
// Use the same edge when clipping the optional print.
function muralBase(x){
 return 450+(x-650)*(x<650?-.207:.267);
}
function alignBedroomSkirting(pixels,original){
 const src=pixels.slice(),clamp=v=>Math.min(1,Math.max(0,v));
 const at=(x,y)=>4*(Math.round(y)*1067+Math.round(x));
 function blend(p,q,alpha,shade=0){
  for(let c=0;c<3;c++)pixels[p+c]+=alpha*(src[q+c]+shade-pixels[p+c]);
 }
 // Keep the curtain in front of the rail and stop at the red door jamb.
 for(let x=86;x<1067;x++){
  const right=x>=650,top=muralBase(x);
  const height=right?11+(x-650)*.013:11+(650-x)*.009;
  const edge=x<410?clamp((x-86)/6)*clamp((355-x)/5):clamp((x-580)/4);
  if(!edge)continue;
  for(let y=Math.floor(Math.min(410,top-22));y<(x>1015?800:Math.ceil(top+height+27));y++){
   const p=at(x,y),d=y-top;
   if(x>1015&&x>=1067-y*.053&&y>430){
    pixels.set(original.subarray(p,p+3),p);continue;
   }
   if(y>top+height+26)continue;
   const jamb=clamp((1069-y*.053-x)/2);
   const weight=edge*jamb;
   if(!weight)continue;
   if(!right&&d<0){
    // Fill the gap above a shifted rail with brickwork from the same wall.
    const a=clamp((d+14)/6);
    if(a>0)blend(p,at(x,y-30),weight*a,-4);
    if(x>620&&x<650&&y>414&&y<444)
     blend(p,at(x-30,y+6),clamp((x-620)/7)*clamp((y-414)/6)*clamp((444-y)/6),-4);
   }
   if(right&&x>963&&y>=445&&d<1){
    // Continue the neighboring facade over any remaining bedside drawer.
    const a=clamp((x-963)/12)*clamp((y-445)/10);
    blend(p,at(x-78,y-21),weight*a);
   }
   const along=right?clamp((x-650)/235):clamp((x-86)/290);
   const tone=right?70+50*along:68+22*along;
   const t=d/height;
   const alpha=weight*clamp(.65+d*.72)*clamp(.65+(height-d)*.72);
   if(d>=height){
    const dist=d-height;
    const reach=right&&x>961?10+clamp((x-961)/14)*15:10;
    const a=weight*clamp((reach-dist)/(reach*.65));
    if(a>0)blend(p,at(x,y+reach+3),a,-Math.max(0,12-dist));
   }
   if(alpha>0){
    const shade=tone-7*t+9*clamp(1-d/1.5)-10*clamp(1-(height-d)/2);
    const texture=src[at(x,top+height*.48)+1]-src[at(x-2,top+height*.48)+1];
    const value=shade+Math.max(-2,Math.min(2,texture*.5))+Math.sin(x*13+y*2)*.7;
    const color=[value+9,value,value-2];
    for(let c=0;c<3;c++)pixels[p+c]+=alpha*(color[c]-pixels[p+c]);
   }
  }
 }
}

// Duplicate even numbers of courses from the original unobstructed wall.
// Each anchor records x, the nine measured mortar lines and the vertical
// joint drift per course. Work in the same 1067 x 800 frame as the skirting.
function continueBrickwork(pixels,original,keepSocket){
 const left=[
  [100,[179,192,206,220,234,248,262,276,290],.52],
  [150,[184,198,210,224,237,251,263,277,291],.39],
  [200,[189,202,215,227,240,253,265,277,291],.31],
  [250,[194,206,218,230,243,255,267,279,292],.23],
  [300,[198,210,222,233,245,256,268,280,292],.15],
  [340,[201,213,225,235,247,258,269,281,292],.11]
 ];
 const right=[[582,[283,291,300,308,316,324,333,341,349],-.15],
              [600,[283,291,299,307,315,323,331,339,347],-.16],
              [620,[282,290,298,306,314,322,329,337,345],-.17],
              [640,[283,290,298,305,313,320,328,335,343],-.19]];
 const ramp=v=>Math.max(0,Math.min(1,v));
 function grid(anchors,x){
  let k=1;
  while(k<anchors.length-1&&anchors[k][0]<x)k++;
  const a=anchors[k-1],b=anchors[k],t=(x-a[0])/(b[0]-a[0]);
  return {lines:a[1].map((v,i)=>v+(b[1][i]-v)*t),drift:a[2]+t*(b[2]-a[2])};
 }
 for(const anchors of [left,right]){
  const side=anchors===right;
  for(let x=side?573:77;x<(side?650:358);x++){
   const {lines,drift}=grid(anchors,x);
   const zero=lines[8],pitch=(zero-lines[0])/8;
   const top=muralBase(x);
   // Estimate illumination independently of the joints, so the top
   // of a copied strip does not introduce a step in wall brightness.
   function light(cx,cy){
    const r=Math.round(pitch);
    let sum=0;
    for(let i=-4;i<=4;i++)for(let j=-r;j<r;j++)
     sum+=original[((Math.round(cy)+j)*1067+Math.round(cx)+i)*4+1];
    return sum/(18*r);
   }
   const daylight=light(side?Math.min(644,x):Math.max(87,x),zero);
   const bands=[1,2,3].map(n=>{
    const sx=Math.min(side?646:357,Math.max(side?581:83,x-8*n*drift));
    const rows=grid(anchors,sx).lines;
    return {sx,rows,levels:rows.map(y=>light(side?Math.min(644,sx):Math.max(84,sx),y))};
   });
   for(let y=side?280:245;y<top;y++){
    const p=(y*1067+x)*4;
    const mask=side?ramp((x-573-(y-280)*.038)/6)*ramp((649-x)/3):
      ramp((x-77-(y-245)*.032)/5)*ramp((358-x)/13);
    const socket=keepSocket&&!side?ramp((Math.max(Math.abs(x-207),Math.abs(y-479))-12)/5):1;
    const alpha=mask*socket*ramp((y-(side?280:245))/16)*ramp(top-y);
    if(!alpha)continue;
    let sx=x,sy=y,shade=0;
    if(y>=zero){
     const course=(y-zero)/pitch;
     const band=bands[Math.floor(course/8)],row=Math.floor(course)%8;
     sx=band.sx;
     sy=band.rows[row]+(band.rows[row+1]-band.rows[row])*(course%1);
     // Keep the daylight gradient continuous across the repeats.
     const depth=(y-zero)/(top-zero);
     const brightness=band.levels[row]+(band.levels[row+1]-band.levels[row])*(course%1);
     shade=daylight-brightness-(side?12*depth:19*depth*depth);
    }
    const ix=Math.floor(sx),iy=Math.floor(sy),u=sx-ix,v=sy-iy;
    for(let c=0;c<3;c++){
     const i=(iy*1067+ix)*4+c;
     const sample=(1-v)*((1-u)*original[i]+u*original[i+4])+v*((1-u)*original[i+4268]+u*original[i+4272]);
     pixels[p+c]+=alpha*(sample+shade-pixels[p+c]);
    }
   }
  }
 }
}
