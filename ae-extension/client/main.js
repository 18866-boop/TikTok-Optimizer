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
  const dropzone = el('aeDropzone');
  const chosen = el('aeChosen');
  const preview = el('aePreview');
  const previewBadge = el('previewBadge');
  const progressFill = el('progressFill');
  const aeStatusEl = el('aeStatus');
  const optimizeBtn = el('optimizeBtn');
  const revealBtn = el('revealBtn');
  const renderOptBtn = el('renderOptBtn');
  const lastRenderBtn = el('lastRenderBtn');
  const manualFileInput = el('manualFileInput');

  let currentMode = 'hq';
  let ffmpegPath = null;
  let selectedPath = null;
  let selectedFileObj = null;
  let lastOutputFile = null;
  let previewUrl = null;

  const simComp = {
    ok: true,
    name: 'TikTok_Edit_Main',
    width: 1080,
    height: 1920,
    fps: 30,
    duration: 15
  };

  function setProgress(pct) {
    if (progressFill) progressFill.style.width = Math.max(0, Math.min(100, pct)) + '%';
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
        const grad = ctx.createLinearGradient(0, 0, 360, 640);
        grad.addColorStop(0, '#070912');
        grad.addColorStop(0.5, '#0c1c2c');
        grad.addColorStop(1, '#1a0918');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 360, 640);

        ctx.strokeStyle = '#00f2ea';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(180, 300, 60 + Math.sin(t * Math.PI * 2) * 18, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = '#ff0050';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(180, 300, 88 + Math.cos(t * Math.PI * 2) * 14, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 22px -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('TikTok Optimizer', 180, 440);
        ctx.fillStyle = '#00f2ea';
        ctx.font = 'bold 14px -apple-system, sans-serif';
        ctx.fillText(`${simComp.width}×${simComp.height} • ${simComp.fps}fps`, 180, 470);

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
      return Promise.resolve('{"ok":true,"fps":60}');
    }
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
    aeStatusEl.textContent = 'พร้อม Optimize — กด Optimize & Save MP4 ได้เลย';
  }

  function patchMp4ArrayBuffer(arrayBuffer, mode) {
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
        if (mode === '120' && b0 === 0x6d && b1 === 0x76 && b2 === 0x68 && b3 === 0x64 && moovBytes[i + 4] === 0 && i + 24 <= moovBytes.length) {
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
        aeStatusEl.textContent = 'Demo: Optimize เสร็จสมบูรณ์และดาวน์โหลดแล้ว!';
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
      aeStatusEl.textContent = `เสร็จสมบูรณ์! บันทึกที่: ${outPath}`;
    } catch (err) {
      setProgress(0);
      aeStatusEl.textContent = 'ผิดพลาด: ' + err.message;
    } finally {
      optimizeBtn.disabled = false;
    }
  }

  // Event listeners
  el('newCompBtn').addEventListener('click', async () => {
    await evalJSX('createTikTokComp(1080, 1920, 60)');
    await refreshComp();
    aeStatusEl.textContent = 'สร้าง Comp 1080×1920 60fps เรียบร้อย';
  });
  el('set60Btn').addEventListener('click', async () => {
    await evalJSX('setActiveComp60fps()');
    await refreshComp();
    aeStatusEl.textContent = 'ตั้งค่า Active Comp เป็น 60fps แล้ว';
  });
  el('refreshCompBtn').addEventListener('click', refreshComp);

  el('autoTwixtorBtn').addEventListener('click', () => {
    aeStatusEl.textContent = 'Demo: ตั้งค่า Motion Smoothness 60fps ให้เลเยอร์ที่เลือกแล้ว';
  });
  el('runScriptBtn').addEventListener('click', () => {
    const acc = el('motionAcc').value;
    aeStatusEl.textContent = `Demo: สแกนและลบเฟรมซ้ำ (Accuracy: ${acc}) เสร็จสิ้น`;
  });
  el('cancelScriptBtn').addEventListener('click', () => {
    aeStatusEl.textContent = 'ยกเลิกการทำงานสคริปต์แล้ว';
  });

  document.querySelectorAll('.ae-preset-item').forEach(btn => {
    btn.addEventListener('click', () => {
      aeStatusEl.textContent = `Demo: ใช้งานพรีเซ็ต "${btn.dataset.preset}" เรียบร้อย`;
    });
  });

  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentMode = btn.dataset.mode;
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
  });

  manualFileInput.addEventListener('change', () => {
    const f = manualFileInput.files && manualFileInput.files[0];
    if (f) loadFileIntoPreview(f.path || null, f);
    manualFileInput.value = '';
  });

  renderOptBtn.addEventListener('click', async () => {
    renderOptBtn.disabled = true;
    setProgress(35);
    aeStatusEl.textContent = isCEP ? 'กำลัง Render จาก After Effects…' : 'Demo: กำลัง Render คลิป 9:16…';
    try {
      if (!isCEP) {
        const demoFile = await createDemoClipFile(simComp.name);
        await loadFileIntoPreview(null, demoFile);
        preview.loop = true;
        preview.play().catch(() => {});
        aeStatusEl.textContent = 'Demo Render เสร็จแล้ว! กด Optimize & Save MP4 ได้เลย';
        return;
      }
      const res = JSON.parse(await evalJSX(`queueActiveCompAndRender("${getDownloadsDir().replace(/\\/g, '/')}")`));
      if (!res.ok) throw new Error(res.error || 'Render failed');
      await loadFileIntoPreview(res.file);
      await optimizeSelected();
    } catch (err) {
      setProgress(0);
      aeStatusEl.textContent = err.message;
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
    else aeStatusEl.textContent = res.error;
  });

  optimizeBtn.addEventListener('click', optimizeSelected);
  revealBtn.addEventListener('click', () => {
    if (!exec) return;
    const target = lastOutputFile || getDownloadsDir();
    if (process.platform === 'darwin') exec(`open "${target}"`);
    else if (process.platform === 'win32') exec(`explorer.exe "${target}"`);
  });

  ffmpegPath = findFfmpeg();
  ffmpegBadgeEl.textContent = isCEP ? (ffmpegPath ? 'FFmpeg Ready' : 'CEP Panel') : 'Interactive Demo';
  el('footerMode').textContent = isCEP ? 'TikTok Optimizer • AE CEP' : 'TikTok Optimizer • interactive demo';
  refreshComp();
})();
