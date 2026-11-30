(() => {
  if (document.getElementById('tt-opt-hud')) return;

  const isUploadPage = () => /\/(upload|tiktokstudio\/upload)/i.test(location.pathname);

  const hud = document.createElement('div');
  hud.id = 'tt-opt-hud';
  hud.innerHTML = `
    <div class="tt-hud-head">
      <div class="tt-hud-title">
        <span class="tt-hud-dot"></span>
        <span>TikTok Optimizer</span>
      </div>
      <button type="button" id="tt-hud-toggle" title="ย่อ/ขยาย">−</button>
    </div>
    <div class="tt-hud-body" id="tt-hud-body">
      <div class="tt-hud-tip">เช็คลิสต์ก่อนกด Post เพื่อภาพคมชัด 60fps:</div>
      <ul class="tt-hud-list">
        <li>ใช้ไฟล์ที่ผ่าน Faststart (<code>_optimizedHQ.mp4</code>)</li>
        <li>เปิด <strong>อนุญาตให้อัปโหลดคุณภาพสูง</strong> (High-Quality)</li>
        <li>อัปโหลดผ่าน TikTok Web Studio</li>
      </ul>
      <div class="tt-hud-actions">
        <button type="button" id="tt-hud-scan">ไฮไลต์ปุ่ม HQ Upload</button>
        <a href="https://18866-boop.github.io/TikTok-Optimizer/" target="_blank" rel="noopener">เปิด Web Studio ↗</a>
      </div>
      <div class="tt-hud-msg" id="tt-hud-msg"></div>
    </div>
  `;

  function mountHud() {
    if (!isUploadPage()) {
      hud.style.display = 'none';
      return;
    }
    hud.style.display = 'block';
    if (!hud.isConnected && document.body) {
      document.body.appendChild(hud);
    }
  }

  mountHud();
  new MutationObserver(mountHud).observe(document.documentElement, { childList: true, subtree: true });

  hud.addEventListener('click', (e) => {
    if (e.target.id === 'tt-hud-toggle') {
      const body = document.getElementById('tt-hud-body');
      const collapsed = body.style.display === 'none';
      body.style.display = collapsed ? 'flex' : 'none';
      e.target.textContent = collapsed ? '−' : '+';
    }
    if (e.target.id === 'tt-hud-scan') {
      const msg = document.getElementById('tt-hud-msg');
      const candidates = Array.from(document.querySelectorAll('span, label, div, p')).filter(el => {
        const t = (el.textContent || '').trim();
        return t.length > 0 && t.length < 80 && /(high-quality|quality upload|คุณภาพสูง)/i.test(t);
      });
      if (candidates.length > 0) {
        const target = candidates[0];
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target.style.outline = '2px solid #00f2ea';
        target.style.outlineOffset = '4px';
        target.style.borderRadius = '6px';
        msg.textContent = 'พบตัวเลือก High-Quality Upload แล้ว! อย่าลืมเปิดสวิตช์';
      } else {
        msg.textContent = 'ยังเปิดไม่เจอสวิตช์ (ลองเลื่อนลงไปที่ส่วน More options / ตั้งค่าเพิ่มเติม)';
      }
    }
  });
})();
