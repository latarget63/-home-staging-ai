// End-to-end check in Chromium: real page, real Worker code, simulated AI
// models. Run with npm run test:browser (Playwright must be installed).
// SHOTS=folder also saves screenshots.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {createRequire} from "node:module";
import {readFile} from "node:fs/promises";
import {DatabaseSync} from "node:sqlite";
import worker from "../worker.js";
const {chromium,devices}=createRequire(import.meta.url)("playwright");

const root=new URL("../public/",import.meta.url),types={html:"text/html",js:"text/javascript",jpg:"image/jpeg"};
const db=new DatabaseSync(":memory:");
const prepare=(sql,args=[])=>({bind:(...a)=>prepare(sql,a),run:async()=>({results:db.prepare(sql).all(...args)})});
const calls=[];let failAfter=Infinity;
const browser=await chromium.launch(),lab=await browser.newPage();
const env={APP_PASSWORD:"test",FLUX_DAILY_BUDGET:"60",
 DB:{prepare,batch:async l=>{const o=[];for(const s of l)o.push(await s.run());return o}},
 ASSETS:{fetch:async req=>{
  const path=new URL(req.url).pathname.slice(1)||"index.html";
  try{return new Response(await readFile(new URL(path,root)),{headers:{"Content-Type":types[path.split(".").pop()]||"application/octet-stream"}})}
  catch{return new Response("Not found",{status:404})}
 }},
 AI:{run:async(model,{multipart})=>{
  if(calls.length>=failAfter)throw Error("panne simulée");
  const f=await new Response(multipart.body,{headers:{"Content-Type":multipart.contentType}}).formData();
  const url=async k=>"data:image/jpeg;base64,"+Buffer.from(await f.get(k).arrayBuffer()).toString("base64");
  const guide=f.has("input_image_1")?await url("input_image_1"):null;
  const r=await lab.evaluate(simulate,{image:await url("input_image_0"),guide,width:+f.get("width"),height:+f.get("height")});
  calls.push({model,width:+f.get("width"),height:+f.get("height"),input:r.input});
  return {image:r.png};
 }}};
// Fake FLUX: fills the red area from the sides and shifts every color.
async function simulate({image,guide,width,height}){
 const read=async src=>{
  const i=new Image();i.src=src;await i.decode();
  const c=document.createElement("canvas");c.width=width;c.height=height;
  const g=c.getContext("2d");g.drawImage(i,0,0,width,height);
  return {c,g,d:g.getImageData(0,0,width,height),input:[i.naturalWidth,i.naturalHeight]};
 };
 const a=await read(image),m=guide&&await read(guide);
 const src=a.d.data.slice(),red=i=>m&&[0,1,2].reduce((v,c)=>v+Math.abs(src[i+c]-m.d.data[i+c]),0)>60;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const i=4*(y*width+x);let k=i;
  if(red(i))for(let s=1;s<width;s++){
   if(x+s<width&&!red(i+4*s)){k=i+4*s;break}
   if(x-s>=0&&!red(i-4*s)){k=i-4*s;break}
  }
  for(let c=0;c<3;c++)a.d.data[i+c]=src[k+c]+[-14,-5,10][c];
 }
 a.g.putImageData(a.d,0,0);
 return {png:a.c.toDataURL().split(",")[1],input:a.input};
}
const server=createServer(async(q,s)=>{
 const body=[];for await(const b of q)body.push(b);
 const r=await worker.fetch(new Request("http://localhost"+q.url,{method:q.method,headers:q.headers,body:body.length?Buffer.concat(body):undefined}),env);
 s.writeHead(r.status,Object.fromEntries(r.headers));s.end(Buffer.from(await r.arrayBuffer()));
});
await new Promise(r=>server.listen(0,r));
const base="http://localhost:"+server.address().port;

