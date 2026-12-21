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
