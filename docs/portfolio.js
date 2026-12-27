// Reuse the full-resolution film from the Assembly chapter. The board archive
// is also a normal standalone ZIP. Its existing records are left untouched.
function includeAssembly(boards, film) {
  const directory = new DataView(boards);
  const end = boards.byteLength - 22;
  if (end < 0 || directory.getUint32(end,true) !== 0x06054b50 ||
      directory.getUint16(end+20,true) !== 0) throw Error('Expected a ZIP with no comment');
  const count = directory.getUint16(end+10,true);
  const offset = directory.getUint32(end+16,true);
  if (count !== 22 || offset + directory.getUint32(end+12,true) !== end ||
      film.byteLength !== 14563349 || new DataView(film).getUint32(4) !== 0x66747970)
    throw Error('Unexpected portfolio or assembly film');

  const name = new TextEncoder().encode('Film/Assembling the court.mp4');
  const words = (...values) => {
    const d = new DataView(new ArrayBuffer(2*values.length));
    values.forEach((v,i)=>d.setUint16(2*i,v,true));
    return d.buffer;
  };
  const ints = (...values) => {
    const d = new DataView(new ArrayBuffer(4*values.length));
    values.forEach((v,i)=>d.setUint32(4*i,v,true));
    return d.buffer;
  };
  // ZIP stores CRC-32 for each uncompressed file.
  const table = Uint32Array.from({length:256}, (_,n)=>{
    for(let i=0;i<8;i++) n=(n>>>1)^((n&1)?0xedb88320:0);
    return n;
  });
  let check = 0xffffffff;
  const bytes = new Uint8Array(film);
  for(let i=0;i<bytes.length;i++) check=(check>>>8)^table[(check^bytes[i])&255];
  const size = bytes.byteLength;
  // Use the archive’s own DOS date to keep the movie with the other plates.
  const meta = [words(20,0,0,0,directory.getUint16(12,true)),ints(~check,size,size),words(name.length,0)];
  if ((~check >>> 0) !== 569290219) throw Error('Incomplete assembly film');
  const header = new Blob([ints(0x04034b50),...meta,name]);
  const listing = new Blob([ints(0x02014b50),words(20),...meta,words(0,0,0),ints(0,offset),name]);
  const records = new Uint8Array(boards,offset,end-offset);
  const tail = [ints(0x06054b50),words(0,0,count+1,count+1),
                ints(records.byteLength+listing.size,offset+header.size+size),words(0)];
  return new Blob([new Uint8Array(boards,0,offset),header,film,records,listing,...tail],
                  {type:'application/zip'});
}
if (typeof document !== 'undefined') {
  const link = document.getElementById('with-assembly');
  const status = document.getElementById('portfolio-status');
  const get = async url => {
    const response=await fetch(url);
    if(!response.ok)throw Error('File unavailable');
    return response.arrayBuffer();
  };
  link.hidden=false;
  link.addEventListener('click',async()=>{
    if (link.disabled) return;
    link.disabled=true;
    status.textContent='Preparing the boards and assembly film…';
    try{
      const result=includeAssembly(...await Promise.all([
        get(document.getElementById('board-pack').href),get(document.getElementById('assembly-file').href)
      ]));
      const a=document.createElement('a');
      a.href=URL.createObjectURL(result);
      a.download='Court of Snow and Water - Portfolio.zip';
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(()=>URL.revokeObjectURL(a.href),60000);
      status.textContent='';
    }catch{
      status.textContent='The combined download is unavailable. Use the boards and assembly links below.';
    }finally{
      link.disabled=false;
    }
  });
}