// 1500 x 1000 room: the sofa (blue) touches the left and bottom borders, the
// table stands alone. `clean` is the same room without furniture.
const [photo,clean]=await lab.evaluate(()=>{
 const c=document.createElement("canvas");c.width=1500;c.height=1000;const g=c.getContext("2d");
 const wall=g.createLinearGradient(0,0,0,620);wall.addColorStop(0,"#d8d2c8");wall.addColorStop(1,"#c9c1b4");
 g.fillStyle=wall;g.fillRect(0,0,1500,600);g.fillStyle="#eeeae4";g.fillRect(0,600,1500,24);g.fillStyle="#a98562";g.fillRect(0,624,1500,376);
 const empty=c.toDataURL();
 g.fillStyle="#263c6e";g.fillRect(0,520,420,480);g.fillRect(900,560,260,200);
 return [c.toDataURL(),empty];
});
const file={name:"piece.png",mimeType:"image/png",buffer:Buffer.from(photo.split(",")[1],"base64")};
const errors=[];
async function open(options={}){
 const context=await browser.newContext({acceptDownloads:true,viewport:{width:1280,height:900},...options});
 const page=await context.newPage();page.setDefaultTimeout(8000);
 page.on("filechooser",()=>{}); // intercept before the first click
 page.on("pageerror",e=>errors.push(e.message));
 await page.goto(base);return page;
}
const shot=async(page,name)=>process.env.SHOTS&&page.screenshot({path:process.env.SHOTS+"/"+name+".png",fullPage:true});
const text=(page,id)=>page.locator("#"+id).textContent();
const finished=page=>page.waitForFunction(()=>!busy&&$("status").textContent,null,{timeout:20000});
const paint=(page,rects)=>page.evaluate(r=>{ctx.globalCompositeOperation="source-over";ctx.fillStyle="#ef423a";for(const a of r)ctx.fillRect(...a)},rects);
const sofa=[0,515,425,485],table=[895,555,270,210];
// Compare result, original and empty room pixel by pixel.
const compare=(page,zones,reach)=>page.evaluate(async([clean,zones,reach])=>{
 const read=async src=>{const i=new Image();i.src=src;await i.decode();const c=document.createElement("canvas");c.width=sourceBitmap.width;c.height=sourceBitmap.height;const g=c.getContext("2d");g.drawImage(i,0,0);return {w:i.naturalWidth,h:i.naturalHeight,d:g.getImageData(0,0,c.width,c.height).data}};
 const a=await read($("before").src),b=await read($("after").src),e=await read(clean);
 let outside=0,worst=0,sum=0,n=0;
 for(let y=0;y<a.h;y++)for(let x=0;x<a.w;x++){
  const k=4*(y*a.w+x);
  const near=zones.some(([X,Y,W,H])=>x>=X-reach&&x<X+W+reach&&y>=Y-reach&&y<Y+H+reach);
  for(let c=0;c<3;c++){
   if(!near){if(a.d[k+c]!==b.d[k+c])outside++}
   else{const d=Math.abs(b.d[k+c]-e.d[k+c]);sum+=d;n++;
    // The model input is under 512 px: allow blur on the two sharp baseboard edges.
    if(Math.abs(y-600)>2&&Math.abs(y-624)>2)worst=Math.max(worst,d)}
  }
 }
 return {outside,worst,mean:sum/n,size:[b.w,b.h]};
},[clean,zones,reach]);
async function download(page){
 const [d]=await Promise.all([page.waitForEvent("download"),page.click("#download")]);
 const data="data:image/png;base64,"+(await readFile(await d.path())).toString("base64");
 const r=await page.evaluate(async data=>{
  const get=async s=>{const i=new Image();i.src=s;await i.decode();const c=document.createElement("canvas");c.width=i.naturalWidth;c.height=i.naturalHeight;const g=c.getContext("2d");g.drawImage(i,0,0);return {w:c.width,h:c.height,d:g.getImageData(0,0,c.width,c.height).data}};
  const a=await get($("after").src),b=await get(data);let corner=0,rest=0,white=0;
  for(let y=0;y<a.h;y++)for(let x=0;x<a.w;x++){const k=4*(y*a.w+x);if(a.d[k]!==b.d[k]||a.d[k+1]!==b.d[k+1]){if(x>a.w*.5&&y>a.h*.9){corner++;if(b.d[k]>240)white++}else rest++}}
  return {same:a.w===b.w&&a.h===b.h,corner,rest,white};
 },data);
 assert(r.same&&r.corner>2000&&r.white>150&&r.rest===0,"mention IA absente ou mal placée : "+JSON.stringify(r));
 if(process.env.SHOTS)await import("node:fs").then(fs=>fs.writeFileSync(process.env.SHOTS+"/export.png",Buffer.from(data.split(",")[1],"base64")));
}

