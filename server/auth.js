const digest=async text=>new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(text)));

// Returns null when the request is allowed, or [message, status].
export async function authorize(req,env){
 if(!env.APP_PASSWORD)return ["Le secret APP_PASSWORD n’est pas configuré dans Cloudflare.",503];
 // Compare digests in constant time.
 const [a,b]=await Promise.all([digest(req.headers.get("Authorization")||""),digest("Bearer "+env.APP_PASSWORD)]);
 let diff=0;
 for(let i=0;i<a.length;i++)diff|=a[i]^b[i];
 return diff?["Mot de passe incorrect.",401]:null;
}
