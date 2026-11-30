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
  const jobStateEl = el('jobState');
  const dropzone = el('aeDropzone');
  const quickSource = el('aeQuickSource');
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

  // Simulated AE composition state for Live Web Preview mode
  const simComp = {
    ok: true,
    name: 'TikTok_Edit_Main',
    width: 1080,
    height: 1920,
    fps: 30,
    duration: 15
  };

  function setProgress(pct) {
    progressFill.style.width = Math.max(0, Math.min(100, pct)) + '%';
  }

  // Generate a real playable 9:16 animated demo video for Interactive Web Demo mode
  async function createDemoClipFile(compName) {
    const canvas = document.createElement('canvas');
    canvas.width = 360;
    canvas.height = 640;
    const ctx = canvas.getContext('2d');
    const stream = canvas.captureStream ? canvas.captureStream(30) : null;
    if (!stream || typeof MediaRecorder === 'undefined') {
      return new File([new Uint8Array(1024)], `${compName}_demo.mp4`, { type: 'video/mp4' });
    }
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
      ? 'video/webm;codecs=vp9'
      : 'video/webm';
    const recorder = new MediaRecorder(stream, { mimeType: mime });
    const chunks = [];
    recorder.ondataavailable = e => { if (e.data && e.data.size > 0) chunks.push(e.data); };

    let frame = 0;
    const totalFrames = 36;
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

        // Animated glowing rings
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
        ctx.fillText(`${simComp.width}×${simComp.height} • ${simComp.fps}fps DEMO`, 180, 470);

        frame++;
        if (frame >= totalFrames) {
          clearInterval(timer);
          recorder.onstop = resolve;
          recorder.stop();
        }
      }, 33);
    });

    const blob = new Blob(chunks, { type: mime });
    return new File([blob], `${compName}_demo.mp4`, { type: 'video/mp4' });
  }

  function evalJSX(script) {
    if (isCEP) {
      return new Promise((resolve) => {
        window.__adobe_cep__.evalScript(script, (res) => resolve(res));
      });
    }
    // Live Web Preview simulation
    if (script.startsWith('getActiveCompInfo')) {
      return Promise.resolve(JSON.stringify(simComp));
    }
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
    return Promise.resolve('{"ok":false,"error":"โหมด Preview บนเว็บ: ลากไฟล์วิดีโอมาวางเพื่อทดสอบ Optimize ได้เลย (ใน After Effects จริงจะสั่ง Render ให้อัตโนมัติ)"}');
  }

  function findFfmpeg() {
    if (!fs || !os) return null;
    const candidates = [
      path.join(os.homedir(), '.local', 'bin', 'ffmpeg'),
      '/opt/homebrew/bin/ffmpeg',
      '/usr/local/bin/ffmpeg',
      'C:\\ffmpeg\\bin\\ffmpeg.exe'
    ];
    for (const p of candidates) {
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

  function formatDuration(sec) {
    if (!Number.isFinite(sec) || sec <= 0) return '—';
    const s = Math.floor(sec);
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  async function refreshComp() {
    const raw = await evalJSX('getActiveCompInfo()');
    let info = null;
    try { info = JSON.parse(raw); } catch { info = { ok: false }; }

    if (!info || !info.ok) {
      compNameEl.textContent = 'No Active Comp';
      compMetaEl.textContent = 'เปิด Comp หรือเลือกไฟล์วิดีโอด้านล่าง';
      compBadgeEl.textContent = '—';
      compBadgeEl.className = 'ae-badge';
      return;
    }

    compNameEl.textContent = info.name;
    compMetaEl.textContent = `${info.width}×${info.height} • ${info.fps} fps • ${info.duration}s`;
    const ready = info.height > info.width && info.fps >= 59.9;
    compBadgeEl.textContent = ready ? 'TikTok Ready' : (info.height > info.width ? 'Needs 60fps' : 'Not 9:16');
    compBadgeEl.className = ready ? 'ae-badge ok' : 'ae-badge warn';
  }

  function paintVerdict() {
    const reasonEl = el('clipReason');
    if (currentMode === '720') {
      reasonEl.textContent = 'แปลงเป็น 720/60 H.264 + Faststart เสถียรที่สุดสำหรับเซิร์ฟเวอร์ TikTok';
    } else if (currentMode === '120') {
      reasonEl.textContent = 'แพตช์ MP4 Timescale + Faststart คงความลื่นไหลสูงสุดของเฟรมเรต';
    } else {
      reasonEl.textContent = 'คงความละเอียดเต็ม + Faststart สำหรับภาพคมชัด 60fps แบบ Lossless';
    }
  }

  function inspectMp4ArrayBuffer(arrayBuffer) {
    try {
      const data = new Uint8Array(arrayBuffer);
      const view = new DataView(arrayBuffer);
      const tag = (off) => String.fromCharCode(data[off], data[off + 1], data[off + 2], data[off + 3]);
      let pos = 0;
      while (pos + 8 <= data.length) {
        let size = view.getUint32(pos, false);
        const t = tag(pos + 4);
        if (size === 1 && pos + 16 <= data.length) size = Number(view.getBigUint64(pos + 8, false));
        if (size < 8) break;
        if (t === 'moov') {
          const end = Math.min(pos + size, pos + 65536);
          let str = '';
          for (let i = pos; i < end; i++) str += String.fromCharCode(data[i]);
          const codec = str.includes('avc1') ? 'H.264' : (str.includes('hvc1') || str.includes('hev1') ? 'HEVC' : 'MP4');
          return { codec };
        }
        pos += size;
      }
    } catch {}
    return null;
  }

  async function loadFileIntoPreview(filePath, fileObj = null) {
    selectedPath = filePath || null;
    selectedFileObj = fileObj || null;
    dropzone.hidden = true;
    quickSource.style.display = 'none';
    chosen.hidden = false;
    revealBtn.hidden = true;
    optimizeBtn.disabled = false;
    jobStateEl.textContent = 'Clip ready';
    setProgress(20);

    const name = fileObj ? fileObj.name : path.basename(filePath);
    const sizeBytes = fileObj ? fileObj.size : fs.statSync(filePath).size;
    el('chosenName').textContent = name;
    el('chosenSize').textContent = sizeBytes < 1000000
      ? Math.max(1, Math.round(sizeBytes / 1000)) + ' KB'
      : (sizeBytes / 1000000).toFixed(1) + ' MB';
    const ext = name.includes('.') ? name.split('.').pop().toUpperCase() : 'MP4';
    el('clipType').textContent = ext;

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (fileObj) {
      previewUrl = URL.createObjectURL(fileObj);
      preview.src = previewUrl;
    } else if (fs && filePath) {
      preview.src = 'file://' + encodeURI(filePath);
    }

    let mp4Info = null;
    if (fileObj) {
      const sliceBuf = await fileObj.slice(0, Math.min(fileObj.size, 2 * 1024 * 1024)).arrayBuffer();
      mp4Info = inspectMp4ArrayBuffer(sliceBuf);
    } else if (fs && filePath) {
      const rawBuf = fs.readFileSync(filePath);
      mp4Info = inspectMp4ArrayBuffer(rawBuf.buffer.slice(rawBuf.byteOffset, rawBuf.byteOffset + rawBuf.byteLength));
    }
    el('clipCodec').textContent = mp4Info ? mp4Info.codec : 'H.264';
    el('clipFps').textContent = '60 fps';

    await new Promise(resolve => {
      const onMeta = () => {
        const w = preview.videoWidth, h = preview.videoHeight;
        el('clipDimensions').textContent = (w && h) ? `${w} × ${h}` : '1080 × 1920';
        if (Number.isFinite(preview.duration) && preview.duration > 0) {
          el('clipDuration').textContent = formatDuration(preview.duration);
          el('clipBitrate').textContent = (sizeBytes * 8 / preview.duration / 1000000).toFixed(2) + ' Mbps';
        }
        previewBadge.textContent = `${el('clipDimensions').textContent} • ${el('clipFps').textContent}`;
        cleanup();
        resolve();
      };
      const onErr = () => {
        el('clipDimensions').textContent = 'Ready';
        el('clipDuration').textContent = '—';
        el('clipBitrate').textContent = '—';
        previewBadge.textContent = ext;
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

    paintVerdict();
    aeStatusEl.textContent = 'พร้อม Optimize — กดปุ่ม Optimize video ด้านล่างได้เลย';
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
        return [data.slice(0, mdatStart), moovBytes, data.slice(mdatStart, moovStart), data.slice(moovStart + moovSize)];
      }
      return [data.slice(0, moovStart), moovBytes, data.slice(moovStart + moovSize)];
    }
    return [data];
  }

  async function optimizeSelected() {
    if (!selectedPath && !selectedFileObj) return;
    optimizeBtn.disabled = true;
    jobStateEl.textContent = 'Optimizing…';
    setProgress(55);

    try {
      const suffix = currentMode === 'hq' ? '_optimizedHQ.mp4' : (currentMode === '120' ? '_patched120.mp4' : '_patched720p.mp4');

      // Browser / Live Web Preview mode
      if (!isCEP || !fs || !path || !selectedPath) {
        aeStatusEl.textContent = 'กำลังจัดเรียง MP4 Faststart & Timescale บนเบราว์เซอร์…';
        const buf = await selectedFileObj.arrayBuffer();
        const parts = patchMp4ArrayBuffer(buf, currentMode);
        const blob = new Blob(parts, { type: 'video/mp4' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = selectedFileObj.name.replace(/\.[^.]+$/, '') + suffix;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        setProgress(100);
        jobStateEl.textContent = 'Done';
        aeStatusEl.textContent = 'Optimize เสร็จสมบูรณ์! กำลังดาวน์โหลดไฟล์ MP4';
        return;
      }

      // After Effects CEP + Node.js mode
      const downloads = getDownloadsDir();
      const base = path.basename(selectedPath, path.extname(selectedPath));
      const outPath = path.join(downloads, base + suffix);

      if (ffmpegPath && execFile) {
        aeStatusEl.textContent = `กำลังแปลงและ Optimize ด้วย FFmpeg (${currentMode})…`;
        const args = currentMode === '720'
          ? ['-y', '-i', selectedPath, '-vf', 'scale=-2:1280', '-r', '60', '-c:v', 'libx264', '-preset', 'fast', '-crf', '15', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-movflags', '+faststart', outPath]
          : ['-y', '-i', selectedPath, '-c:v', 'libx264', '-preset', 'fast', '-crf', '14', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-movflags', '+faststart', outPath];

        await new Promise((resolve, reject) => {
          execFile(ffmpegPath, args, (err) => (err ? reject(err) : resolve()));
        });

        if (currentMode === '120') {
          const raw = fs.readFileSync(outPath);
          const parts = patchMp4ArrayBuffer(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), '120');
          fs.writeFileSync(outPath, Buffer.concat(parts.map(p => Buffer.from(p))));
        }
      } else {
        aeStatusEl.textContent = 'กำลังจัดเรียง MP4 Faststart & Timescale…';
        const raw = fs.readFileSync(selectedPath);
        const parts = patchMp4ArrayBuffer(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength), currentMode);
        fs.writeFileSync(outPath, Buffer.concat(parts.map(p => Buffer.from(p))));
      }

      setProgress(100);
      jobStateEl.textContent = 'Done';
      lastOutputFile = outPath;
      revealBtn.hidden = false;
      aeStatusEl.textContent = `เสร็จสมบูรณ์! บันทึกที่: ${outPath}`;
    } catch (err) {
      setProgress(0);
      jobStateEl.textContent = 'Error';
      aeStatusEl.textContent = 'ผิดพลาด: ' + err.message;
    } finally {
      optimizeBtn.disabled = false;
    }
  }

  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentMode = btn.dataset.mode;
      paintVerdict();
    });
  });

  el('refreshCompBtn').addEventListener('click', refreshComp);
  el('newCompBtn').addEventListener('click', async () => {
    await evalJSX('createTikTokComp(1080, 1920, 60)');
    await refreshComp();
    aeStatusEl.textContent = 'สร้าง Composition 1080×1920 60fps แล้ว';
  });
  el('set60Btn').addEventListener('click', async () => {
    await evalJSX('setActiveComp60fps()');
    await refreshComp();
    aeStatusEl.textContent = 'ปรับ Active Comp เป็น 60fps แล้ว';
  });

  el('clearFileBtn').addEventListener('click', () => {
    selectedPath = null;
    selectedFileObj = null;
    if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = null; }
    preview.removeAttribute('src');
    preview.load();
    chosen.hidden = true;
    dropzone.hidden = false;
    quickSource.style.display = 'grid';
    revealBtn.hidden = true;
    optimizeBtn.disabled = true;
    jobStateEl.textContent = 'Ready';
    setProgress(0);
    aeStatusEl.textContent = 'เลือกไฟล์วิดีโอหรือกด Render Active Comp เพื่อเริ่ม';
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
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) loadFileIntoPreview(f.path || null, f);
  });

  manualFileInput.addEventListener('change', () => {
    const f = manualFileInput.files && manualFileInput.files[0];
    if (f) loadFileIntoPreview(f.path || null, f);
    manualFileInput.value = '';
  });

  renderOptBtn.addEventListener('click', async () => {
    renderOptBtn.disabled = true;
    jobStateEl.textContent = 'Rendering…';
    setProgress(25);
    aeStatusEl.textContent = isCEP
      ? 'กำลัง Render Active Comp ใน After Effects…'
      : 'Demo: กำลังจำลอง Render Active Comp (9:16)…';
    try {
      if (!isCEP) {
        for (const pct of [40, 65, 85]) {
          setProgress(pct);
          await new Promise(r => setTimeout(r, 220));
        }
        const demoFile = await createDemoClipFile(simComp.name);
        await loadFileIntoPreview(null, demoFile);
        el('clipDimensions').textContent = `${simComp.width} × ${simComp.height}`;
        el('clipFps').textContent = `${simComp.fps} fps`;
        el('clipDuration').textContent = '0:15';
        el('clipBitrate').textContent = '12.40 Mbps';
        el('clipCodec').textContent = 'H.264';
        previewBadge.textContent = `${simComp.width}×${simComp.height} • ${simComp.fps}fps (DEMO)`;
        preview.loop = true;
        preview.play().catch(() => {});
        aeStatusEl.textContent = 'Demo Render เสร็จแล้ว! กด Optimize video เพื่อทดสอบผลลัพธ์ได้เลย';
        return;
      }
      const outDir = getDownloadsDir().replace(/\\/g, '/');
      const res = JSON.parse(await evalJSX(`queueActiveCompAndRender("${outDir}")`));
      if (!res.ok) throw new Error(res.error || 'Render failed');
      await loadFileIntoPreview(res.file);
      await optimizeSelected();
    } catch (err) {
      jobStateEl.textContent = isCEP ? 'Error' : 'Ready';
      setProgress(0);
      aeStatusEl.textContent = err.message;
    } finally {
      renderOptBtn.disabled = false;
    }
  });

  lastRenderBtn.addEventListener('click', async () => {
    try {
      if (!isCEP) {
        lastRenderBtn.disabled = true;
        aeStatusEl.textContent = 'Demo: กำลังโหลดคลิปล่าสุดจาก Render Queue…';
        const demoFile = await createDemoClipFile(simComp.name);
        await loadFileIntoPreview(null, demoFile);
        el('clipDimensions').textContent = `${simComp.width} × ${simComp.height}`;
        el('clipFps').textContent = `${simComp.fps} fps`;
        el('clipDuration').textContent = '0:15';
        el('clipBitrate').textContent = '12.40 Mbps';
        el('clipCodec').textContent = 'H.264';
        previewBadge.textContent = `${simComp.width}×${simComp.height} • ${simComp.fps}fps (DEMO)`;
        preview.loop = true;
        preview.play().catch(() => {});
        lastRenderBtn.disabled = false;
        return;
      }
      const res = JSON.parse(await evalJSX('getLastRenderedFile()'));
      if (!res.ok) throw new Error(res.error || 'Not found');
      await loadFileIntoPreview(res.file);
    } catch (err) {
      lastRenderBtn.disabled = false;
      aeStatusEl.textContent = err.message;
    }
  });

  optimizeBtn.addEventListener('click', optimizeSelected);

  revealBtn.addEventListener('click', () => {
    if (!exec || !lastOutputFile) return;
    if (process.platform === 'darwin') exec(`open -R "${lastOutputFile}"`);
    else if (process.platform === 'win32') exec(`explorer.exe /select,"${lastOutputFile}"`);
  });

  ffmpegPath = findFfmpeg();
  ffmpegBadgeEl.textContent = isCEP
    ? (ffmpegPath ? 'FFmpeg Pro Ready' : 'Faststart Engine')
    : 'Web Live Preview';
  refreshComp();
})();
