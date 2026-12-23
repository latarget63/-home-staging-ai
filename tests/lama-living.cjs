// Run from the repository root with node tests/lama-living.cjs
const assert=require("node:assert/strict");
const html=require("node:fs").readFileSync("public/index.html","utf8");
const extract=(start,end)=>{
 const a=html.indexOf(start),b=html.indexOf(end,a);
 assert(a>=0&&b>a);
 return html.slice(a,b);
};
const helpers=extract("function findOpenings","async function livingViews")+
 extract("function tileLines","async function runLama");
const selection={structure:true};
const {findOpenings,tileLines,finishTiles,reviewRoom,stagedLama}=new Function(
 "predictLama",helpers+";return {findOpenings,tileLines,finishTiles,reviewRoom,stagedLama}"
)(buf=>predictLama(buf));
let predictLama;
(async()=>{
 const bg=new Uint8ClampedArray(384*288*4).fill(210);
 assert.equal(findOpenings(bg,384,288).length,0);
 for(let y=44;y<215;y++)bg.fill(90,(384*y+100)*4,(384*y+206)*4);
 assert(findOpenings(bg,384,288).length>0);
 const S=256,N=S*S,input=new Float32Array(4*N)
 for(let y=0;y<S;y++)for(let x=0;x<S;x++)if(y>200||y<80&&x<80)input[3*N+y*S+x]=1
 let passes=0
 predictLama=async buf=>{
  if(passes++)assert(buf[3*N]===0&&buf[4*N-1]===1&&buf[0]===1)
  structuredClone(buf,{transfer:[buf.buffer]})
  return new Float32Array(3*N).fill(passes)
 }
 const out=await stagedLama(input,S,0,0,S,S,selection)
 assert.equal(out[0],1);assert.equal(out[N-1],2)
 const floor={width:S,height:S,data:new Uint8Array(N).fill(255),channels:1}
 const rgb=new Uint8ClampedArray(4*N).fill(150),alpha=new Uint8ClampedArray(4*N)
 for(let y=0;y<S;y++)for(let x=0;x<S;x++){
 const i=4*(y*S+x)
 if(y%46===0||x%53===0)rgb[i+1]=130
 if(x>150&&y>195)alpha[i+3]=255
 }
 const lines=tileLines(rgb,alpha,S,0,0,S,S,floor)
 assert(lines.length>=4)
 const test=rgb.slice()
 finishTiles(test,lines,floor,alpha,S,0,0,S,S)
 let count=0
 for(let i=0;i<test.length;i++)if(test[i]!==rgb[i]){assert(alpha[i|3]);count++}
 assert(count>0);assert.equal(finishTiles(test,lines,{...floor,data:new Uint8Array(N)},alpha,S,0,0,S,S),0)
 console.log({passes,lines:lines.length,count})
 assert(!tileLines(new Uint8ClampedArray(4*N),alpha,S,0,0,S,S,floor).length)
 reviewRoom(selection,rgb,rgb,new Uint8ClampedArray(N*4).fill(255),S,0,0,S,S)
 assert(selection.review)
})().catch(error=>{console.error(error);process.exitCode=1});
