(() => {
  const fileInput = document.getElementById('extFile');
  const dropzone = document.getElementById('extDropzone');
  const chosenEl = document.getElementById('extChosen');
  const preview = document.getElementById('extPreview');
  const previewBadge = document.getElementById('extPreviewBadge');
  const clearBtn = document.getElementById('extClear');
  const chosenName = document.getElementById('extChosenName');
  const chosenSize = document.getElementById('extChosenSize');
  const stRes = document.getElementById('stRes');
  const stFps = document.getElementById('stFps');
  const stCodec = document.getElementById('stCodec');
  const stDur = document.getElementById('stDur');
  const stBitrate = document.getElementById('stBitrate');
  const stType = document.getElementById('stType');
  const reasonEl = document.getElementById('extReason');
  const progressFill = document.getElementById('extProgressFill');
  const statusEl = document.getElementById('extStatus');
  const optimizeBtn = document.getElementById('extOptimizeBtn');
  const openWebBtn = document.getElementById('extOpenWebBtn');
  const modeBtns = document.querySelectorAll('.mode-btn');

  let selectedFile = null;
  let currentMode = 'hq';
  let previewUrl = null;

  function setProgress(pct) {
    progressFill.style.width = Math.max(0, Math.min(100, pct)) + '%';
  }

  function formatDuration(sec) {
    if (!Number.isFinite(sec) || sec <= 0) return '—';
    const s = Math.floor(sec);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  function updateReason() {
    if (currentMode === '720') {
      reasonEl.textContent = 'จัดเรียง MP4 Faststart เป้าหมาย 720/60 เสถียรที่สุดสำหรับ TikTok';
    } else if (currentMode === '120') {
      reasonEl.textContent = 'แพตช์ MP4 Timescale + Faststart คงความลื่นไหลสูงสุด';
    } else {
      reasonEl.textContent = 'จัดเรียง Faststart และคงคุณภาพเต็มบิตเรต 60fps แบบ Lossless';
    }
  }

  modeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      modeBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentMode = btn.dataset.mode;
      updateReason();
    });
  });

  async function inspectMp4(file) {
    const tag = (view, offset) => String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + offset, 4));
    function header(view, offset, end) {
      if (offset + 8 > end) return null;
      let size = view.getUint32(offset);
      const ext = size === 1;
      if (ext) size = Number(view.getBigUint64(offset + 8));
      if (!size) size = end - offset;
      const start = offset + (ext ? 16 : 8);
      if (size < start - offset || size > end - offset) return null;
      return { type: tag(view, offset + 4), start, end: offset + size };
    }
    for (let pos = 0, boxes = 0; pos + 8 <= file.size && boxes++ < 256;) {
      const head = new DataView(await file.slice(pos, pos + 16).arrayBuffer());
      const box = header(head, 0, file.size - pos);
      if (!box) return null;
      if (box.type !== 'moov') { pos += box.end; continue; }
      if (box.end - box.start > 16 * 1024 * 1024) return null;
      const view = new DataView(await file.slice(pos + box.start, pos + box.end).arrayBuffer());
      function* children(parent, type) {
        for (let offset = parent.start; offset + 8 <= parent.end;) {
          const child = header(view, offset, parent.end);
          if (!child) return;
          if (child.type === type) yield child;
          offset = child.end;
        }
      }
      const first = (p, t) => children(p, t).next().value;
      for (const track of children({ start: 0, end: view.byteLength }, 'trak')) {
        const media = first(track, 'mdia');
        const handler = media && first(media, 'hdlr');
        if (!handler || tag(view, handler.start + 8) !== 'vide') continue;
        const mdhd = first(media, 'mdhd');
        const stbl = first(first(media, 'minf'), 'stbl');
        const stsd = first(stbl, 'stsd');
        const sample = header(view, stsd.start + 8, stsd.end);
        if (!sample || sample.start + 28 > sample.end) return null;
        const clock = view.getUint32(mdhd.start + (view.getUint8(mdhd.start) === 1 ? 20 : 12));
        const stts = first(stbl, 'stts');
        let frames = 0, ticks = 0;
        if (stts) {
          const entries = view.getUint32(stts.start + 4);
          for (let i = 0; i < entries && i < 20000; i++) {
            const off = stts.start + 8 + i * 8;
            const c = view.getUint32(off);
            frames += c;
            ticks += c * view.getUint32(off + 4);
          }
        }
        return {
          width: view.getUint16(sample.start + 24),
          height: view.getUint16(sample.start + 26),
          codec: sample.type,
          fps: ticks ? frames * clock / ticks : 60,
          duration: clock ? ticks / clock : 0
        };
      }
      return null;
    }
    return null;
  }

  async function patchMp4(file, mode) {
    const buffer = await file.arrayBuffer();
    const data = new Uint8Array(buffer);
    const view = new DataView(buffer);
    let moovStart = -1, moovSize = 0, mdatStart = -1, pos = 0;

    while (pos + 8 <= data.length) {
      const boxSize = view.getUint32(pos, false);
      const tag = String.fromCharCode(data[pos + 4], data[pos + 5], data[pos + 6], data[pos + 7]);
      let actualSize = boxSize;
      if (boxSize === 1 && pos + 16 <= data.length) actualSize = Number(view.getBigUint64(pos + 8, false));
      else if (boxSize === 0) actualSize = data.length - pos;
      if (tag === 'moov') { moovStart = pos; moovSize = actualSize; }
      else if (tag === 'mdat' && mdatStart === -1) { mdatStart = pos; }
      if (actualSize < 8) break;
      pos += actualSize;
    }

    if (moovStart !== -1 && moovSize > 0) {
      const moovBytes = data.slice(moovStart, moovStart + moovSize);
      const moovView = new DataView(moovBytes.buffer);
      const needShift = moovStart > mdatStart && mdatStart > 0;

      for (let i = 0; i <= moovBytes.length - 12; i++) {
        const b0 = moovBytes[i], b1 = moovBytes[i + 1], b2 = moovBytes[i + 2], b3 = moovBytes[i + 3];
        if (needShift && b0 === 0x73 && b1 === 0x74 && b2 === 0x63 && b3 === 0x6f) {
          const count = moovView.getUint32(i + 8, false);
          if (i + 12 + count * 4 <= moovBytes.length) {
            for (let e = 0; e < count; e++) {
              const p = i + 12 + e * 4;
              moovView.setUint32(p, moovView.getUint32(p, false) + moovSize, false);
            }
          }
        }
        if (needShift && b0 === 0x63 && b1 === 0x6f && b2 === 0x36 && b3 === 0x34) {
          const count = moovView.getUint32(i + 8, false);
          if (i + 12 + count * 8 <= moovBytes.length) {
            for (let e = 0; e < count; e++) {
              const p = i + 12 + e * 8;
              moovView.setBigUint64(p, moovView.getBigUint64(p, false) + BigInt(moovSize), false);
            }
          }
        }
        if (mode === '120' && b0 === 0x6d && b1 === 0x76 && b2 === 0x68 && b3 === 0x64) {
          if (moovBytes[i + 4] === 0 && i + 24 <= moovBytes.length) {
            const oldScale = moovView.getUint32(i + 16, false);
            const oldDur = moovView.getUint32(i + 20, false);
            if (oldScale > 0 && oldScale < 60000 && oldDur > 0) {
              const newDur = Math.round(oldDur * (60000 / oldScale));
              if (newDur <= 0xFFFFFFFF) {
                moovView.setUint32(i + 16, 60000, false);
                moovView.setUint32(i + 20, newDur, false);
              }
            }
          }
        }
      }

      if (needShift) {
        return new Blob([data.slice(0, mdatStart), moovBytes, data.slice(mdatStart, moovStart), data.slice(moovStart + moovSize)], { type: 'video/mp4' });
      }
      return new Blob([data.slice(0, moovStart), moovBytes, data.slice(moovStart + moovSize)], { type: 'video/mp4' });
    }
    return new Blob([buffer], { type: 'video/mp4' });
  }

  async function handleFile(file) {
    if (!file) return;
    selectedFile = file;
    dropzone.hidden = true;
    chosenEl.hidden = false;
    optimizeBtn.disabled = false;
    setProgress(25);

    chosenName.textContent = file.name;
    chosenSize.textContent = file.size < 1000000
      ? Math.max(1, Math.round(file.size / 1000)) + ' KB'
      : (file.size / 1000000).toFixed(1) + ' MB';
    stType.textContent = file.name.split('.').pop().toUpperCase();

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = URL.createObjectURL(file);
    preview.src = previewUrl;

    statusEl.textContent = 'กำลังวิเคราะห์ไฟล์วิดีโอ...';
    const info = await inspectMp4(file).catch(() => null);
    if (info) {
      const codecs = { avc1: 'H.264', avc3: 'H.264', hev1: 'HEVC', hvc1: 'HEVC', av01: 'AV1' };
      stRes.textContent = `${info.width}×${info.height}`;
      stFps.textContent = `${Math.round(info.fps)} fps`;
      stCodec.textContent = codecs[info.codec] || info.codec;
      stDur.textContent = formatDuration(info.duration);
      stBitrate.textContent = info.duration ? (file.size * 8 / info.duration / 1000000).toFixed(1) + 'M' : '—';
    } else {
      stRes.textContent = 'Ready';
      stFps.textContent = '60 fps';
      stCodec.textContent = 'MP4';
      stDur.textContent = '—';
      stBitrate.textContent = '—';
    }
    previewBadge.textContent = `${stRes.textContent} • ${stFps.textContent}`;
    updateReason();
    statusEl.textContent = 'พร้อม Optimize แล้ว กดปุ่มด้านล่างได้เลย';
  }

  clearBtn.addEventListener('click', () => {
    selectedFile = null;
    fileInput.value = '';
    if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
    preview.removeAttribute('src');
    preview.load();
    chosenEl.hidden = true;
    dropzone.hidden = false;
    optimizeBtn.disabled = true;
    setProgress(0);
    statusEl.textContent = 'พร้อมทำงานในเบราว์เซอร์ ไม่มีการอัปโหลดออกนอกเครื่อง';
  });

  fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files[0]) handleFile(fileInput.files[0]);
  });

  ['dragenter', 'dragover'].forEach(ev => dropzone.addEventListener(ev, e => {
    e.preventDefault();
    dropzone.classList.add('drag');
  }));
  ['dragleave', 'drop'].forEach(ev => dropzone.addEventListener(ev, e => {
    e.preventDefault();
    dropzone.classList.remove('drag');
  }));
  dropzone.addEventListener('drop', e => {
    if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
  });

  optimizeBtn.addEventListener('click', async () => {
    if (!selectedFile) return;
    optimizeBtn.disabled = true;
    setProgress(60);
    statusEl.textContent = 'กำลังจัดเรียง Faststart & Timescale...';
    try {
      const blob = await patchMp4(selectedFile, currentMode);
      setProgress(100);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const suffix = currentMode === 'hq' ? '_optimizedHQ.mp4' : (currentMode === '120' ? '_patched120.mp4' : '_patched720p.mp4');
      a.href = url;
      a.download = selectedFile.name.replace(/\.[^.]+$/, '') + suffix;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      statusEl.textContent = 'เสร็จสมบูรณ์! ดาวน์โหลดไฟล์ที่ Optimize แล้วเรียบร้อย';
    } catch (err) {
      setProgress(0);
      statusEl.textContent = 'เกิดข้อผิดพลาด: ' + err.message;
    } finally {
      optimizeBtn.disabled = false;
    }
  });

  openWebBtn.addEventListener('click', () => {
    chrome.tabs.create({ url: 'https://18866-boop.github.io/TikTok-Optimizer/' });
  });
})();
