import {ENGINES,readBudget,withBudget} from "./server/budget.js";
import {authorize} from "./server/auth.js";
import {imageSize} from "./server/image-size.js";

const STAGE="Furnish this room with tasteful contemporary neutral furniture. Preserve image 0 framing edge to edge, camera position, perspective, room proportions, doors and handles, windows, ceiling, vents, baseboards, fixed wall finishes, existing lettering, daylight and white balance. Keep the visible floor in its original direction, spacing, grain, color and sheen. Photorealistic real estate photo.";
const ERASE="Image 0 is a close crop of a real estate photo. Image 1 is the same crop where one item is covered with a red overlay. Edit image 0: remove the item under the red overlay completely, with its legs, cast shadow and reflection, and show the wall, baseboard and floor that were hidden behind it. Continue the surrounding surfaces with exactly their direction, spacing, grain, color, sheen and lighting. Do not add any object, furniture, rug, text or decoration. Everything outside the red overlay stays exactly as in image 0: same framing edge to edge, perspective, objects, fixtures, curtains, doors, windows, outlets and white balance. Never show the red overlay. Photorealistic photograph.";
const REFERENCE=" Image 2 shows the same room empty. Use it only as guidance for the hidden surfaces.";
// Cloudflare: "All input images must be smaller than 512x512."
const MAX_INPUT=511;
const fail=(error,status,extra={})=>Response.json({error,...extra},{status,headers:{"Cache-Control":"no-store"}});

async function checkImage(file){
 if(!(file instanceof File)||!file.size||file.size>1000000)return false;
 const size=imageSize(new Uint8Array(await file.arrayBuffer()));
 return !!size&&size.width>0&&size.height>0&&size.width<=MAX_INPUT&&size.height<=MAX_INPUT;
}

// Every FLUX call goes through this function: password, validation, then an
// atomic budget reservation, and only then the model.
async function flux(req,env,erase){
 if(req.method!=="POST")return fail("Méthode non autorisée.",405);
 const denied=await authorize(req,env);
 if(denied)return fail(...denied);
 if(Number(req.headers.get("content-length"))>3100000)return fail("Image trop volumineuse.",413);
 let f;
 try{f=await req.formData()}catch{return fail("Requête illisible.",400)}
 const engine=f.get("engine")??"flux";
 if(!Object.hasOwn(ENGINES,engine))return fail("Moteur inconnu.",400);
 const width=Number(f.get("width")),height=Number(f.get("height"));
 if(![width,height].every(n=>Number.isInteger(n)&&n>=256&&n<=1024&&n%32===0))return fail("Dimensions de sortie invalides.",400);
 const images=[f.get("image")];
 if(erase)images.push(f.get("guide"));
 const reference=f.get("reference");
 if(erase&&reference!==null)images.push(reference);
 for(const image of images)if(!await checkImage(image))return fail("Image invalide : JPEG ou PNG de moins de 512 × 512 px attendu.",400);
 const form=new FormData();
 images.forEach((image,i)=>form.append("input_image_"+i,image,"image-"+i));
 form.append("prompt",erase?ERASE+(images.length>2?REFERENCE:""):STAGE);
 form.append("width",String(width));form.append("height",String(height));
 return withBudget(env,engine,fail,async model=>{
  const body=new Response(form);
  return env.AI.run(model,{multipart:{body:body.body,contentType:body.headers.get("content-type")}});
 });
}

async function budget(req,env){
 if(req.method!=="GET")return fail("Méthode non autorisée.",405);
 const denied=await authorize(req,env);
 if(denied)return fail(...denied);
 return readBudget(env,fail);
}

