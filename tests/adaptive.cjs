const assert=require("node:assert/strict"),fs=require("node:fs");
const code=fs.readFileSync("public/adaptive.js","utf8");
const html=fs.readFileSync("public/index.html","utf8");
new Function(html.split("<script>")[1].split("</script>")[0]);
const storage=new Map(),localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
const buttons=["ok","miss","excess","blur"].map(rate=>({dataset:{rate},setAttribute(){}}));
const ui={},document={getElementById:id=>ui[id]??={querySelectorAll:()=>buttons}};
function boot(store=localStorage){
 const a=new Function("document","localStorage","confirm",code+";return adaptive")(document,store,()=>true);
 a.init();return a;
}
const trial=(a,kind="living",name="bed")=>{
 const t={width:900,height:600};
 a.profile(t,kind,[{label:name}],()=>.2);
 return t;
};
(async()=>{
 let a=boot(),t=trial(a);
 assert.equal(t.learning.level,0);
 a.record(t,10);buttons[1].onclick();
 a=boot();assert.equal(trial(a).learning.level,1);
 assert.equal(trial(a,"kitchen").learning.level,0);
 assert.equal(trial(a,"living","sofa").learning.level,0);
 a.record(trial(a),10);buttons[0].onclick();
 assert.equal(trial(a).learning.level,1);
 buttons[2].onclick();assert.equal(trial(a).learning.level,0);
 buttons[3].onclick();assert(trial(a).learning.soft);
 ui.remember.checked=false;ui.remember.onchange();
 assert(!trial(a).learning.reused);
 ui.remember.checked=true;ui.remember.onchange();
 for(let i=0;i<105;i++)a.record(trial(a),i);
 const data=JSON.parse([...storage.values()][0]);
 assert.equal(data.history.length,100);
 assert(!JSON.stringify(data).includes("data:image"));
 ui.forget.onclick();assert.equal(JSON.parse([...storage.values()][0]).history.length,0);
 a=boot({getItem(){throw Error()},setItem(){throw Error()}});a.record(trial(a),10);
 assert.match(ui.memoryCount.textContent,/session/);
 const n=10000,barrier=new Uint8Array(n),bits=barrier.slice();
 for(let y=40;y<60;y++){
  bits.fill(255,100*y+12,100*y+35);bits.fill(255,100*y+39,100*y+53);
  bits.fill(255,100*y+58,100*y+74);barrier[100*y+55]=255;
 }
 a.complete(bits,barrier,100,100,0);
 assert(bits[5036]);assert(!bits[5055]);assert(bits[6020]);
 let calls=0;
 const run=async()=>{calls++;return [{label:"lamp",mask:{width:1,height:1,channels:1,data:new Uint8Array([255])}}]};
 (await a.analyze("full",run))[0].mask.data[0]=0;
 assert.equal((await a.analyze("full",run))[0].mask.data[0],255);
 assert.equal(calls,1);a.reset();await a.analyze("full",run);assert.equal(calls,2);
 console.log("OK");
})().catch(err=>{console.error(err);process.exitCode=1});
