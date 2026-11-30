(() => {
  const nodeReq = (typeof window.cep_node !== 'undefined' && window.cep_node.require)
    ? window.cep_node.require
    : (typeof require === 'function' ? require : null);

  const fs = nodeReq ? nodeReq('fs') : null;
  const path = nodeReq ? nodeReq('path') : null;
  const os = nodeReq ? nodeReq('os') : null;
  const { execFile, exec } = nodeReq ? nodeReq('child_process') : { execFile: null, exec: null };

  const el = id => document.getElementById(id);
  const compNameEl = el('compName');
  const compResEl = el('compRes');
  const compFpsEl = el('compFps');
  const compDurEl = el('compDur');
  const compBadgeEl = el('compBadge');
  const ffmpegBadgeEl = el('ffmpegBadge');
  const aeStatusEl = el('aeStatus');
  const revealBtn = el('revealBtn');
  const renderOptBtn = el('renderOptBtn');
  const lastRenderBtn = el('lastRenderBtn');
  const pickFileBtn = el('pickFileBtn');
  const manualFileInput = el('manualFileInput');

  let currentMode = 'hq';
  let ffmpegPath = null;
  let lastOutputFile = null;

  function evalJSX(script) {
    return new Promise((resolve) => {
      if (window.__adobe_cep__ && typeof window.__adobe_cep__.evalScript === 'function') {
        window.__adobe_cep__.evalScript(script, (res) => resolve(res));
      } else {
        resolve('{"ok":false,"error":"Not running inside After Effects CEP"}');
      }
    });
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
      try {
        if (fs.existsSync(p)) return p;
      } catch {}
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
    const raw = await evalJSX('getActiveCompInfo()');
    let info = null;
    try { info = JSON.parse(raw); } catch { info = { ok: false }; }

    if (!info || !info.ok) {
      compNameEl.textContent = 'ไม่มี Composition ที่เปิดอยู่';
      compResEl.textContent = '—';
      compFpsEl.textContent = '—';
      compDurEl.textContent = '—';
      compBadgeEl.textContent = 'No Comp';
      compBadgeEl.className = 'ae-badge';
      return;
    }

    compNameEl.textContent = info.name;
    compResEl.textContent = `${info.width}×${info.height}`;
    compFpsEl.textContent = `${info.fps} fps`;
    compDurEl.textContent = `${info.duration}s`;

    const isVertical = info.height > info.width;
    const isHighFps = info.fps >= 59.9;
    if (isVertical && isHighFps) {
      compBadgeEl.textContent = 'TikTok Ready';
      compBadgeEl.className = 'ae-badge ok';
    } else {
      compBadgeEl.textContent = isVertical ? 'Needs 60fps' : 'Not 9:16';
      compBadgeEl.className = 'ae-badge warn';
    }
  }

  function patchMp4Buffer(buf, mode) {
    const data = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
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
        return Buffer.concat([
          Buffer.from(data.slice(0, mdatStart)),
          Buffer.from(moovBytes),
          Buffer.from(data.slice(mdatStart, moovStart)),
          Buffer.from(data.slice(moovStart + moovSize))
        ]);
      }
      return Buffer.concat([
        Buffer.from(data.slice(0, moovStart)),
        Buffer.from(moovBytes),
        Buffer.from(data.slice(moovStart + moovSize))
      ]);
    }
    return buf;
  }

  async function optimizeLocalFile(inputPath) {
    if (!fs || !path) throw new Error('Node.js ไม่ได้เปิดใช้งานใน CEP');
    const downloads = getDownloadsDir();
    const base = path.basename(inputPath, path.extname(inputPath));
    const suffix = currentMode === 'hq' ? '_optimizedHQ.mp4' : (currentMode === '120' ? '_patched120.mp4' : '_patched720p.mp4');
    const outPath = path.join(downloads, base + suffix);

    if (ffmpegPath && execFile) {
      aeStatusEl.textContent = `กำลังแปลงและ Optimize ด้วย FFmpeg (${currentMode})…`;
      const args = currentMode === '720'
        ? ['-y', '-i', inputPath, '-vf', 'scale=-2:1280', '-r', '60', '-c:v', 'libx264', '-preset', 'fast', '-crf', '15', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-movflags', '+faststart', outPath]
        : ['-y', '-i', inputPath, '-c:v', 'libx264', '-preset', 'fast', '-crf', '14', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-movflags', '+faststart', outPath];

      await new Promise((resolve, reject) => {
        execFile(ffmpegPath, args, (err) => (err ? reject(err) : resolve()));
      });

      if (currentMode === '120') {
        const raw = fs.readFileSync(outPath);
        fs.writeFileSync(outPath, patchMp4Buffer(raw, '120'));
      }
    } else {
      aeStatusEl.textContent = 'กำลังจัดเรียง MP4 Faststart & Timescale…';
      const raw = fs.readFileSync(inputPath);
      fs.writeFileSync(outPath, patchMp4Buffer(raw, currentMode));
    }

    lastOutputFile = outPath;
    revealBtn.hidden = false;
    aeStatusEl.textContent = `เสร็จสมบูรณ์! บันทึกที่: ${outPath}`;
  }

  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentMode = btn.dataset.mode;
    });
  });

  el('refreshCompBtn').addEventListener('click', refreshComp);

  el('newCompBtn').addEventListener('click', async () => {
    await evalJSX('createTikTokComp(1080, 1920, 60)');
    await refreshComp();
    aeStatusEl.textContent = 'สร้าง Composition 1080×1920 60fps เรียบร้อย';
  });

  el('set60Btn').addEventListener('click', async () => {
    const res = JSON.parse(await evalJSX('setActiveComp60fps()'));
    await refreshComp();
    aeStatusEl.textContent = res.ok ? 'ปรับ Active Comp เป็น 60fps แล้ว' : (res.error || 'Error');
  });

  renderOptBtn.addEventListener('click', async () => {
    renderOptBtn.disabled = true;
    try {
      const outDir = getDownloadsDir().replace(/\\/g, '/');
      aeStatusEl.textContent = 'กำลัง Render จาก After Effects Render Queue…';
      const raw = await evalJSX(`queueActiveCompAndRender("${outDir}")`);
      const res = JSON.parse(raw);
      if (!res.ok) throw new Error(res.error || 'Render failed');
      await optimizeLocalFile(res.file);
    } catch (err) {
      aeStatusEl.textContent = 'ผิดพลาด: ' + err.message;
    } finally {
      renderOptBtn.disabled = false;
    }
  });

  lastRenderBtn.addEventListener('click', async () => {
    try {
      const res = JSON.parse(await evalJSX('getLastRenderedFile()'));
      if (!res.ok) throw new Error(res.error || 'Not found');
      await optimizeLocalFile(res.file);
    } catch (err) {
      aeStatusEl.textContent = err.message;
    }
  });

  pickFileBtn.addEventListener('click', () => manualFileInput.click());
  manualFileInput.addEventListener('change', async () => {
    const file = manualFileInput.files && manualFileInput.files[0];
    if (!file) return;
    if (file.path) {
      await optimizeLocalFile(file.path).catch(e => { aeStatusEl.textContent = 'ผิดพลาด: ' + e.message; });
    } else {
      aeStatusEl.textContent = 'ไม่พบ path ของไฟล์';
    }
    manualFileInput.value = '';
  });

  revealBtn.addEventListener('click', () => {
    if (!exec || !lastOutputFile) return;
    if (process.platform === 'darwin') {
      exec(`open -R "${lastOutputFile}"`);
    } else if (process.platform === 'win32') {
      exec(`explorer.exe /select,"${lastOutputFile}"`);
    }
  });

  // Init
  ffmpegPath = findFfmpeg();
  ffmpegBadgeEl.textContent = ffmpegPath ? 'FFmpeg: Ready' : 'FFmpeg: Faststart Mode';
  refreshComp();
})();
