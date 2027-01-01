import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import worker from "../worker.js";
import {imageSize} from "../server/image-size.js";

// D1 uses SQLite: run the real SQL behind the small part of its API we use.
function d1(){
 const db=new DatabaseSync(":memory:");
 const prepare=(sql,args=[])=>({
  bind:(...a)=>prepare(sql,a),
  run:async()=>({results:db.prepare(sql).all(...args)})
 });
 return {prepare,batch:async list=>{const out=[];for(const s of list)out.push(await s.run());return out}};
}
function png(w,h){
 const b=new Uint8Array(40);b.set([0x89,0x50,0x4e,0x47,13,10,26,10]);
 new DataView(b.buffer).setUint32(16,w);new DataView(b.buffer).setUint32(20,h);
 return new File([b],"a.png",{type:"image/png"});
}
function setup(extra={}){
 const calls=[];
 const env={APP_PASSWORD:"secret-de-test",DB:d1(),ASSETS:{fetch:()=>new Response("page")},
  AI:{run:async(model,input)=>{calls.push({model,input});return {image:"AAAA"}}},...extra};
 const send=(path,{engine="flux",password="secret-de-test",size=[496,372],fields={}}={})=>{
  const f=new FormData();
  f.set("image",png(...size));f.set("engine",engine);f.set("width","1024");f.set("height","768");
  if(path==="/api/erase")f.set("guide",png(...size));
  for(const [k,v] of Object.entries(fields))f.set(k,v);
  return worker.fetch(new Request("https://x.test"+path,{method:"POST",headers:{Authorization:"Bearer "+password},body:f}),env);
 };
 const budget=async(password="secret-de-test")=>worker.fetch(new Request("https://x.test/api/budget",{headers:{Authorization:"Bearer "+password}}),env);
 return {env,calls,send,budget};
}

for(const path of ["/api/edit","/api/erase"]){
 test(path+" : 4B coûte 1, 9B coûte 13",async()=>{
  const {calls,send,budget}=setup();
  assert.equal((await send(path)).status,200);
  const r=await send(path,{engine:"quality"});
  assert.equal(r.status,200);
  assert.deepEqual((await r.json()).budget,{used:14,limit:200,remaining:186});
  assert.deepEqual(calls.map(c=>c.model.slice(-2)),["4b","9b"]);
  assert.equal((await (await budget()).json()).used,14);
 });
 test(path+" : mot de passe refusé sans dépense",async()=>{
  const {calls,send,budget}=setup();
  assert.equal((await send(path,{password:"faux"})).status,401);
  assert.equal(calls.length,0);
  assert.equal((await (await budget()).json()).used,0);
 });
 test(path+" : budget respecté avec des requêtes simultanées",async()=>{
  const {calls,send,budget}=setup({FLUX_DAILY_BUDGET:"30"});
  const codes=(await Promise.all(Array.from({length:6},()=>send(path,{engine:"quality"})))).map(r=>r.status);
  assert.equal(codes.filter(c=>c===200).length,2);
  assert.equal(codes.filter(c=>c===429).length,4);
  assert.equal(calls.length,2);
  assert.equal((await (await budget()).json()).used,26);
  for(let i=0;i<4;i++)assert.equal((await send(path)).status,200);
  assert.equal((await send(path)).status,429);
 });
 test(path+" : sans secret ou sans base D1, rien n’est généré",async()=>{
  for(const extra of [{APP_PASSWORD:undefined},{DB:undefined}]){
   const {calls,send}=setup(extra);
   assert.equal((await send(path)).status,503);
   assert.equal(calls.length,0);
  }
 });
 test(path+" : entrée de 512 px ou paramètres invalides refusés sans dépense",async()=>{
  const {calls,send,budget}=setup();
  for(const o of [{size:[512,300]},{size:[300,512]},{fields:{width:"2048"}},{fields:{height:"700"}},{engine:"dev"},{engine:"constructor"},{fields:{image:"texte"}}])
   assert.equal((await send(path,o)).status,400);
  assert.equal((await send(path,{size:[511,511]})).status,200);
  assert.equal(calls.length,1);
  assert.equal((await (await budget()).json()).used,1);
 });
 test(path+" : unités rendues si le modèle échoue",async()=>{
  const {send,budget}=setup({AI:{run:async()=>{throw Error("panne")}}});
  assert.equal((await send(path,{engine:"quality"})).status,502);
  assert.equal((await (await budget()).json()).used,0);
 });
}
test("budget par défaut : 200, valeur 0 respectée, valeur illisible ignorée",async()=>{
 for(const [value,limit] of [[undefined,200],["",200],["abc",200],["0",0],["50",50]]){
  const {budget}=setup({FLUX_DAILY_BUDGET:value});
  assert.equal((await (await budget()).json()).limit,limit);
 }
 const {send}=setup({FLUX_DAILY_BUDGET:"0"});
 assert.equal((await send("/api/edit")).status,429);
});
test("la référence de pièce vide est contrôlée aussi",async()=>{
 const {calls,send}=setup();
 assert.equal((await send("/api/erase",{fields:{reference:png(600,400)}})).status,400);
 assert.equal((await send("/api/erase",{fields:{reference:png(400,300)}})).status,200);
 const text=await new Response(calls[0].input.multipart.body,{headers:{"Content-Type":calls[0].input.multipart.contentType}}).formData();
 assert.deepEqual([...text.keys()],["input_image_0","input_image_1","input_image_2","prompt","width","height"]);
});
test("routes : budget protégé, API inconnue, pages",async()=>{
 const {env,budget}=setup();
 assert.equal((await budget("faux")).status,401);
 assert.equal((await worker.fetch(new Request("https://x.test/api/autre"),env)).status,404);
 assert.equal((await worker.fetch(new Request("https://x.test/api/edit"),env)).status,405);
 assert.equal(await (await worker.fetch(new Request("https://x.test/"),env)).text(),"page");
 assert.equal((await worker.fetch(new Request("https://x.test/model-files/inconnu"),env)).status,404);
});
test("taille lue dans un JPEG avec en-tête et miniature",()=>{
 const jpeg=Uint8Array.from([0xff,0xd8,0xff,0xe0,0,4,1,2,0xff,0xc4,0,3,0,0xff,0xc2,0,11,8,1,0x74,1,0xf0,1,1,0x11,0,0,0]);
 assert.deepEqual(imageSize(jpeg),{width:496,height:372});
 assert.equal(imageSize(Uint8Array.from([1,2,3])),null);
});
