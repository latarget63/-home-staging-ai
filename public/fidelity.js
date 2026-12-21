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
 return {pixels:out,anchors:anchors.length,used,delta,samples:samples.length};
}
