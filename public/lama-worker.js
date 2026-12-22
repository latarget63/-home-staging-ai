// Keep the session warm for subsequent photos in this tab.
let session, ort;
const progress = status => self.postMessage({status});

async function loadModel() {
  const url = "/lama-model/lama_512_int8.onnx";
  const cache = await self.caches?.open("home-staging-lama-v1").catch(()=>null);
  const cached = await cache?.match(url).catch(()=>null);
  if (cached) return cached.arrayBuffer();
  const response = await fetch(url);
  if (!response.ok) throw Error("Téléchargement LaMa impossible (HTTP "+response.status+")");
  const reader = response.body.getReader(), chunks = [];
  let size = 0, last = 0;
  while (true) {
    const {value,done} = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
    if (size-last >= 524288) {
      progress("Téléchargement LaMa · "+(size/1048576).toFixed(1)+" Mo");
      last = size;
    }
  }
  const bytes = await new Blob(chunks).arrayBuffer();
  if (cache) await cache.put(url,new Response(bytes)).catch(()=>{});
  return bytes;
}

self.onmessage = async ({data}) => {
  try {
    if (!session) {
      ort = await import("https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.wasm.min.mjs");
      const threads = Number(new URL(self.location.href).searchParams.get("threads"));
      ort.env.wasm.numThreads = self.crossOriginIsolated && [2,3,4].includes(threads) ? threads : 1;
      ort.env.wasm.wasmPaths = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/";
      const bytes = await loadModel();
      progress("Initialisation de LaMa");
      session = await ort.InferenceSession.create(bytes,{executionProviders:["wasm"],graphOptimizationLevel:"all"});
    }
    progress("LaMa reconstruit les surfaces");
    const input = new ort.Tensor("float32",data,[1,4,512,512]);
    const results = await session.run({[session.inputNames[0]]:input});
    const pixels = results[session.outputNames[0]].data;
    if (pixels.length !== 3*512*512) throw Error("Sortie LaMa inattendue");
    const output = new Float32Array(pixels);
    self.postMessage({output},[output.buffer]);
  } catch (error) {
    self.postMessage({error:error.message || "Impossible de lancer LaMa."});
  }
};
