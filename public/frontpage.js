/**
 * Eva Front Page — Adaption-inspired Atmospheric Fluid Hero & Generative Card Visuals
 */
(function () {
  function isDark() {
    return document.documentElement.getAttribute('data-theme') === 'dark';
  }

  function isHeroActive() {
    const hero = document.getElementById('hero-section');
    return Boolean(hero && !hero.classList.contains('hidden'));
  }

  // 1. Atmospheric Silk-Wave Horizon Canvas (#adaption-hero-canvas)
  function initHeroCanvas() {
    const canvas = document.getElementById('adaption-hero-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let mouseX = 0.5;
    let mouseY = 0.45;
    let targetX = 0.5;
    let targetY = 0.45;
    let t = 0;

    function resize() {
      const rect = canvas.parentElement ? canvas.parentElement.getBoundingClientRect() : { width: window.innerWidth, height: 680 };
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = Math.max(320, Math.floor(rect.width * dpr));
      height = Math.max(320, Math.floor(rect.height * dpr));
      canvas.width = width;
      canvas.height = height;
    }

    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', (e) => {
      targetX = Math.max(0.1, Math.min(0.9, e.clientX / Math.max(1, window.innerWidth)));
      targetY = Math.max(0.1, Math.min(0.9, e.clientY / Math.max(1, window.innerHeight)));
    }, { passive: true });
    resize();

    function draw() {
      requestAnimationFrame(draw);
      if (!isHeroActive()) return;

      t += 0.008;
      mouseX += (targetX - mouseX) * 0.04;
      mouseY += (targetY - mouseY) * 0.04;

      const dark = isDark();
      ctx.clearRect(0, 0, width, height);

      // Base sky wash
      const baseGrad = ctx.createLinearGradient(0, 0, 0, height);
      if (dark) {
        baseGrad.addColorStop(0, '#050712');
        baseGrad.addColorStop(0.55, '#0b1026');
        baseGrad.addColorStop(1, '#070914');
      } else {
        baseGrad.addColorStop(0, '#fafafa');
        baseGrad.addColorStop(0.45, '#eef8ff');
        baseGrad.addColorStop(0.8, '#e3efff');
        baseGrad.addColorStop(1, '#fafafa');
      }
      ctx.fillStyle = baseGrad;
      ctx.fillRect(0, 0, width, height);

      // Flowing atmospheric iridescent ribbons (Adaption signature blue / indigo / seafoam / rose)
      const blobs = dark
        ? [
            { x: 0.22 + Math.sin(t * 0.9) * 0.06 + (mouseX - 0.5) * 0.08, y: 0.62 + Math.cos(t * 0.7) * 0.05, r: 0.44, col: 'rgba(139, 92, 246, 0.26)' },
            { x: 0.56 + Math.cos(t * 0.8) * 0.07 - (mouseX - 0.5) * 0.06, y: 0.68 + Math.sin(t * 0.85) * 0.05, r: 0.48, col: 'rgba(56, 189, 248, 0.22)' },
            { x: 0.78 + Math.sin(t * 0.7) * 0.05, y: 0.52 + Math.cos(t * 0.6) * 0.06, r: 0.36, col: 'rgba(127, 181, 179, 0.16)' },
            { x: 0.36 + Math.sin(t * 1.1) * 0.05, y: 0.78 + (mouseY - 0.5) * 0.06, r: 0.34, col: 'rgba(223, 145, 198, 0.14)' }
          ]
        : [
            { x: 0.18 + Math.sin(t * 0.9) * 0.06 + (mouseX - 0.5) * 0.08, y: 0.68 + Math.cos(t * 0.7) * 0.05, r: 0.46, col: 'rgba(185, 206, 248, 0.68)' },
            { x: 0.54 + Math.cos(t * 0.8) * 0.07 - (mouseX - 0.5) * 0.06, y: 0.72 + Math.sin(t * 0.85) * 0.05, r: 0.52, col: 'rgba(133, 201, 238, 0.58)' },
            { x: 0.80 + Math.sin(t * 0.7) * 0.05, y: 0.58 + Math.cos(t * 0.6) * 0.06, r: 0.40, col: 'rgba(182, 241, 233, 0.56)' },
            { x: 0.34 + Math.sin(t * 1.1) * 0.05, y: 0.80 + (mouseY - 0.5) * 0.06, r: 0.36, col: 'rgba(241, 184, 223, 0.46)' }
          ];

      for (const b of blobs) {
        const cx = b.x * width;
        const cy = b.y * height;
        const rad = b.r * Math.max(width, height);
        const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        rg.addColorStop(0, b.col);
        rg.addColorStop(0.55, b.col.replace(/[\d.]+\)$/, '0.18)'));
        rg.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = rg;
        ctx.fillRect(0, 0, width, height);
      }

      // Layered horizon waves
      const waveCount = 3;
      for (let w = 0; w < waveCount; w++) {
        ctx.beginPath();
        const baseH = height * (0.64 + w * 0.11);
        ctx.moveTo(0, height);
        for (let x = 0; x <= width; x += Math.max(16, Math.floor(width / 42))) {
          const nx = x / width;
          const y = baseH
            + Math.sin(nx * 4.5 + t * (1.2 + w * 0.35) + w * 1.8) * (height * 0.055)
            + Math.cos(nx * 2.8 - t * 0.9 + mouseX * 2.0) * (height * 0.032);
          ctx.lineTo(x, y);
        }
        ctx.lineTo(width, height);
        ctx.closePath();
        if (dark) {
          ctx.fillStyle = w === 0 ? 'rgba(52, 46, 86, 0.28)' : w === 1 ? 'rgba(26, 132, 174, 0.18)' : 'rgba(6, 8, 19, 0.55)';
        } else {
          ctx.fillStyle = w === 0 ? 'rgba(200, 233, 250, 0.42)' : w === 1 ? 'rgba(185, 206, 248, 0.34)' : 'rgba(250, 250, 250, 0.65)';
        }
        ctx.fill();
      }
    }

    requestAnimationFrame(draw);
  }

  // 2. Three Minimal Generative Card Visuals (Engineering, Autonomous, Creative)
  function initCardVisuals() {
    const cEng = document.getElementById('adaption-card-canvas-eng');
    const cAuto = document.getElementById('adaption-card-canvas-auto');
    const cCre = document.getElementById('adaption-card-canvas-cre');
    if (!cEng && !cAuto && !cCre) return;

    let t = 0;
    function tick() {
      requestAnimationFrame(tick);
      if (!isHeroActive()) return;
      t += 0.018;
      const dark = isDark();

      // Engineering Card: Spinning wireframe octahedron + aerodynamic streamlines
      if (cEng) {
        const ctx = cEng.getContext('2d');
        const W = cEng.width, H = cEng.height;
        ctx.clearRect(0, 0, W, H);
        // Subtle flow curves
        for (let i = 0; i < 6; i++) {
          ctx.beginPath();
          const y0 = 32 + i * 32;
          for (let x = 0; x <= W; x += 12) {
            const dx = (x - W * 0.5) / 80;
            const deflect = Math.exp(-dx * dx * 1.4) * (i < 3 ? -18 : 18);
            const y = y0 + deflect + Math.sin(x * 0.03 - t * 2 + i) * 3;
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.strokeStyle = dark ? 'rgba(133, 201, 238, 0.25)' : 'rgba(70, 165, 216, 0.34)';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
        // Rotating CAD wireframe crystal
        const pts = [[0, -1, 0], [1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1], [0, 1, 0]];
        const edges = [[0,1],[0,2],[0,3],[0,4],[5,1],[5,2],[5,3],[5,4],[1,2],[2,3],[3,4],[4,1]];
        const proj = pts.map(([x, y, z]) => {
          const rx = x * Math.cos(t) - z * Math.sin(t);
          const rz = x * Math.sin(t) + z * Math.cos(t);
          const ry = y * Math.cos(0.42) - rz * Math.sin(0.42);
          return [W / 2 + rx * 56, H / 2 + ry * 56];
        });
        ctx.strokeStyle = dark ? '#b9cef8' : '#342e56';
        ctx.lineWidth = 1.6;
        for (const [a, b] of edges) {
          ctx.beginPath();
          ctx.moveTo(proj[a][0], proj[a][1]);
          ctx.lineTo(proj[b][0], proj[b][1]);
          ctx.stroke();
        }
      }

      // Autonomous Card: Orbital node graph & branching PR pathways
      if (cAuto) {
        const ctx = cAuto.getContext('2d');
        const W = cAuto.width, H = cAuto.height;
        ctx.clearRect(0, 0, W, H);
        const nodes = [];
        for (let i = 0; i < 7; i++) {
          const ang = (i / 7) * Math.PI * 2 + t * 0.45;
          const r = 48 + Math.sin(t * 1.4 + i) * 14;
          nodes.push([W / 2 + Math.cos(ang) * r * 1.25, H / 2 + Math.sin(ang) * r * 0.85]);
        }
        ctx.strokeStyle = dark ? 'rgba(185, 206, 248, 0.3)' : 'rgba(52, 46, 86, 0.22)';
        ctx.lineWidth = 1.2;
        for (let i = 0; i < nodes.length; i++) {
          for (let j = i + 1; j < nodes.length; j++) {
            if ((i + j) % 2 === 0) {
              ctx.beginPath();
              ctx.moveTo(nodes[i][0], nodes[i][1]);
              ctx.lineTo(nodes[j][0], nodes[j][1]);
              ctx.stroke();
            }
          }
        }
        nodes.forEach(([x, y], i) => {
          ctx.beginPath();
          ctx.arc(x, y, i % 2 === 0 ? 5.5 : 4, 0, Math.PI * 2);
          ctx.fillStyle = i % 3 === 0 ? '#7fb5b3' : i % 3 === 1 ? '#46a5d8' : '#df91c6';
          ctx.fill();
        });
      }

      // Creative Card: Layered iridescent luminous glass prisms
      if (cCre) {
        const ctx = cCre.getContext('2d');
        const W = cCre.width, H = cCre.height;
        ctx.clearRect(0, 0, W, H);
        const layers = [
          { col: dark ? 'rgba(185, 206, 248, 0.24)' : 'rgba(185, 206, 248, 0.65)', dx: -26, dy: -10, s: 1.0 },
          { col: dark ? 'rgba(133, 201, 238, 0.26)' : 'rgba(133, 201, 238, 0.60)', dx: 0, dy: 0, s: 1.06 },
          { col: dark ? 'rgba(223, 145, 198, 0.24)' : 'rgba(241, 184, 223, 0.62)', dx: 26, dy: 12, s: 0.96 }
        ];
        layers.forEach((L, idx) => {
          const ox = W / 2 + L.dx + Math.sin(t + idx) * 6;
          const oy = H / 2 + L.dy + Math.cos(t * 0.9 + idx) * 5;
          const w = 104 * L.s, h = 68 * L.s;
          ctx.save();
          ctx.translate(ox, oy);
          ctx.rotate(Math.sin(t * 0.5 + idx) * 0.08);
          ctx.fillStyle = L.col;
          ctx.strokeStyle = dark ? 'rgba(255,255,255,0.22)' : 'rgba(55,55,55,0.14)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          if (ctx.roundRect) ctx.roundRect(-w / 2, -h / 2, w, h, 10);
          else ctx.rect(-w / 2, -h / 2, w, h);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        });
      }
    }
    requestAnimationFrame(tick);
  }

  // 3. Hero UI Navigation & CTA Helpers
  function initHeroNavigation() {
    document.querySelectorAll('[data-scroll-target]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-scroll-target');
        const target = id ? document.getElementById(id) : null;
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });

    const navHistoryBtn = document.getElementById('nav-pill-history-btn');
    const toggleSidebarBtn = document.getElementById('toggle-sidebar-btn');
    if (navHistoryBtn && toggleSidebarBtn) {
      navHistoryBtn.addEventListener('click', () => toggleSidebarBtn.click());
    }

    document.querySelectorAll('.eva-focus-input-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const input = document.getElementById('message-input');
        if (input) {
          input.focus();
          const bar = input.closest('.input-bar');
          if (bar) {
            bar.classList.add('listening');
            setTimeout(() => bar.classList.remove('listening'), 900);
          }
        }
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      initHeroCanvas();
      initCardVisuals();
      initHeroNavigation();
    });
  } else {
    initHeroCanvas();
    initCardVisuals();
    initHeroNavigation();
  }
})();
