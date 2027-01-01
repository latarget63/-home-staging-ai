// Read the real dimensions from a JPEG or PNG header. Null for anything else.
export function imageSize(b){
 const u16=i=>b[i]<<8|b[i+1];
 if(b.length>24&&b[0]===0x89&&b[1]===0x50&&b[2]===0x4e&&b[3]===0x47)
  return {width:u16(16)*65536+u16(18),height:u16(20)*65536+u16(22)};
 if(b[0]!==0xff||b[1]!==0xd8)return null;
 for(let i=2;i+9<b.length;){
  if(b[i]!==0xff)return null;
  const marker=b[i+1];
  if(marker===0xff){i++;continue}
  // Start of frame, except DHT (C4), JPG (C8) and DAC (CC).
  if(marker>=0xc0&&marker<=0xcf&&![0xc4,0xc8,0xcc].includes(marker))return {height:u16(i+5),width:u16(i+7)};
  const length=u16(i+2);
  if(length<2)return null;
  i+=2+length;
 }
 return null;
}
