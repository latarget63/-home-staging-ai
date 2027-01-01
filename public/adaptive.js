// Device-local LaMa preferences. Never persist photos, masks or source URLs.
const adaptive=(()=>{
 const key="home-staging/lama/53",limit=100;
 const el=id=>document.getElementById(id);
 let persistent=true,state={enabled:true,history:[]},current=null;
 try{
  const saved=JSON.parse(localStorage.getItem(key));
  if(Array.isArray(saved?.history)){
   state.enabled=saved.enabled!==false;
   state.history=saved.history.filter(r=>r&&typeof r.group==="string"&&Array.isArray(r.vector)&&r.vector.length===5&&r.vector.every(Number.isFinite)&&[-1,0,1,2].includes(r.level)).slice(-limit);
  }
 }catch{persistent=false}
 const frames=new Map();
 function summary(){
  el("memoryCount").textContent=state.enabled?
   state.history.length+" essai(s), dont "+state.history.filter(r=>r.rating==="ok").length+" validé(s)."+(persistent?"":" Stockage indisponible, session uniquement."):"Mémoire désactivée.";
 }
 function save(){
  try{localStorage.setItem(key,JSON.stringify(state));persistent=true}catch{persistent=false}
  summary();
 }
 function reset(){frames.clear();current=null;el("learning").hidden=true}
 function init(){
  const toggle=el("remember");
  toggle.checked=state.enabled;
  toggle.onchange=()=>{state.enabled=toggle.checked;current=null;el("learning").hidden=true;save()};
  el("forget").onclick=()=>{
   if(!confirm("Effacer les masques, les réglages et les évaluations LaMa de ce navigateur ?"))return;
   reset();state.history=[];
   if(typeof localMasks!=="undefined"){
    maskEpoch++;clearTimeout(selectionTimer);
    localMasks.clear().then(()=>{el("savedMask").textContent="Masques enregistrés effacés."},()=>{el("savedMask").textContent="Échec de l’effacement des masques."});
   }
   try{localStorage.removeItem(key);save()}catch{el("memoryCount").textContent="Effacement du stockage impossible."}
  };
  for(const button of el("learning").querySelectorAll("[data-rate]")){
   button.onclick=()=>{
    if(!current||!state.enabled)return;
    current.rating=button.dataset.rate;
    save();display();
   };
  }
  summary();
 }
 function display(){
  el("learning").hidden=!current;
  if(!current)return;
  for(const b of el("learning").querySelectorAll("[data-rate]"))b.setAttribute("aria-pressed",b.dataset.rate===current.rating);
  el("feedbackStatus").textContent=({ok:"Réglages validés pour les pièces similaires.",miss:"La prochaine tentative élargira la sélection.",excess:"La prochaine tentative réduira la sélection.",blur:"La prochaine tentative renforcera la texture du sol et limitera les aplats."})[current.rating]||"Votre avis guidera les prochains essais.";
 }
 function profile(selection,kind,segments,coverage){
  const area=re=>Math.min(1,segments.reduce((n,o)=>n+(re.test(o.label.split(",")[0].trim().toLowerCase())?coverage(o)||0:0),0));
  const bed=area(/^(bed|bunk bed|mattress|pillow|blanket|bedspread|headboard)$/);
  const seat=area(/^(sofa|couch|armchair|chair|table|desk)$/);
  const group=kind!=="living"?kind:bed>.015?"bedroom":seat>.025?"lounge":"other";
  const vector=[Math.min(2,selection.width/selection.height)/2,bed+seat,area(/^floor$/),area(/^wall$/),area(/^(rug|carpet|mat)$/)].map(v=>Math.round(v*100)/100);
  applyProfile(selection,group,vector);
 }
 function applyProfile(selection,group,vector){
  const similar=state.enabled?state.history.filter(t=>t.group===group&&vector.reduce((n,v,i)=>n+Math.abs(v-t.vector[i]),0)<.42):[];
  const previous=similar.slice().reverse().find(t=>t.rating);
  let level=previous?.level??0;
  if(previous?.rating==="miss")level=Math.min(2,level+1);
  if(previous?.rating==="excess")level=Math.max(-1,level-1);
  const soft=previous?.rating==="blur"||!!previous?.soft;
  const good=similar.slice().reverse().find(t=>t.rating==="ok"&&t.recipe);
  const recipe=previous?.recipe||good?.recipe||{};
  const matched=similar.slice().reverse().find(t=>t.rating==="ok"&&t.pattern&&t.recipe);
  const bounded=(n,f,min,max)=>Number.isFinite(n)?Math.min(max,Math.max(min,n)):f;
  const texture=bounded(bounded(previous?.rating==="ok"||previous?.rating==="blur"?recipe.texture:matched?.recipe.texture??recipe.texture,1,.65,1.65)+(previous?.rating==="blur" ? .23 : 0),1,.65,1.65);
  const blend=bounded(bounded(recipe.blend,.82,.45,.95)+(previous?.rating==="blur"?-.1:0),.82,.45,.95);
  const fringe=bounded(bounded(recipe.fringe,1,0,3)+(previous?.rating==="miss"?1:previous?.rating==="excess"?-1:0),1,0,3);
  selection.learning={group,vector,level,soft,texture,blend,fringe,reused:!!previous};
 }
 function record(selection,ms){
  current=null;
  if(state.enabled&&selection?.learning){
   const {group,vector,level,soft}=selection.learning;
   const {texture,blend,fringe}=selection.learning;
   current={group,vector,level,soft,pattern:!!selection.surfaces?.pattern,recipe:{texture,blend,fringe},blur:!!selection.blur,ms:Math.round(ms),coverage:selection.coverage,warning:!!selection.review,residuals:selection.residuals||[],views:selection.views||0,passes:selection.twoPass?2:1,at:Date.now(),rating:""};
   state.history.push(current);state.history=state.history.slice(-limit);save();
  }
  display();
 }
 // Cache only compact segmentation maps for the current upload. The caller
 // mutates lamp masks, so each request must receive independent buffers.
 async function analyze(key,run){
  if(!frames.has(key)){
   const list=await run();
   const compact=list.map(o=>{
    const {width,height,channels,data}=o.mask;
    const pixels=new Uint8Array(width*height);
    for(let i=0;i<pixels.length;i++)pixels[i]=data[i*channels];
    return {label:o.label,score:o.score,mask:{width,height,channels:1,data:pixels}};
   });
   if(compact.reduce((sum,o)=>sum+o.mask.data.length,0)>12582912)return list;
   if(frames.size>=6)frames.delete(frames.keys().next().value);
   frames.set(key,compact);
  }
  return frames.get(key).map(o=>({...o,mask:{...o.mask,data:o.mask.data.slice()}}));
 }
 // Close short internal gaps only within one furniture family, never
 // between unrelated objects. Every protected pixel splits the scanline.
 function complete(bits,blocked,W,H,level){
  const span=Math.round(Math.min(W,H)*[.035,.09,.13,.16][level+1]);
  const close=(base,step,n,max)=>{
   let prev=-1;
   for(let p=0;p<n;p++){
    const i=base+p*step;
    if(blocked[i]){bits[i]=0;prev=-1;continue}
    if(!bits[i])continue;
    if(prev>=0&&p-prev<=max)for(let j=prev+1;j<p;j++)bits[base+j*step]=255;
    prev=p;
   }
  };
  for(let y=0;y<H;y++)close(y*W,1,W,span);
  for(let x=0;x<W;x++)close(x,W,H,span*.85);
  // Extend the shadow below long supported bases, not the top edge.
  const snapshot=bits.slice(),depth=Math.round(H*[.005,.019,.03,.04][level+1]);
  for(let y=Math.floor(H*.46);y<H-1;y++)for(let x=2;x<W-2;x++){
   const k=y*W+x;
   if(!snapshot[k]||snapshot[k+W]||!snapshot[k-2]||!snapshot[k+2])continue;
   for(let j=1;j<=depth&&y+j<H&&!blocked[k+j*W];j++)bits[k+j*W]=255;
  }
 }
 // Keep texture, baseboards and plain wall guides in separate channels.
 // Feather endpoints where an extrapolated profile loses support.
 function refinePlanes(guide,src,alpha,S,X,Y,W,H,soft){
  const {paint,weight}=guide,raw=paint.slice(),labels=weight.slice();
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
   const k=(y+Y)*S+x+X,type=labels[k];
   if(!type||!alpha[4*k+3])continue;
   if(type===1){
    // Grain is encoded as an offset from neutral gray.
    for(let i=4*k;i<4*k+3;i++)paint[i]=128+Math.max(-12,Math.min(12,raw[i]-128));
    continue;
   }
   if(type!==205&&type!==245)continue;
   let support=0;
   const tone=[0,0,0];
   for(let dx=-6;dx<=6;dx++){
    const j=k+dx;
    if(x+dx<0||x+dx>=W||labels[j]!==type)continue;
    if(Math.abs(raw[4*k+1]-raw[4*j+1])>25)continue;
    support++;
    for(let c=0;c<3;c++)tone[c]+=raw[4*j+c];
   }
   if(type===205){
    for(let c=0;c<3;c++)paint[k*4+c]=tone[c]/support;
    // Do not lock in flat rectangular patches near a mask edge.
    const border=[-1,1,-S,S].some(offset=>labels[k+offset]!==type);
    weight[k]=Math.round((soft?85:205)*Math.min(1,support/12)*(border ? .45 : 1));
   }else if(support<7)weight[k]=Math.round(245*support/7);
  }
 }
 function checkEdges(src,out,holes,S,X,Y,W,H){
  let abrupt=0,total=0;
  for(let y=Math.round(H*.4);y<H-1;y++)for(let x=1;x<W-1;x++){
   const k=4*((Y+y)*S+X+x);
   if(holes[k+3]<128)continue;
   for(const step of [4,-4,4*S,-4*S]){
    if(holes[k+step+3]>=128)continue;
    total++;
    if(Math.abs(out[k+1]-src[k+step+1])>48)abrupt++;
   }
  }
  return total>80&&abrupt>total*.18?" Vérifiez les bords du lit et du tapis.":"";
 }
 async function inspect(image,segmenter,kind){
  const c=document.createElement("canvas"),ratio=Math.min(1,640/Math.max(image.naturalWidth,image.naturalHeight));
  c.width=Math.max(1,Math.round(image.naturalWidth*ratio));
  c.height=Math.max(1,Math.round(image.naturalHeight*ratio));
  c.getContext("2d").drawImage(image,0,0,c.width,c.height);
  const url=URL.createObjectURL(await new Promise(resolve=>c.toBlob(resolve,"image/jpeg",.9)));
  try{
   const names={headboard:"tête de lit",mattress:"matelas",bench:"banc",seat:"siège",ottoman:"pouf",bed:"lit",pillow:"oreiller",blanket:"couverture",rug:"tapis",carpet:"tapis",sofa:"canapé",chair:"chaise",armchair:"fauteuil",table:"table",nightstand:"chevet",desk:"bureau",television:"téléviseur",wardrobe:"armoire"};
   const found=new Set();
   for(const o of await segmenter(url,{})){
    const label=o.label.split(",")[0].trim().toLowerCase();
    if(!Object.hasOwn(names,label)||kind!=="living"&&label==="table")continue;
    const m=o.mask;let n=0;
    for(let i=0;i<m.width*m.height;i++)if(m.data[i*m.channels]>=128)n++;
    if(n>m.width*m.height*(/^(nightstand|chair|seat|pillow|headboard)$/.test(label)?.003:.007))found.add(names[label]);
   }
   return [...found];
  }finally{URL.revokeObjectURL(url)}
 }
 function penalty(trial){
  return (trial.checked?trial.residuals.length*3:4)+(trial.blur?2:0)+(trial.review?1:0);
 }
 return {applyProfile,penalty,init,reset,analyze,profile,record,complete,refinePlanes,checkEdges,inspect};
})();
