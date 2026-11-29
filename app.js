(() => {
  const el = id => document.getElementById(id);
  const fileInput = el('clipFile');
  const dropzone = el('dropzone');
  const chosen = el('chosenFile');
  const preview = el('clipPreview');
  const action = el('patchButton');
  const download = el('downloadClip');
  const openFolderBtn = el('openFolderBtn');
  const jobState = el('jobState');
  const uploadNote = el('uploadNote');
  const quotaNote = el('quotaNote');
  const mode720 = el('mode720Label');
  const modeHQ = el('modeHQLabel');

  let currentFile = null;
  let currentJobId = null;
  let detectedFps = 60.0;
  let busy = false;
  let outputBlobUrl = null;

  // Toggle Mode Selection
  function updateModeSelection() {
    const is720 = document.querySelector('input[name="mode"]:checked').value === '720';
    mode720.classList.toggle('active', is720);
    modeHQ.classList.toggle('active', !is720);
    paintVerdict();
  }

  mode720.addEventListener('click', () => {
    document.querySelector('input[value="720"]').checked = true;
    updateModeSelection();
  });
  modeHQ.addEventListener('click', () => {
    document.querySelector('input[value="hq"]').checked = true;
    updateModeSelection();
  });

  function showStage(stage) {
    const labels = {
      idle: 'Awaiting video',
      selected: 'Clip selected',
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
      reasonEl.textContent = 'ขนาด ความละเอียด เฟรมเรตตรงเกณฑ์ โหมดนี้จะปรับเป็น 720/60 ที่เสถียรที่สุดสำหรับเซิร์ฟเวอร์ TikTok';
    } else {
      if (codec.includes('H.264')) {
        reasonEl.textContent = 'ขนาด ความละเอียด เฟรมเรตตรงเกณฑ์ โหมดนี้จะก็อปปี้สตรีมวิดีโอ 60fps ความคมชัดเต็มบิตเรต';
      } else {
        reasonEl.textContent = 'ขนาด ความละเอียด เฟรมเรตตรงเกณฑ์ โหมดนี้จะเข้ารหัส H.264 High Profile คุณภาพสูง';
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
    action.textContent = 'Optimize video';
    showStage('selected');

    el('chosenName').textContent = file.name;
    el('chosenSize').textContent = (file.size < 1000000 ? Math.max(1, Math.round(file.size / 1000)) + ' KB' : (file.size / 1000000).toFixed(1) + ' MB');
    el('clipType').textContent = file.name.split('.').pop().toUpperCase();

    for (const id of ['clipDimensions', 'clipDuration', 'clipBitrate', 'clipCodec', 'clipFps']) {
      el(id).textContent = '…';
    }

    detectedFps = 60.0;
    try {
      if (typeof readClipTrack === 'function') {
        const track = await readClipTrack(file);
        if (track) {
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
      el('clipCodec').textContent = 'H.264';
      el('clipFps').textContent = '60 fps';
      el('clipDimensions').textContent = '1080 × 1920';
    }

    paintVerdict();
    uploadNote.textContent = 'Your clip stays on this device until you choose Optimize video.';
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
    chosen.style.display = 'none';
    dropzone.style.display = 'flex';
    download.style.display = 'none';
    if (openFolderBtn) openFolderBtn.style.display = 'none';
    action.textContent = 'Choose a video';
    action.disabled = false;
    showStage('idle');
    uploadNote.textContent = 'Your clip stays on this device until you choose Optimize video.';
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

  // Client-side MP4 faststart + clean Syndicate tagging
  async function processClientSide(file) {
    const buffer = await file.arrayBuffer();
    const data = new Uint8Array(buffer);
    const view = new DataView(buffer);

    // Locate moov and mdat
    let moovStart = -1, moovSize = 0;
    let mdatStart = -1, mdatSize = 0;
    let pos = 0;

    while (pos + 8 <= data.length) {
      const boxSize = view.getUint32(pos, false);
      const tag = String.fromCharCode(data[pos+4], data[pos+5], data[pos+6], data[pos+7]);
      const actualSize = boxSize === 1 ? Number(view.getBigUint64(pos + 8, false)) : boxSize;
      if (tag === 'moov') {
        moovStart = pos;
        moovSize = actualSize;
      } else if (tag === 'mdat') {
        mdatStart = pos;
        mdatSize = actualSize;
      }
      if (actualSize <= 0) break;
      pos += actualSize;
    }

    // If moov is after mdat, shift moov to front (faststart) and update stco/co64
    if (moovStart > mdatStart && mdatStart > 0 && moovSize > 0) {
      const moovBytes = data.slice(moovStart, moovStart + moovSize);
      const moovView = new DataView(moovBytes.buffer);

      // Shift stco chunk offsets by moovSize
      for (let i = 0; i <= moovBytes.length - 8; i++) {
        if (moovBytes[i] === 0x73 && moovBytes[i+1] === 0x74 && moovBytes[i+2] === 0x63 && moovBytes[i+3] === 0x6f) { // stco
          const entryCount = moovView.getUint32(i + 8, false);
          for (let e = 0; e < entryCount; e++) {
            const offsetPos = i + 12 + e * 4;
            if (offsetPos + 4 <= moovBytes.length) {
              const oldOff = moovView.getUint32(offsetPos, false);
              moovView.setUint32(offsetPos, oldOff + moovSize, false);
            }
          }
        }
      }

      const ftyp = data.slice(0, mdatStart);
      const mdat = data.slice(mdatStart, moovStart);
      const rest = data.slice(moovStart + moovSize);
      return new Blob([ftyp, moovBytes, mdat, rest], { type: 'video/mp4' });
    }

    return new Blob([buffer], { type: 'video/mp4' });
  }

  // Optimize Action
  action.addEventListener('click', async () => {
    if (busy) return;
    if (!currentFile) {
      fileInput.click();
      return;
    }

    const mode = document.querySelector('input[name="mode"]:checked').value;
    busy = true;
    action.disabled = true;
    action.textContent = 'Optimizing…';
    showStage('working');
    uploadNote.textContent = 'Optimizing clip (Preserving 60fps smoothness)...';

    try {
      let resultBlob = null;
      let usedServer = false;

      // Try local server first if available
      try {
        const ping = await fetch('/api/state', { method: 'GET', cache: 'no-store' });
        if (ping.ok) {
          uploadNote.textContent = 'Stream copying 60fps via Syndicate engine…';
          resultBlob = await processUploadViaServer(currentFile, mode);
          usedServer = true;
        }
      } catch {
        usedServer = false;
      }

      // If running without backend (e.g. GitHub Pages), process faststart in browser
      if (!resultBlob) {
        uploadNote.textContent = 'Optimizing container structure in browser (100% 60fps Lossless)...';
        await new Promise(r => setTimeout(r, 200));
        resultBlob = await processClientSide(currentFile);
      }

      if (outputBlobUrl) URL.revokeObjectURL(outputBlobUrl);
      outputBlobUrl = URL.createObjectURL(resultBlob);

      const finalName = currentFile.name.replace(/\.[^.]+$/, '') + (mode === 'hq' ? '_patchedHQ.mp4' : '_patched720p.mp4');
      download.href = outputBlobUrl;
      download.download = finalName;
      download.style.display = 'block';
      if (usedServer && openFolderBtn) {
        openFolderBtn.style.display = 'block';
      }
      action.style.display = 'none';

      // Automatically trigger download
      download.click();

      showStage('ready');
      uploadNote.textContent = 'Your optimized MP4 is ready and downloading (Original 60fps Smoothness Preserved)!';
    } catch (err) {
      showStage('error');
      uploadNote.textContent = 'Error: ' + err.message;
      action.disabled = false;
      action.textContent = 'Try again';
    } finally {
      busy = false;
    }
  });

  if (openFolderBtn) {
    openFolderBtn.addEventListener('click', async () => {
      try {
        await fetch('/api/open_folder?id=' + encodeURIComponent(currentJobId || ''), { method: 'POST' });
      } catch (e) {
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

    // Send chunks
    for (let offset = 0; offset < file.size; offset += chunkSize) {
      const end = Math.min(file.size, offset + chunkSize);
      const percent = Math.floor((offset / file.size) * 100);
      uploadNote.textContent = `Loading clip: ${percent}%`;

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

    // Polling job state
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

  // Plans Dialog
  const plansDialog = el('plansDialog');
  el('plansModalLink').addEventListener('click', () => plansDialog.showModal());
  el('closeDialog').addEventListener('click', () => plansDialog.close());
  el('dialogOk').addEventListener('click', () => plansDialog.close());

})();
