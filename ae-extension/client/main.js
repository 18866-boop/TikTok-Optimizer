(() => {
  const isCEP = !!(window.__adobe_cep__ && typeof window.__adobe_cep__.evalScript === 'function');
  const nodeReq = isCEP
    ? ((typeof window.cep_node !== 'undefined' && window.cep_node.require)
        ? window.cep_node.require
        : (typeof require === 'function' ? require : null))
    : null;

  const fs = nodeReq ? nodeReq('fs') : null;
  const path = nodeReq ? nodeReq('path') : null;
  const os = nodeReq ? nodeReq('os') : null;
  const { execFile, exec } = nodeReq ? nodeReq('child_process') : { execFile: null, exec: null };

  const el = id => document.getElementById(id);
  const compNameEl = el('compName');
  const compMetaEl = el('compMeta');
  const compBadgeEl = el('compBadge');
  const ffmpegBadgeEl = el('ffmpegBadge');
  const jobBadgeEl = el('jobBadge');
  const dropzone = el('aeDropzone');
  const chosen = el('aeChosen');
  const preview = el('aePreview');
  const safeOverlay = el('safeOverlay');
  const previewBadge = el('previewBadge');
  const progressFill = el('progressFill');
  const aeStatusEl = el('aeStatus');
  const optimizeBtn = el('optimizeBtn');
  const revealBtn = el('revealBtn');
  const renderOptBtn = el('renderOptBtn');
  const lastRenderBtn = el('lastRenderBtn');
  const manualFileInput = el('manualFileInput');
  const atomLogEl = el('atomLog');

  let currentMode = 'hq';
  let ffmpegPath = null;
  let selectedPath = null;
  let selectedFileObj = null;
  let lastOutputFile = null;
  let previewUrl = null;

  const simComp = {
    ok: true,
    name: 'TikTok_Edit_Main',
    width: 1920,
    height: 1080,
    fps: 30,
    duration: 15
  };

  const prepState = { fit: false, guide: false, smooth: false };

  function setProgress(pct) {
    if (progressFill) progressFill.style.width = Math.max(0, Math.min(100, pct)) + '%';
  }

  function setLiquidLabel(btn, newText) {
    if (!btn) return;
    const label = btn.querySelector('.liquid-label');
    if (!label) { btn.textContent = newText; return; }
    if (label.textContent === newText) return;
    btn.classList.add('is-rising', 'is-swapping');
    setTimeout(() => { label.textContent = newText; btn.classList.remove('is-swapping'); }, 200);
    setTimeout(() => { btn.classList.remove('is-rising'); }, 580);
  }

  function setStatus(text, badge = 'Ready') {
    aeStatusEl.textContent = text;
    if (jobBadgeEl) jobBadgeEl.textContent = badge;
  }

  function updatePrepUI() {
    const count = (prepState.fit ? 1 : 0) + (prepState.guide ? 1 : 0) + (prepState.smooth ? 1 : 0);
    el('prepBadge').textContent = `${count} / 3`;
    el('prepBadge').className = count === 3 ? 'ae-pill ok' : 'ae-pill';

    el('prepFitState').textContent = (prepState.fit ? '✓ ' : '○ ') + 'Fit Layer 9:16';
    el('prepFitState').className = 'ae-check-row' + (prepState.fit ? ' done' : '');

    el('prepGuideState').textContent = (prepState.guide ? '✓ ' : '○ ') + 'TikTok UI Safe Guide';
    el('prepGuideState').className = 'ae-check-row' + (prepState.guide ? ' done' : '');

    el('prepSmoothState').textContent = (prepState.smooth ? '✓ ' : '○ ') + 'Motion Blur & Blending';
    el('prepSmoothState').className = 'ae-check-row' + (prepState.smooth ? ' done' : '');

    if (safeOverlay) safeOverlay.hidden = !prepState.guide;
  }

  function switchTab(tabName, notifyParent = true) {
    document.querySelectorAll('.ae-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tabName));
    document.querySelectorAll('.ae-tab-pane').forEach(p => p.classList.toggle('active', p.dataset.pane === tabName));
    if (notifyParent && window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'aeTabChanged', tab: tabName }, '*');
    }
  }

  document.querySelectorAll('.ae-tab').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab, true));
  });

  window.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'switchAeTab' && e.data.tab) {
      switchTab(e.data.tab, false);
    }
  });

  async function createDemoClipFile(compName) {
    const canvas = document.createElement('canvas');
    canvas.width = 360;
    canvas.height = 640;
    const ctx = canvas.getContext('2d');
    const stream = canvas.captureStream ? canvas.captureStream(30) : null;
    if (!stream || typeof MediaRecorder === 'undefined') {
      return new File([new Uint8Array(1024)], `${compName}_demo.mp4`, { type: 'video/mp4' });
    }
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm';
    const recorder = new MediaRecorder(stream, { mimeType: mime });
    const chunks = [];
    recorder.ondataavailable = e => { if (e.data && e.data.size > 0) chunks.push(e.data); };

    let frame = 0;
    const totalFrames = 30;
    recorder.start();
    await new Promise(resolve => {
      const timer = setInterval(() => {
        const t = frame / totalFrames;
        ctx.fillStyle = '#09090b';
        ctx.fillRect(0, 0, 360, 640);

        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(180, 290, 56 + Math.sin(t * Math.PI * 2) * 16, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(180, 290, 86 + Math.cos(t * Math.PI * 2) * 12, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 20px -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('TIKTOK OPTIMIZER', 180, 435);
        ctx.fillStyle = '#a1a1aa';
        ctx.font = '600 13px -apple-system, sans-serif';
        ctx.fillText(`${simComp.width}×${simComp.height} • ${simComp.fps}fps`, 180, 462);

        frame++;
        if (frame >= totalFrames) {
          clearInterval(timer);
          recorder.onstop = resolve;
          recorder.stop();
        }
      }, 33);
    });

    return new File([new Blob(chunks, { type: mime })], `${compName}_demo.mp4`, { type: 'video/mp4' });
  }

  function evalJSX(script) {
    if (isCEP) {
      return new Promise(resolve => window.__adobe_cep__.evalScript(script, res => resolve(res)));
    }
    if (script.startsWith('getActiveCompInfo')) return Promise.resolve(JSON.stringify(simComp));
    if (script.startsWith('createTikTokComp')) {
      simComp.name = 'TikTok_1080x1920_60fps';
      simComp.width = 1080;
      simComp.height = 1920;
      simComp.fps = 60;
      return Promise.resolve(JSON.stringify({ ok: true, name: simComp.name }));
    }
    if (script.startsWith('setActiveComp60fps')) {
      simComp.fps = 60;
      return Promise.resolve('{"ok":true}');
    }
    if (script.startsWith('setActiveComp9x16')) {
      simComp.width = 1080;
      simComp.height = 1920;
      return Promise.resolve('{"ok":true}');
    }
    if (script.startsWith('fitSelectedLayersToFrame')) return Promise.resolve('{"ok":true,"count":1}');
    if (script.startsWith('addTikTokSafeGuide')) return Promise.resolve('{"ok":true}');
    if (script.startsWith('enableSmoothLayers')) return Promise.resolve('{"ok":true,"count":1}');
    return Promise.resolve('{"ok":false}');
  }

  function findFfmpeg() {
    if (!fs || !os) return null;
    for (const p of [path.join(os.homedir(), '.local', 'bin', 'ffmpeg'), '/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg']) {
      try { if (fs.existsSync(p)) return p; } catch {}
    }
    return null;
  }

  function getDownloadsDir() {
    if (!os || !path) return '';
    const d = path.join(os.homedir(), 'Downloads');
    try { fs.mkdirSync(d, { recursive: true }); } catch {}
    return d;
  }

  async function refreshComp() {
    let info = null;
    try { info = JSON.parse(await evalJSX('getActiveCompInfo()')); } catch { info = { ok: false }; }
    if (!info || !info.ok) {
      compNameEl.textContent = 'No Active Comp';
      compMetaEl.textContent = 'เปิด Comp ใน After Effects';
      compBadgeEl.textContent = '—';
      compBadgeEl.className = 'ae-pill';
      return;
    }
    compNameEl.textContent = info.name;
    compMetaEl.textContent = `${info.width}×${info.height} • ${info.fps} fps • ${info.duration}s`;
    const ready = info.height > info.width && info.fps >= 59.9;
    compBadgeEl.textContent = ready ? 'TikTok Ready' : (info.height > info.width ? 'Needs 60fps' : 'Not 9:16');
    compBadgeEl.className = ready ? 'ae-pill ok' : 'ae-pill';
  }

  async function loadFileIntoPreview(filePath, fileObj = null) {
    selectedPath = filePath || null;
    selectedFileObj = fileObj || null;
    dropzone.hidden = true;
    chosen.hidden = false;
    optimizeBtn.disabled = false;
    setProgress(25);

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (fileObj) {
      previewUrl = URL.createObjectURL(fileObj);
      preview.src = previewUrl;
    } else if (fs && filePath) {
      preview.src = 'file://' + encodeURI(filePath);
    }

    el('clipCodec').textContent = 'H.264';
    el('clipFps').textContent = `${simComp.fps} fps`;
    el('clipDimensions').textContent = `${simComp.width}×${simComp.height}`;
    previewBadge.textContent = `${simComp.width}×${simComp.height} • ${simComp.fps}fps`;
    setStatus('พร้อม Optimize — กด Optimize & Save MP4 ได้เลย', 'Clip Ready');
  }

  function patchMp4ArrayBuffer(arrayBuffer, mode) {
    const doFaststart = el('optFaststart') ? el('optFaststart').checked : true;
    const doOffsets = el('optOffsets') ? el('optOffsets').checked : true;
    const doTimescale = (mode === '120') || (el('optTimescale') && el('optTimescale').checked);

    const data = new Uint8Array(arrayBuffer);
    const view = new DataView(arrayBuffer);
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
      const needShift = doFaststart && moovStart > mdatStart && mdatStart > 0;

      for (let i = 0; i <= moovBytes.length - 12; i++) {
        const b0 = moovBytes[i], b1 = moovBytes[i + 1], b2 = moovBytes[i + 2], b3 = moovBytes[i + 3];
        if (needShift && doOffsets && b0 === 0x73 && b1 === 0x74 && b2 === 0x63 && b3 === 0x6f) {
          const count = moovView.getUint32(i + 8, false);
          if (i + 12 + count * 4 <= moovBytes.length) {
            for (let e = 0; e < count; e++) {
              const p = i + 12 + e * 4;
              moovView.setUint32(p, moovView.getUint32(p, false) + moovSize, false);
            }
          }
        }
        if (needShift && doOffsets && b0 === 0x63 && b1 === 0x6f && b2 === 0x36 && b3 === 0x34) {
          const count = moovView.getUint32(i + 8, false);
          if (i + 12 + count * 8 <= moovBytes.length) {
            for (let e = 0; e < count; e++) {
              const p = i + 12 + e * 8;
              moovView.setBigUint64(p, moovView.getBigUint64(p, false) + BigInt(moovSize), false);
            }
          }
        }
        if (doTimescale && b0 === 0x6d && b1 === 0x76 && b2 === 0x68 && b3 === 0x64 && moovBytes[i + 4] === 0 && i + 24 <= moovBytes.length) {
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

      if (needShift) {
        return [data.slice(0, mdatStart), moovBytes, data.slice(mdatStart, moovStart), data.slice(moovStart + moovSize)];
      }
      return [data.slice(0, moovStart), moovBytes, data.slice(moovStart + moovSize)];
    }
    return [data];
  }

  async function optimizeSelected() {
    if (!selectedPath && !selectedFileObj) return;
    optimizeBtn.disabled = true;
    setLiquidLabel(optimizeBtn, 'Optimizing…');
    setProgress(60);
    const suffix = currentMode === 'hq' ? '_optimizedHQ.mp4' : (currentMode === '120' ? '_patched120.mp4' : '_patched720p.mp4');

    try {
      if (!isCEP || !fs || !path || !selectedPath) {
        const buf = await selectedFileObj.arrayBuffer();
        const parts = patchMp4ArrayBuffer(buf, currentMode);
        const url = URL.createObjectURL(new Blob(parts, { type: 'video/mp4' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = selectedFileObj.name.replace(/\.[^.]+$/, '') + suffix;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        setProgress(100);
        setStatus('Optimize เสร็จสมบูรณ์และดาวน์โหลดแล้ว', 'Done');
        return;
      }

      const downloads = getDownloadsDir();
      const base = path.basename(selectedPath, path.extname(selectedPath));
      const outPath = path.join(downloads, base + suffix);

      if (ffmpegPath && execFile) {
        const args = currentMode === '720'
          ? ['-y', '-i', selectedPath, '-vf', 'scale=-2:1280', '-r', '60', '-c:v', 'libx264', '-preset', 'fast', '-crf', '15', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-movflags', '+faststart', outPath]
          : ['-y', '-i', selectedPath, '-c:v', 'libx264', '-preset', 'fast', '-crf', '14', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-movflags', '+faststart', outPath];
        await new Promise((resolve, reject) => execFile(ffmpegPath, args, err => (err ? reject(err) : resolve())));
      } else {
        const raw = fs.readFileSync(selectedPath);
        const parts = patchMp4ArrayBuffer(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), currentMode);
        fs.writeFileSync(outPath, Buffer.concat(parts.map(p => Buffer.from(p))));
      }
      setProgress(100);
      lastOutputFile = outPath;
      setStatus(`บันทึกไฟล์ที่: ${outPath}`, 'Done');
    } catch (err) {
      setProgress(0);
      setStatus('ผิดพลาด: ' + err.message, 'Error');
    } finally {
      optimizeBtn.disabled = false;
      setLiquidLabel(optimizeBtn, 'Optimize & Save MP4');
    }
  }

  // Setup Tab
  el('newCompBtn').addEventListener('click', async () => {
    await evalJSX('createTikTokComp(1080, 1920, 60)');
    await refreshComp();
    setStatus('สร้าง Comp 1080×1920 @ 60fps เรียบร้อย', 'Updated');
  });
  el('set60Btn').addEventListener('click', async () => {
    await evalJSX('setActiveComp60fps()');
    await refreshComp();
    setStatus('ปรับ Active Comp เป็น 60fps แล้ว', 'Updated');
  });
  el('set9x16Btn').addEventListener('click', async () => {
    await evalJSX('setActiveComp9x16()');
    await refreshComp();
    setStatus('ปรับสัดส่วน Comp เป็น 9:16 (1080×1920) แล้ว', 'Updated');
  });
  el('refreshCompBtn').addEventListener('click', async () => {
    await refreshComp();
    setStatus('รีเฟรชข้อมูล Composition แล้ว', 'Ready');
  });

  // Prep Tab
  el('fitLayerBtn').addEventListener('click', async () => {
    const res = JSON.parse(await evalJSX('fitSelectedLayersToFrame()'));
    if (res.ok) {
      prepState.fit = true;
      updatePrepUI();
      setStatus('จัดสเกล Layer ให้พอดีกรอบ 9:16 แล้ว', 'Prepared');
    } else setStatus(res.error || 'Error', 'Note');
  });
  el('safeGuideBtn').addEventListener('click', async () => {
    await evalJSX('addTikTokSafeGuide()');
    prepState.guide = !prepState.guide;
    updatePrepUI();
    setStatus(prepState.guide ? 'เปิดเส้นไกด์ TikTok UI Safe Zone แล้ว' : 'ปิดเส้นไกด์ Safe Zone แล้ว', 'Prepared');
  });
  el('smoothLayerBtn').addEventListener('click', async () => {
    const res = JSON.parse(await evalJSX('enableSmoothLayers()'));
    if (res.ok) {
      prepState.smooth = true;
      updatePrepUI();
      setStatus('เปิด Motion Blur + Pixel Motion Frame Blending แล้ว', 'Prepared');
    } else setStatus(res.error || 'Error', 'Note');
  });

  // Optimize Tab
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentMode = btn.dataset.mode;
      if (el('optTimescale')) el('optTimescale').checked = currentMode === '120';
    });
  });

  el('clearFileBtn').addEventListener('click', () => {
    selectedPath = null;
    selectedFileObj = null;
    if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
    preview.removeAttribute('src');
    preview.load();
    chosen.hidden = true;
    dropzone.hidden = false;
    optimizeBtn.disabled = true;
    setProgress(0);
    setStatus('ลบคลิปแล้ว — เลือกไฟล์ใหม่ได้เลย', 'Ready');
  });

  manualFileInput.addEventListener('change', () => {
    const f = manualFileInput.files && manualFileInput.files[0];
    if (f) loadFileIntoPreview(f.path || null, f);
    manualFileInput.value = '';
  });

  renderOptBtn.addEventListener('click', async () => {
    renderOptBtn.disabled = true;
    setProgress(35);
    setStatus(isCEP ? 'กำลัง Render จาก After Effects…' : 'กำลังสร้าง Demo Render (9:16)…', 'Rendering');
    try {
      if (!isCEP) {
        const demoFile = await createDemoClipFile(simComp.name);
        await loadFileIntoPreview(null, demoFile);
        preview.loop = true;
        preview.play().catch(() => {});
        return;
      }
      const res = JSON.parse(await evalJSX(`queueActiveCompAndRender("${getDownloadsDir().replace(/\\/g, '/')}")`));
      if (!res.ok) throw new Error(res.error || 'Render failed');
      await loadFileIntoPreview(res.file);
      await optimizeSelected();
    } catch (err) {
      setProgress(0);
      setStatus(err.message, 'Error');
    } finally {
      renderOptBtn.disabled = false;
    }
  });

  lastRenderBtn.addEventListener('click', async () => {
    if (!isCEP) {
      const demoFile = await createDemoClipFile(simComp.name);
      await loadFileIntoPreview(null, demoFile);
      preview.loop = true;
      preview.play().catch(() => {});
      return;
    }
    const res = JSON.parse(await evalJSX('getLastRenderedFile()'));
    if (res.ok) await loadFileIntoPreview(res.file);
    else setStatus(res.error, 'Note');
  });

  optimizeBtn.addEventListener('click', optimizeSelected);

  // Export Tab
  el('inspectAtomsBtn').addEventListener('click', async () => {
    if (!selectedFileObj && !selectedPath) {
      atomLogEl.textContent = 'โครงสร้างมาตรฐานที่ต้องการ:\n[ftyp] → [moov] (Faststart) → [mdat]';
      return;
    }
    try {
      const buf = selectedFileObj
        ? await selectedFileObj.slice(0, 1024 * 1024).arrayBuffer()
        : fs.readFileSync(selectedPath).buffer;
      const data = new Uint8Array(buf);
      const view = new DataView(buf);
      const boxes = [];
      let pos = 0;
      while (pos + 8 <= data.length && boxes.length < 10) {
        const size = view.getUint32(pos, false);
        const tag = String.fromCharCode(data[pos + 4], data[pos + 5], data[pos + 6], data[pos + 7]);
        if (size < 8) break;
        boxes.push(`${tag} (${(size / 1024).toFixed(1)} KB)`);
        pos += size;
      }
      atomLogEl.textContent = boxes.length ? boxes.join(' → ') : 'WebM/Stream Container (Ready)';
    } catch {
      atomLogEl.textContent = 'ไม่สามารถอ่าน Atom ของไฟล์นี้ได้';
    }
  });

  revealBtn.addEventListener('click', () => {
    if (!isCEP || !exec) {
      setStatus('ใน After Effects จริง ปุ่มนี้จะเปิดโฟลเดอร์ Downloads', 'Demo');
      return;
    }
    const target = lastOutputFile || getDownloadsDir();
    if (process.platform === 'darwin') exec(`open "${target}"`);
    else if (process.platform === 'win32') exec(`explorer.exe "${target}"`);
  });

  ffmpegPath = findFfmpeg();
  ffmpegBadgeEl.textContent = isCEP ? (ffmpegPath ? 'FFmpeg Ready' : 'CEP Panel') : 'Interactive Demo';
  el('footerMode').textContent = isCEP ? 'TikTok Optimizer • AE CEP' : 'TikTok Optimizer • Interactive Demo';
  updatePrepUI();
  refreshComp();
})();
