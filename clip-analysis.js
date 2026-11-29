// Inspect ordinary MP4/MOV video tracks locally. Skip media payloads entirely.
async function readClipTrack(file) {
  const tag = (view, offset) => String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + offset, 4));
  function header(view, offset, end) {
    if (offset + 8 > end) return null;
    let size = view.getUint32(offset);
    const extended = size === 1;
    if (extended) size = Number(view.getBigUint64(offset + 8));
    if (!size) size = end - offset;
    const start = offset + (extended ? 16 : 8);
    if (size < start - offset || size > end - offset) return null;
    return {type:tag(view, offset + 4), start, end:offset + size};
  }
  for (let pos = 0, boxes = 0; pos + 8 <= file.size && boxes++ < 256;) {
    const head = new DataView(await file.slice(pos,pos + 16).arrayBuffer());
    const box = header(head,0,file.size - pos);
    if (!box) return null;
    if (box.type !== 'moov') { pos += box.end; continue; }
    if (box.end - box.start > 16 * 1024 * 1024) return null;
    const view = new DataView(await file.slice(pos + box.start,pos + box.end).arrayBuffer());
    function* children(parent, type) {
      for (let offset = parent.start; offset + 8 <= parent.end;) {
        const child = header(view,offset,parent.end);
        if (!child) return;
        if (child.type === type) yield child;
        offset = child.end;
      }
    }
    const first = (p,t) => children(p,t).next().value;
    for (const track of children({start:0,end:view.byteLength},'trak')) {
      const media = first(track,'mdia');
      const handler = media && first(media,'hdlr');
      if (!handler || tag(view,handler.start + 8) !== 'vide') continue;
      const mdhd = first(media,'mdhd');
      const table = first(first(media,'minf'),'stbl');
      const description = first(table,'stsd');
      const sample = header(view,description.start + 8,description.end);
      if (!sample || sample.start + 28 > sample.end) return null;
      const clock = view.getUint32(mdhd.start + (view.getUint8(mdhd.start) === 1 ? 20 : 12));
      const timing = first(table,'stts');
      let frames = 0, ticks = 0;
      if (timing) {
        const entries = view.getUint32(timing.start + 4);
        if (entries > (timing.end - timing.start - 8) / 8) return null;
        for (let i = 0; i < entries; i++) {
          const offset = timing.start + 8 + i * 8;
          const count = view.getUint32(offset);
          frames += count;
          ticks += count * view.getUint32(offset + 4);
        }
      }
      return {width:view.getUint16(sample.start + 24), height:view.getUint16(sample.start + 26),
        codec:sample.type, fps:ticks ? frames * clock / ticks : 0, duration:clock ? ticks / clock : 0};
    }
    return null;
  }
  return null;
}