try{
 // 1. Keyboard only, then two objects with FLUX 4B, one touching the border.
 let page=await open();
 await shot(page,"1-photo");
 assert(await page.locator("#demoEmpty").isVisible());
 assert(await page.locator('#steps button[data-step="2"]').isDisabled());
 await page.focus("body");
 for(let i=0;i<6&&await page.evaluate(()=>document.activeElement.id)!=="drop";i++)await page.keyboard.press("Tab");
 const [chooser]=await Promise.all([page.waitForEvent("filechooser"),page.keyboard.press("Enter")]);
 await chooser.setFiles(file);
 await page.waitForSelector("#step2:not([hidden])");
 assert.equal(await page.evaluate(()=>document.activeElement.id),"title2");
 await page.keyboard.press("Tab");assert.equal(await page.evaluate(()=>document.activeElement.id),"mode");
 await page.keyboard.press("Tab");await page.keyboard.press("ArrowUp");
 assert.equal(await page.inputValue("#engine"),"flux");
 await page.keyboard.press("Tab");await page.keyboard.type("faux");
 for(let i=0;i<12&&await page.evaluate(()=>document.activeElement.tagName)!=="SUMMARY";i++)await page.keyboard.press("Tab");
 await page.keyboard.press("Enter");
 assert(await page.locator("#advanced").evaluate(d=>d.open));
 await paint(page,[sofa,table]);await page.keyboard.press("Escape");await page.evaluate(()=>updatePlan());
 assert.match(await text(page,"generate"),/Retirer 2 objets · 2 unités/);
 await shot(page,"2-transformation");
 await page.focus("#generate");await page.keyboard.press("Enter");await finished(page);
 assert.match(await text(page,"status"),/Mot de passe incorrect/);assert.equal(calls.length,0);
 await page.fill("#password","test");
 await page.focus("#generate");await page.keyboard.press("Enter");
 await page.waitForSelector("#step3:not([hidden])",{timeout:20000});await finished(page);
 assert.match(await text(page,"status"),/2 objets retirés sur 2/);
 assert.equal(calls.length,2);
 for(const c of calls){assert(Math.max(...c.input)<512);assert.equal(Math.max(c.width,c.height),1024)}
 const flux=await compare(page,[sofa,table],16);
 console.log("FLUX :",flux);
 assert.equal(flux.outside,0,"pixels modifiés hors zone");
 assert.deepEqual(flux.size,[1500,1000]);
 assert(flux.worst<=12&&flux.mean<2,"raccord visible");
 assert.match(await text(page,"budget"),/58 unités restantes sur 60/);
 // Comparator with the keyboard.
 await page.focus("#range");const before=await page.inputValue("#range");
 await page.keyboard.press("ArrowLeft");assert.notEqual(await page.inputValue("#range"),before);
 await page.keyboard.press("Home");assert.equal(await page.getAttribute("#showAfter","aria-pressed"),"true");
 await page.keyboard.press("End");assert.equal(await page.getAttribute("#showBefore","aria-pressed"),"true");
 await page.click("#showSplit");await shot(page,"3-resultat");
 await download(page);

 // 2. Partial failure keeps the finished object. Too small a budget blocks.
 await page.click("#again");await page.click("#paint");failAfter=3;
 await page.click("#generate");await page.waitForSelector("#step3:not([hidden])",{timeout:20000});await finished(page);
 assert.match(await text(page,"status"),/1 objet retiré sur 2.*panne simulée/);
 assert.equal((await compare(page,[sofa],16)).outside,0);
 failAfter=Infinity;
 db.exec("UPDATE flux_usage SET units=40");
 await page.click("#again");await page.click("#paint");await page.selectOption("#engine","quality");assert.match(await text(page,"generate"),/26 unités/);
 const spent=calls.length;
 await page.click("#generate");await finished(page);
 assert.match(await text(page,"status"),/26 unités nécessaires, 20 restantes/);assert.equal(calls.length,spent);

 // 3. Automatic detection (simulated segmentation) and protected curtain.
 await page.selectOption("#engine","flux");await page.click("#clear");assert.match(await text(page,"generate"),/Détecter/);
 await page.locator("#advanced").evaluate(d=>d.open=true);await page.uncheck("#samEnabled");
 await page.evaluate(([sofa,table])=>{
  const mask=(...rects)=>{const W=150,H=100,data=new Uint8Array(W*H);for(const [x,y,w,h] of rects)for(let b=Math.round(y/10);b<Math.min(H,(y+h)/10);b++)for(let a=Math.round(x/10);a<(x+w)/10;a++)data[b*W+a]=255;return {data,width:W,height:H,channels:1}};
  segmenterPromises.b0=segmenterPromises.b4=Promise.resolve(async()=>[{label:"sofa",mask:mask(sofa)},{label:"table",mask:mask(table)},{label:"wall",mask:mask([0,0,1500,510])},{label:"floor",mask:mask([430,630,450,370],[1180,630,320,370])},{label:"curtain",mask:mask([1180,0,100,1000])}]);
 },[sofa,table]);
 const unpaid=calls.length;
 await page.click("#generate");await finished(page);
 assert.match(await text(page,"status"),/Vérifiez la sélection rouge/);assert.match(await text(page,"generate"),/Retirer 2 objets/);
 assert.equal(calls.length,unpaid,"la détection ne doit rien dépenser");await shot(page,"2b-selection");
 await page.click("#generate");await page.waitForSelector("#step3:not([hidden])",{timeout:20000});await finished(page);
 assert.match(await text(page,"status"),/2 objets retirés sur 2/);
 const auto=await compare(page,[sofa,table],45);
 console.log("Détection automatique :",auto);assert.equal(auto.outside,0);

 // 4. LaMa (simulated inference): no API call, label in the export.
 const requests=[];page.on("request",r=>r.url().includes("/api/")&&requests.push(r.url()));
 await page.click("#again");await page.selectOption("#engine","lama");
 assert(!await page.locator("#passwordBox").isVisible());
 await page.evaluate(()=>{predictLama=async input=>{const N=512*512,out=new Float32Array(3*N);for(let k=0;k<3;k++)for(let i=0;i<N;i++)out[k*N+i]=input[3*N+i]?.6:input[k*N+i];return out}});
 await page.click("#generate");await page.waitForSelector("#step3:not([hidden])",{timeout:20000});await finished(page);
 console.log("LaMa :",await text(page,"status"));
 assert.equal(requests.length,0);
 await download(page);

 // 5. Home staging.
 await page.click("#again");await page.selectOption("#mode","stage");
 assert(await page.locator('#engine option[value="lama"]').evaluate(o=>o.disabled));
 await page.click("#generate");await page.waitForSelector("#step3:not([hidden])",{timeout:20000});await finished(page);
 assert.match(await text(page,"status"),/Aménagement proposé/);assert(Math.max(...calls.at(-1).input)<512);
 await download(page);

 // 6. Phones: no horizontal scrolling, targets of 44 px, painting by touch.
 for(const [name,device] of [["mobile",devices["iPhone 13"]],["mobile-320",{viewport:{width:320,height:640},hasTouch:true,isMobile:true}]]){
  const {defaultBrowserType,...options}=device;
  page=await open(options);
  const fits=async where=>{
   const r=await page.evaluate(()=>({over:document.documentElement.scrollWidth-innerWidth,
    small:[...document.querySelectorAll("main button,main select,main input:not([type=checkbox]):not([type=range])")].filter(e=>e.offsetParent&&!e.closest(".switch")&&e.getBoundingClientRect().height<43.5).map(e=>e.id)}));
   assert(r.over<=0,where+" : défilement horizontal "+r.over);assert.deepEqual(r.small,[],where);
  };
  await fits(name+" 1");await shot(page,name+"-1");
  await page.setInputFiles("#file",file);await page.waitForSelector("#step2:not([hidden])");
  await page.selectOption("#engine","flux");await page.fill("#password","test");
  await page.click("#paint");await page.evaluate(()=>$("brush").value=60);
  await page.locator("#mask").scrollIntoViewIfNeeded();
  const b=await page.locator("#mask").boundingBox();await page.touchscreen.tap(b.x+b.width*.68,b.y+b.height*.66);
  assert(await page.evaluate(()=>ctx.getImageData(0,0,mask.width,mask.height).data.some((v,i)=>i%4===3&&v)));
  await fits(name+" 2");await shot(page,name+"-2");
  await page.click("#generate");await page.waitForSelector("#step3:not([hidden])",{timeout:20000});await finished(page);
  await fits(name+" 3");await shot(page,name+"-3");
 }
 assert.deepEqual(errors,[]);
 console.log("Parcours vérifié.");
}finally{await browser.close();server.close()}
