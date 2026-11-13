// Accept raster receipt photos only, with a 5 MB decoded limit.
function validReceipt(value) {
  if (typeof value !== 'string' || value.length > Math.ceil(5 * 1024 * 1024 / 3) * 4 + 40) return false;
  const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || match[2].length%4) return false;
  const bytes=Buffer.from(match[2],'base64');
  if (bytes.length>5*1024*1024 || bytes.toString('base64')!==match[2]) return false;
  if (match[1]==='png') return bytes.length>=33 && bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) && bytes.toString('ascii',12,16)==='IHDR' && bytes.readUInt32BE(16)>0 && bytes.readUInt32BE(20)>0;
  if (match[1]==='jpeg') return bytes.length>=4 && bytes[0]===255 && bytes[1]===216 && bytes[2]===255 && bytes.at(-2)===255 && bytes.at(-1)===217;
  return bytes.length>=30 && bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP' && ['VP8 ','VP8L','VP8X'].includes(bytes.toString('ascii',12,16)) && bytes.readUInt32LE(4)===bytes.length-8;
}
module.exports={validReceipt};
