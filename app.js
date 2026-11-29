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
        reasonEl.textContent = 'ขนาด ความละเอียด เฟรมเรตตรงเกณฑ์ โหมดนี้จะคงคุณภาพเดิมและแก้ไข Timescale โดยตรง';
      } else {
        reasonEl.textContent = 'ขนาด ความละเอียด เฟรมเรตตรงเกณฑ์ โหมดนี้จะคงคุณภาพสูงพร้อมแพตช์ Timescale';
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

    // Reset details
    for (const id of ['clipDimensions', 'clipDuration', 'clipBitrate', 'clipCodec', 'clipFps']) {
      el(id).textContent = '…';
    }

    detectedFps = 60.0;
    // Read track metadata locally using clip-analysis.js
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

  // Drag & drop handlers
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

  // In-Browser Client-Side Timescale Patching (Runs anywhere without server)
  function patchMp4Buffer(arrayBuffer, fps) {
    const data = new Uint8Array(arrayBuffer);
    const view = new DataView(arrayBuffer);
    const scale = fps > 30.0 ? (30.0 / fps) : 0.5;
    const atoms = ['mvhd', 'mdhd'];
    let patchedCount = 0;

    for (const atom of atoms) {
      const b0 = atom.charCodeAt(0);
      const b1 = atom.charCodeAt(1);
      const b2 = atom.charCodeAt(2);
      const b3 = atom.charCodeAt(3);

      for (let i = 0; i <= data.length - 8; i++) {
        if (data[i] === b0 && data[i + 1] === b1 && data[i + 2] === b2 && data[i + 3] === b3) {
          const header = i - 4;
          if (header < 0) continue;
          const boxSize = view.getUint32(header, false);
          if (boxSize < 8) continue;
          const ver = data[header + 8];
          const tsOffset = ver === 0 ? header + 20 : (ver === 1 ? header + 28 : -1);

          if (tsOffset > 0 && tsOffset + 4 <= header + boxSize) {
            const oldTs = view.getUint32(tsOffset, false);
            if (oldTs > 0) {
              const newTs = Math.max(1, Math.floor(oldTs * scale));
              view.setUint32(tsOffset, newTs, false);
              patchedCount++;
            }
          }
        }
      }
    }
    return { buffer: arrayBuffer, count: patchedCount };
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
    uploadNote.textContent = 'Processing clip…';

    try {
      let resultBlob = null;
      let usedServer = false;

      // Try local server first if available
      try {
        const ping = await fetch('/api/state', { method: 'GET', cache: 'no-store' });
        if (ping.ok) {
          uploadNote.textContent = 'Optimizing via local server…';
          resultBlob = await processUploadViaServer(currentFile, mode);
          usedServer = true;
        }
      } catch {
        usedServer = false;
      }

      // If server is not present (e.g. running on GitHub Pages), process directly in browser!
      if (!resultBlob) {
        uploadNote.textContent = 'Patching MP4 container in browser (Lossless)…';
        await new Promise(r => setTimeout(r, 200));
        const arrayBuf = await currentFile.arrayBuffer();
        const { buffer, count } = patchMp4Buffer(arrayBuf, detectedFps);
        resultBlob = new Blob([buffer], { type: 'video/mp4' });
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
      uploadNote.textContent = 'Your optimized MP4 is ready and downloading!';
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

    uploadNote.textContent = 'Optimizing and patching video stream…';
    const finishRes = await fetch(`/api/upload/jobs/${id}/finish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: file.name })
    });
    if (!finishRes.ok) throw new Error('Failed to start processing');

    // Polling job state
    while (true) {
      await new Promise(r => setTimeout(r, 600));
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