async function models(req,u){
 if(u.pathname==="/lama-model/lama_512_int8.onnx"){if(req.method!=="GET")return new Response("Method not allowed",{status:405});try{const r=await fetch("https://huggingface.co/g-ronimo/lama/resolve/main/lama_512_int8.onnx");if(!r.ok)return new Response("Model unavailable",{status:r.status});return new Response(r.body,{headers:{"Content-Type":"application/octet-stream","Cache-Control":"public,max-age=86400"}})}catch(e){return new Response("Model download failed",{status:502})}}
 if(u.pathname.startsWith("/model-files/Xenova/owlvit-base-patch32/")){const prefix="/model-files/Xenova/owlvit-base-patch32/resolve/main/";const file=u.pathname.slice(prefix.length);if(req.method!=="GET"||!u.pathname.startsWith(prefix)||!["config.json","preprocessor_config.json","tokenizer.json","tokenizer_config.json","special_tokens_map.json","merges.txt","vocab.json","onnx/model_quantized.onnx","onnx/model_quantized.onnx_data"].includes(file))return new Response("Not found",{status:404});const r=await fetch("https://huggingface.co/Xenova/owlvit-base-patch32/resolve/main/"+file);return new Response(r.body,{status:r.status,headers:{"Content-Type":r.headers.get("Content-Type")||"application/octet-stream","Cache-Control":"public,max-age=86400"}})}
 if(u.pathname.startsWith("/model-files/Xenova/sam-vit-base/")){const prefix="/model-files/Xenova/sam-vit-base/resolve/e3c2fb674505d8153f119fcfb17f4308cd792796/";const file=u.pathname.slice(prefix.length);if(req.method!=="GET"||!u.pathname.startsWith(prefix)||!["config.json","preprocessor_config.json","onnx/vision_encoder_quantized.onnx","onnx/prompt_encoder_mask_decoder_quantized.onnx"].includes(file))return new Response("Not found",{status:404});try{const upstream=await fetch("https://huggingface.co/Xenova/sam-vit-base/resolve/e3c2fb674505d8153f119fcfb17f4308cd792796/"+file,{redirect:"follow"});if(!upstream.ok)return new Response("Hugging Face HTTP "+upstream.status,{status:upstream.status});return new Response(upstream.body,{headers:{"Content-Type":file.endsWith(".json")?"application/json":"application/octet-stream","Cache-Control":"public, max-age=86400","X-Content-Type-Options":"nosniff"}})}catch(e){return new Response("Model download failed",{status:502})}}
 const b4="/model-files/Xenova/segformer-b4-finetuned-ade-512-512/resolve/0f92f0b465567a1a1f004ec33110992b6158edbc/";
 if(u.pathname.startsWith(b4)){
  const file=u.pathname.slice(b4.length);
  if(req.method!=="GET"||!["config.json","preprocessor_config.json","onnx/model_quantized.onnx"].includes(file))return new Response("Not found",{status:404});
  try{
   const r=await fetch("https://huggingface.co/"+b4.slice("/model-files/".length)+file);
   if(!r.ok)return new Response("Hugging Face HTTP "+r.status,{status:r.status});
   return new Response(r.body,{headers:{"Content-Type":file.endsWith(".json")?"application/json":"application/octet-stream","Cache-Control":"public, max-age=86400","X-Content-Type-Options":"nosniff"}});
  }catch{return new Response("Model download failed",{status:502})}
 }
 if(u.pathname.startsWith("/model-files/")){const prefix="/model-files/Xenova/segformer-b0-finetuned-ade-512-512/resolve/63d300a3407d18a85b0662c05536a02fb848ecfc/";const file=u.pathname.slice(prefix.length);if(req.method!=="GET"||!u.pathname.startsWith(prefix)||!["config.json","preprocessor_config.json","onnx/model.onnx"].includes(file))return new Response("Not found",{status:404});try{const upstream=await fetch("https://huggingface.co/Xenova/segformer-b0-finetuned-ade-512-512/resolve/63d300a3407d18a85b0662c05536a02fb848ecfc/"+file,{redirect:"follow"});if(!upstream.ok)return new Response("Hugging Face HTTP "+upstream.status,{status:upstream.status});return new Response(upstream.body,{headers:{"Content-Type":file.endsWith(".json")?"application/json":"application/octet-stream","Cache-Control":"public, max-age=86400","X-Content-Type-Options":"nosniff"}})}catch(e){return new Response("Model download failed",{status:502})}}
 return null;
}

export default {async fetch(req,env){
 const u=new URL(req.url);
 if(u.pathname==="/api/erase")return flux(req,env,true);
 if(u.pathname==="/api/edit")return flux(req,env,false);
 if(u.pathname==="/api/budget")return budget(req,env);
 if(u.pathname.startsWith("/api/"))return fail("Route inconnue.",404);
 return await models(req,u)??env.ASSETS.fetch(req);
}};
