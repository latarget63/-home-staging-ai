export const ENGINES={
 flux:{model:"@cf/black-forest-labs/flux-2-klein-4b",units:1},
 quality:{model:"@cf/black-forest-labs/flux-2-klein-9b",units:13}
};
const DEFAULT_BUDGET=200;
const TABLE="CREATE TABLE IF NOT EXISTS flux_usage (day TEXT PRIMARY KEY, units INTEGER NOT NULL)";
// Same reset time as the Workers AI quota: midnight UTC.
const today=()=>new Date().toISOString().slice(0,10);
const NO_DATABASE="Budget FLUX indisponible : la base D1 n’est pas configurée ou ne répond pas. Aucune génération lancée. LaMa reste utilisable.";

export function dailyBudget(env){
 const raw=String(env.FLUX_DAILY_BUDGET??"").trim();
 return /^\d+$/.test(raw)?Number(raw):DEFAULT_BUDGET;
}

// One conditional upsert: two simultaneous requests cannot both take the
// last units. Returns the new total, or null when the budget is too low.
async function reserve(env,day,units){
 const [,result]=await env.DB.batch([
  env.DB.prepare(TABLE),
  env.DB.prepare("INSERT INTO flux_usage (day,units) SELECT ?1,?2 WHERE ?2<=?3 ON CONFLICT(day) DO UPDATE SET units=units+excluded.units WHERE units+excluded.units<=?3 RETURNING units").bind(day,units,dailyBudget(env))
 ]);
 return result.results[0]?.units??null;
}
async function used(env,day){
 const results=await env.DB.batch([env.DB.prepare(TABLE),env.DB.prepare("SELECT units FROM flux_usage WHERE day=?1").bind(day)]);
 return results[1].results[0]?.units??0;
}
const status=(env,total)=>({used:total,limit:dailyBudget(env),remaining:Math.max(0,dailyBudget(env)-total)});

export async function readBudget(env,fail){
 try{return Response.json(status(env,await used(env,today())),{headers:{"Cache-Control":"no-store"}})}
 catch{return fail(NO_DATABASE,503)}
}

// Without a working database nothing is generated, so the limit cannot be
// bypassed by a missing binding.
export async function withBudget(env,engine,fail,run){
 const {model,units}=ENGINES[engine],day=today();
 let total;
 try{
  total=await reserve(env,day,units);
  if(total===null){
   const budget=status(env,await used(env,day));
   return fail("Budget FLUX du jour insuffisant : "+units+" nécessaire"+(units>1?"s":"")+" pour cette génération, solde de "+budget.remaining+" sur "+budget.limit+". LaMa reste gratuit et sans limite.",429,{budget});
  }
 }catch{return fail(NO_DATABASE,503)}
 let result;
 try{result=await run(model)}
 catch(e){
  // The model refused the call: give the units back, best effort.
  try{await env.DB.prepare("UPDATE flux_usage SET units=MAX(0,units-?2) WHERE day=?1").bind(day,units).run()}catch{}
  return fail("Génération impossible : quota ou service IA indisponible. "+String(e?.message||"").slice(0,200),502);
 }
 if(!result?.image)return fail("Le modèle n’a renvoyé aucune image.",502);
 return Response.json({image:result.image,budget:status(env,total)},{headers:{"Cache-Control":"no-store"}});
}
