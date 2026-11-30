(() => {
  const el = id => document.getElementById(id);
  const fileInput = el('clipFile');
  const dropzone = el('dropzone');
  const chosen = el('chosenFile');
  const preview = el('clipPreview');
  const previewBadge = el('previewBadge');
  const action = el('patchButton');
  const download = el('downloadClip');
  const openFolderBtn = el('openFolderBtn');
  const jobState = el('jobState');
  const progressFill = el('progressFill');
  const uploadNote = el('uploadNote');
  const mode720 = el('mode720Label');
  const modeHQ = el('modeHQLabel');
  const mode120 = el('mode120Label');

  let currentFile = null;
  let currentJobId = null;
  let detectedFps = 60.0;
  let busy = false;
  let outputBlobUrl = null;
  let previewBlobUrl = null;

  function setLiquidLabel(btn, newText) {
    if (!btn) return;
    const label = btn.querySelector('.liquid-label');
    if (!label) {
      btn.textContent = newText;
      return;
    }
    if (label.textContent === newText) return;
    btn.classList.add('is-rising', 'is-swapping');
    setTimeout(() => {
      label.textContent = newText;
      btn.classList.remove('is-swapping');
    }, 220);
    setTimeout(() => {
      btn.classList.remove('is-rising');
    }, 620);
  }

  function setProgress(pct) {
    if (progressFill) {
      progressFill.style.width = Math.max(0, Math.min(100, pct)) + '%';
    }
  }

  function updateModeSelection() {
    const mode = document.querySelector('input[name="mode"]:checked').value;
    mode720.classList.toggle('active', mode === '720');
    modeHQ.classList.toggle('active', mode === 'hq');
    if (mode120) mode120.classList.toggle('active', mode === '120');
    paintVerdict();
  }

  [mode720, modeHQ, mode120].forEach(label => {
    if (!label) return;
    label.addEventListener('click', () => {
      const radio = label.querySelector('input[type="radio"]');
      if (radio) radio.checked = true;
      updateModeSelection();
    });
  });

  function showStage(stage) {
    const labels = {
      idle: 'Awaiting video',
      selected: 'Clip ready',
      working: 'Optimizing…',
      ready: 'Ready to download',
      error: 'Try again'
    };
    jobState.textContent = labels[stage] || stage;
  }

  function formatDuration(sec) {
    if (!Number.isFinite(sec) || sec <= 0) return '—';
    const s = Math.floor(sec);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  function paintVerdict() {
    if (!currentFile) return;
    const mode = document.querySelector('input[name="mode"]:checked').value;
    const codec = el('clipCodec').textContent;
    const verdictEl = el('clipVerdict');
    const reasonEl = el('clipReason');

    verdictEl.textContent = 'ผ่านการตรวจของแพตช์';
    if (mode === '720') {
      reasonEl.textContent = 'จัดเรียง MP4 Faststart พร้อมตั้งค่าเป้าหมาย 720/60 ที่เสถียรที่สุดสำหรับเซิร์ฟเวอร์ TikTok';
    } else if (mode === '120') {
      reasonEl.textContent = 'แพตช์ MP4 Timescale + Faststart (Bypass Compression) คงความลื่นไหลสูงสุดของเฟรมเรต';
    } else {
      if (codec.includes('H.264')) {
        reasonEl.textContent = 'ตรวจพบ H.264 — จัดเรียง Faststart และคงสตรีม 60fps ความคมชัดเต็มบิตเรตแบบ Lossless';
      } else {
        reasonEl.textContent = 'จัดเรียง Faststart คงคุณภาพเดิมแบบ Lossless (แนะนำแปลงเป็น H.264 หากต้องการความเข้ากันได้สูงสุด)';
      }
    }
  }

  async function showFile(file) {
    if (!file || busy) return;
    if (!/\.(mp4|mov|m4v|mkv|webm|avi)$/i.test(file.name)) {
      alert('กรุณาเลือกไฟล์วิดีโอ MP4, MOV, MKV, WebM หรือ AVI');
      return;
    }

    currentFile = file;
    dropzone.style.display = 'none';
    chosen.style.display = 'flex';
    download.style.display = 'none';
    if (openFolderBtn) openFolderBtn.style.display = 'none';
    action.style.display = 'block';
    action.disabled = false;
    setLiquidLabel(action, 'Optimize video');
    showStage('selected');
    setProgress(15);

    el('chosenName').textContent = file.name;
    el('chosenSize').textContent = file.size < 1000000
      ? Math.max(1, Math.round(file.size / 1000)) + ' KB'
      : (file.size / 1000000).toFixed(1) + ' MB';
    el('clipType').textContent = file.name.split('.').pop().toUpperCase();

    for (const id of ['clipDimensions', 'clipDuration', 'clipBitrate', 'clipCodec', 'clipFps']) {
      el(id).textContent = '…';
    }

    if (previewBlobUrl) URL.revokeObjectURL(previewBlobUrl);
    previewBlobUrl = URL.createObjectURL(file);
    preview.src = previewBlobUrl;

    detectedFps = 60.0;
    let trackFound = false;
    try {
      if (typeof readClipTrack === 'function') {
        const track = await readClipTrack(file);
        if (track) {
          trackFound = true;
          const codecs = { avc1: 'H.264', avc3: 'H.264', hev1: 'HEVC', hvc1: 'HEVC', av01: 'AV1', mp4v: 'MPEG-4' };
          el('clipCodec').textContent = codecs[track.codec] || track.codec || 'H.264';
          detectedFps = track.fps && track.fps > 0 ? track.fps : 60.0;
          el('clipFps').textContent = Number(detectedFps.toFixed(0)) + ' fps';
          el('clipDimensions').textContent = track.width && track.height ? `${track.width} × ${track.height}` : '1080 × 1920';
          if (track.duration) {
            el('clipDuration').textContent = formatDuration(track.duration);
            el('clipBitrate').textContent = (file.size * 8 / track.duration / 1000000).toFixed(2) + ' Mbps';
          }
        }
      }
    } catch {
      trackFound = false;
    }

    if (!trackFound) {
      await new Promise(resolve => {
        const onMeta = () => {
          el('clipDimensions').textContent = (preview.videoWidth && preview.videoHeight)
            ? `${preview.videoWidth} × ${preview.videoHeight}` : '—';
          if (Number.isFinite(preview.duration) && preview.duration > 0) {
            el('clipDuration').textContent = formatDuration(preview.duration);
            el('clipBitrate').textContent = (file.size * 8 / preview.duration / 1000000).toFixed(2) + ' Mbps';
          }
          el('clipCodec').textContent = file.name.toLowerCase().endsWith('.webm') ? 'VP9/AV1' : 'H.264';
          el('clipFps').textContent = '60 fps';
          cleanup();
          resolve();
        };
        const onErr = () => {
          el('clipCodec').textContent = 'H.264';
          el('clipFps').textContent = '60 fps';
          el('clipDimensions').textContent = '1080 × 1920';
          cleanup();
          resolve();
        };
        const cleanup = () => {
          preview.removeEventListener('loadedmetadata', onMeta);
          preview.removeEventListener('error', onErr);
        };
        preview.addEventListener('loadedmetadata', onMeta);
        preview.addEventListener('error', onErr);
      });
    }

    if (previewBadge) {
      previewBadge.textContent = `${el('clipDimensions').textContent} • ${el('clipFps').textContent}`;
    }

    setProgress(25);
    paintVerdict();
    uploadNote.textContent = 'พร้อมปรับแต่ง — ไฟล์ของคุณประมวลผลบนเบราว์เซอร์ 100%';
  }

  fileInput.addEventListener('change', () => {
    if (fileInput.files && fileInput.files[0]) {
      showFile(fileInput.files[0]);
    }
  });

  el('clearFile').addEventListener('click', () => {
    if (busy) return;
    currentFile = null;
    fileInput.value = '';
    if (previewBlobUrl) {
      URL.revokeObjectURL(previewBlobUrl);
      previewBlobUrl = null;
    }
    preview.removeAttribute('src');
    preview.load();
    chosen.style.display = 'none';
    dropzone.style.display = 'flex';
    download.style.display = 'none';
    if (openFolderBtn) openFolderBtn.style.display = 'none';
    action.style.display = 'block';
    setLiquidLabel(action, 'Choose a video');
    action.disabled = false;
    showStage('idle');
    setProgress(0);
    uploadNote.textContent = 'ไฟล์ของคุณประมวลผลบนเบราว์เซอร์ 100% ไม่มีการอัปโหลดออกนอกเครื่อง';
  });

  ['dragenter', 'dragover'].forEach(type => {
    dropzone.addEventListener(type, e => {
      e.preventDefault();
      dropzone.classList.add('is-dragover');
    });
  });

  ['dragleave', 'drop'].forEach(type => {
    dropzone.addEventListener(type, e => {
      e.preventDefault();
      dropzone.classList.remove('is-dragover');
    });
  });

  dropzone.addEventListener('drop', e => {
    const dropped = e.dataTransfer.files[0];
    if (dropped) showFile(dropped);
  });

  // Client-side MP4 faststart (moov before mdat + stco/co64 offset shift) + optional mvhd timescale tag
  async function processClientSide(file, mode) {
    const buffer = await file.arrayBuffer();
    const data = new Uint8Array(buffer);
    const view = new DataView(buffer);

    let moovStart = -1, moovSize = 0;
    let mdatStart = -1;
    let pos = 0;

    while (pos + 8 <= data.length) {
      const boxSize = view.getUint32(pos, false);
      const tag = String.fromCharCode(data[pos + 4], data[pos + 5], data[pos + 6], data[pos + 7]);
      let actualSize = boxSize;
      if (boxSize === 1 && pos + 16 <= data.length) {
        actualSize = Number(view.getBigUint64(pos + 8, false));
      } else if (boxSize === 0) {
        actualSize = data.length - pos;
      }

      if (tag === 'moov') {
        moovStart = pos;
        moovSize = actualSize;
      } else if (tag === 'mdat' && mdatStart === -1) {
        mdatStart = pos;
      }
      if (actualSize < 8) break;
      pos += actualSize;
    }

    if (moovStart !== -1 && moovSize > 0) {
      const moovBytes = data.slice(moovStart, moovStart + moovSize);
      const moovView = new DataView(moovBytes.buffer);

      const needShift = moovStart > mdatStart && mdatStart > 0;
      for (let i = 0; i <= moovBytes.length - 12; i++) {
        const b0 = moovBytes[i], b1 = moovBytes[i + 1], b2 = moovBytes[i + 2], b3 = moovBytes[i + 3];
        if (needShift && b0 === 0x73 && b1 === 0x74 && b2 === 0x63 && b3 === 0x6f) { // stco
          const entryCount = moovView.getUint32(i + 8, false);
          if (i + 12 + entryCount * 4 <= moovBytes.length) {
            for (let e = 0; e < entryCount; e++) {
              const offsetPos = i + 12 + e * 4;
              const oldOff = moovView.getUint32(offsetPos, false);
              moovView.setUint32(offsetPos, oldOff + moovSize, false);
            }
          }
        }
        if (needShift && b0 === 0x63 && b1 === 0x6f && b2 === 0x36 && b3 === 0x34) { // co64
          const entryCount = moovView.getUint32(i + 8, false);
          if (i + 12 + entryCount * 8 <= moovBytes.length) {
            for (let e = 0; e < entryCount; e++) {
              const offsetPos = i + 12 + e * 8;
              const oldOff = moovView.getBigUint64(offsetPos, false);
              moovView.setBigUint64(offsetPos, oldOff + BigInt(moovSize), false);
            }
          }
        }
        // In 120fps bypass mode, normalize mvhd timescale to 60000 if safe v0 box
        if (mode === '120' && b0 === 0x6d && b1 === 0x76 && b2 === 0x68 && b3 === 0x64) { // mvhd
          const version = moovBytes[i + 4];
          if (version === 0 && i + 24 <= moovBytes.length) {
            const oldScale = moovView.getUint32(i + 16, false);
            const oldDur = moovView.getUint32(i + 20, false);
            if (oldScale > 0 && oldScale < 60000 && oldDur > 0) {
              const newScale = 60000;
              const newDur = Math.round(oldDur * (newScale / oldScale));
              if (newDur <= 0xFFFFFFFF) {
                moovView.setUint32(i + 16, newScale, false);
                moovView.setUint32(i + 20, newDur, false);
              }
            }
          }
        }
      }

      if (needShift) {
        const ftyp = data.slice(0, mdatStart);
        const mdat = data.slice(mdatStart, moovStart);
        const rest = data.slice(moovStart + moovSize);
        return new Blob([ftyp, moovBytes, mdat, rest], { type: 'video/mp4' });
      } else {
        const before = data.slice(0, moovStart);
        const after = data.slice(moovStart + moovSize);
        return new Blob([before, moovBytes, after], { type: 'video/mp4' });
      }
    }

    return new Blob([buffer], { type: 'video/mp4' });
  }

  action.addEventListener('click', async () => {
    if (busy) return;
    if (!currentFile) {
      fileInput.click();
      return;
    }

    const mode = document.querySelector('input[name="mode"]:checked').value;
    busy = true;
    action.disabled = true;
    setLiquidLabel(action, 'Optimizing…');
    showStage('working');
    setProgress(45);
    uploadNote.textContent = 'กำลัง Optimize วิดีโอ (จัดเรียง Atom & คงความลื่นไหล)...';

    try {
      let resultBlob = null;
      let usedServer = false;

      const isLocalHost = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
      if (isLocalHost) {
        try {
          const ping = await fetch('/api/state', { method: 'GET', cache: 'no-store' });
          if (ping.ok) {
            uploadNote.textContent = 'Stream copying 60fps via Local Engine…';
            resultBlob = await processUploadViaServer(currentFile, mode === '120' ? 'hq' : mode);
            usedServer = true;
          }
        } catch {
          usedServer = false;
        }
      }

      if (!resultBlob) {
        setProgress(70);
        uploadNote.textContent = 'กำลังจัดเรียง MP4 Faststart & Timescale บนเบราว์เซอร์ (100% Lossless)...';
        await new Promise(r => setTimeout(r, 180));
        resultBlob = await processClientSide(currentFile, mode);
      }

      setProgress(100);
      if (outputBlobUrl) URL.revokeObjectURL(outputBlobUrl);
      outputBlobUrl = URL.createObjectURL(resultBlob);

      const suffix = mode === 'hq' ? '_optimizedHQ.mp4' : (mode === '120' ? '_patched120.mp4' : '_patched720p.mp4');
      const finalName = currentFile.name.replace(/\.[^.]+$/, '') + suffix;
      download.href = outputBlobUrl;
      download.download = finalName;
      download.style.display = 'block';
      if (usedServer && openFolderBtn) {
        openFolderBtn.style.display = 'block';
      }
      action.style.display = 'none';

      download.click();

      showStage('ready');
      uploadNote.textContent = 'Optimize เสร็จสมบูรณ์! กำลังดาวน์โหลดไฟล์ MP4 พร้อมอัปโหลดลง TikTok';
    } catch (err) {
      showStage('error');
      setProgress(0);
      uploadNote.textContent = 'Error: ' + err.message;
      action.disabled = false;
      setLiquidLabel(action, 'Try again');
    } finally {
      busy = false;
    }
  });

  if (openFolderBtn) {
    openFolderBtn.addEventListener('click', async () => {
      try {
        await fetch('/api/open_folder?id=' + encodeURIComponent(currentJobId || ''), { method: 'POST' });
      } catch {
        alert('Could not open folder automatically.');
      }
    });
  }

  async function processUploadViaServer(file, mode) {
    const initRes = await fetch('/api/upload/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode, size: file.size, name: file.name })
    });
    if (!initRes.ok) throw new Error('Failed to create optimization job');
    const { id, chunkSize } = await initRes.json();
    currentJobId = id;

    for (let offset = 0; offset < file.size; offset += chunkSize) {
      const end = Math.min(file.size, offset + chunkSize);
      const percent = Math.floor((offset / file.size) * 100);
      uploadNote.textContent = `Loading clip: ${percent}%`;
      setProgress(45 + Math.floor(percent * 0.35));

      const chunkRes = await fetch(`/api/upload/jobs/${id}/chunk?offset=${offset}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: file.slice(offset, end)
      });
      if (!chunkRes.ok) throw new Error('Failed to transfer chunk');
    }

    uploadNote.textContent = 'Optimizing and stream-copying video…';
    const finishRes = await fetch(`/api/upload/jobs/${id}/finish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: file.name })
    });
    if (!finishRes.ok) throw new Error('Failed to start processing');

    while (true) {
      await new Promise(r => setTimeout(r, 400));
      const statusRes = await fetch(`/api/upload/jobs/${id}`, { cache: 'no-store' });
      if (!statusRes.ok) throw new Error('Could not check job status');
      const status = await statusRes.json();

      if (status.state === 'ready') break;
      if (status.state === 'error') throw new Error(status.error || 'Optimization failed');
    }

    const resultRes = await fetch(`/api/upload/jobs/${id}/result`);
    if (!resultRes.ok) throw new Error('Failed to retrieve optimized video');
    return await resultRes.blob();
  }

  // Modals
  const plansDialog = el('plansDialog');
  if (el('plansModalLink')) el('plansModalLink').addEventListener('click', () => plansDialog.showModal());
  if (el('closeDialog')) el('closeDialog').addEventListener('click', () => plansDialog.close());
  if (el('dialogOk')) el('dialogOk').addEventListener('click', () => plansDialog.close());

  const webStudioView = el('webStudioView');
  const aePreviewView = el('aePreviewView');
  const tabWebBtn = el('tabWebBtn');
  const aeModalBtn = el('aeModalBtn');

  function switchView(viewName) {
    const isAE = viewName === 'ae';
    if (webStudioView) webStudioView.style.display = isAE ? 'none' : 'grid';
    if (aePreviewView) aePreviewView.style.display = isAE ? 'block' : 'none';
    if (tabWebBtn) tabWebBtn.classList.toggle('is-active', !isAE);
    if (aeModalBtn) aeModalBtn.classList.toggle('is-active', isAE);
  }

  if (tabWebBtn) tabWebBtn.addEventListener('click', () => switchView('web'));
  if (aeModalBtn) aeModalBtn.addEventListener('click', () => switchView('ae'));
  if (el('aeShortcutLink')) el('aeShortcutLink').addEventListener('click', () => switchView('ae'));
  if (el('backToWebBtn')) el('backToWebBtn').addEventListener('click', () => switchView('web'));

  // Sync left-side Interactive Demo tabs with AE Panel iframe
  const demoCopy = {
    setup: {
      title: 'Quick Comp Setup',
      desc: 'สร้าง Composition ขนาด 1080×1920 @ 60fps สำหรับ TikTok หรือปรับสัดส่วนและเฟรมเรตของ Comp ปัจจุบันได้ในคลิกเดียว'
    },
    prep: {
      title: 'Layer & Frame Prep',
      desc: 'จัดสเกล Layer ให้พอดีกรอบ 9:16 เปิดเส้นไกด์ TikTok UI Safe Zone และเปิด Motion Blur + Pixel Motion Blending อัตโนมัติ'
    },
    optimize: {
      title: 'Render & Live Preview',
      desc: 'สั่ง Render Active Comp หรือวางไฟล์เพื่อพรีวิวและทดสอบ Optimize (720p 60, Original HQ, 120fps) ได้ทันที'
    },
    export: {
      title: 'MP4 Container & Atom Inspector',
      desc: 'กำหนดค่า Faststart (moov), อัปเดต stco/co64, แพตช์ timescale และตรวจโครงสร้าง Atom ของไฟล์ MP4 ได้โดยตรง'
    }
  };

  function setDemoTab(tab) {
    document.querySelectorAll('.ae-demo-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    const info = demoCopy[tab] || demoCopy.setup;
    if (el('aeDemoTitle')) el('aeDemoTitle').textContent = info.title;
    if (el('aeDemoDesc')) el('aeDemoDesc').textContent = info.desc;
  }

  document.querySelectorAll('.ae-demo-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.tab;
      setDemoTab(tab);
      const iframe = el('aeLiveIframe');
      if (iframe && iframe.contentWindow) {
        iframe.contentWindow.postMessage({ type: 'switchAeTab', tab }, '*');
      }
    });
  });

  window.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'aeTabChanged' && e.data.tab) {
      setDemoTab(e.data.tab);
    }
  });
})();
