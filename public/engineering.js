/**
 * Eva Engineering Suite — Interactive 2D/3D CAD Viewport & Real-Time 2D Navier-Stokes CFD Simulator
 */
(function () {
  function decodeB64Json(b64) {
    try {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return JSON.parse(new TextDecoder('utf-8').decode(bytes));
    } catch (e) {
      return null;
    }
  }

  function downloadDataUrlAsFile(dataUrl, filename) {
    try {
      const parts = String(dataUrl || '').split(',');
      const meta = parts[0] || '';
      const b64 = parts[1] || '';
      const mimeMatch = meta.match(/data:([^;]+)/);
      const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (e) {
      console.error('Download failed:', e);
    }
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // ==========================================================================
  // 1. INTERACTIVE 2D/3D CAD VIEWPORT
  // ==========================================================================
  function hydrateCadCard(card) {
    if (card.dataset.hydrated === 'true') return;
    const data = decodeB64Json(card.dataset.cadB64 || '');
    if (!data) return;
    card.dataset.hydrated = 'true';

    let activeView = '3d';
    let renderMode = 'solid'; // 'solid' | 'wire'
    let autoRotate = true;
    let yaw = 0.65;
    let pitch = 0.55;
    let zoom = 1.0;

    // Parse flat vertices [x0,y0,z0, x1,y1,z1, x2,y2,z2, ...]
    const rawVerts = Array.isArray(data.meshVertices) ? data.meshVertices : [];
    const bounds = data.bounds || { min: [-50, -50, 0], max: [50, 50, 20] };
    const cx = (bounds.min[0] + bounds.max[0]) / 2;
    const cy = (bounds.min[1] + bounds.max[1]) / 2;
    const cz = (bounds.min[2] + bounds.max[2]) / 2;
    const span = Math.max(
      10,
      bounds.max[0] - bounds.min[0],
      bounds.max[1] - bounds.min[1],
      bounds.max[2] - bounds.min[2]
    );

    const triangles = [];
    for (let i = 0; i + 8 < rawVerts.length; i += 9) {
      const a = [rawVerts[i] - cx, rawVerts[i + 1] - cy, rawVerts[i + 2] - cz];
      const b = [rawVerts[i + 3] - cx, rawVerts[i + 4] - cy, rawVerts[i + 5] - cz];
      const c = [rawVerts[i + 6] - cx, rawVerts[i + 7] - cy, rawVerts[i + 8] - cz];
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      triangles.push({ a, b, c, n: [nx / len, ny / len, nz / len] });
    }

    // Header
    const header = el('div', 'eva-eng-header');
    const titleWrap = el('div', 'eva-eng-title-wrap');
    titleWrap.appendChild(el('div', 'eva-eng-badge', 'CAD Studio • AutoCAD DXF + 3D STL'));
    titleWrap.appendChild(el('h4', 'eva-eng-title', data.title || 'Parametric CAD Part'));
    titleWrap.appendChild(el('p', 'eva-eng-sub', `${data.summary || ''} • ${data.triangleCount || triangles.length} facets • ${data.entityCount || 0} DXF entities`));

    const dlGroup = el('div', 'eva-eng-actions');
    const dxfBtn = el('button', 'eva-eng-btn eva-eng-btn-primary', 'Download .dxf');
    dxfBtn.addEventListener('click', () => downloadDataUrlAsFile(data.dxfDataUrl, data.dxfFileName || 'part.dxf'));
    const stlBtn = el('button', 'eva-eng-btn eva-eng-btn-accent', 'Download .stl');
    stlBtn.addEventListener('click', () => downloadDataUrlAsFile(data.stlDataUrl, data.stlFileName || 'part.stl'));
    dlGroup.append(dxfBtn, stlBtn);
    header.append(titleWrap, dlGroup);

    // Toolbar
    const toolbar = el('div', 'eva-eng-toolbar');
    const tabGroup = el('div', 'eva-eng-pills');
    const tab3d = el('button', 'eva-eng-pill active', '3D STL View');
    const tab2d = el('button', 'eva-eng-pill', '2D AutoCAD Blueprint');
    tabGroup.append(tab3d, tab2d);

    const optGroup = el('div', 'eva-eng-pills');
    const modeSolid = el('button', 'eva-eng-pill active', 'Shaded');
    const modeWire = el('button', 'eva-eng-pill', 'Wireframe');
    const spinBtn = el('button', 'eva-eng-pill active', 'Auto-Spin');
    const resetBtn = el('button', 'eva-eng-pill', 'Reset');
    optGroup.append(modeSolid, modeWire, spinBtn, resetBtn);
    toolbar.append(tabGroup, optGroup);

    // Canvas stage
    const stage = el('div', 'eva-eng-stage');
    const canvas = document.createElement('canvas');
    canvas.className = 'eva-cad-canvas';
    canvas.width = 720;
    canvas.height = 400;
    stage.appendChild(canvas);

    const hint = el('div', 'eva-eng-hint', 'Drag to orbit 3D model • Scroll to zoom • Switch to 2D AutoCAD Blueprint to inspect DXF layers');

    card.innerHTML = '';
    card.append(header, toolbar, stage, hint);

    const ctx = canvas.getContext('2d');

    function rotatePt(p, cyaw, syaw, cpitch, spitch) {
      // Rotate around Z (yaw) then X (pitch) for natural CAD Z-up orbit
      const x1 = p[0] * cyaw - p[1] * syaw;
      const y1 = p[0] * syaw + p[1] * cyaw;
      const z1 = p[2];
      const y2 = y1 * cpitch - z1 * spitch;
      const z2 = y1 * spitch + z1 * cpitch;
      return [x1, y2, z2];
    }

    function draw3dFrame() {
      const W = canvas.width;
      const H = canvas.height;
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

      const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
      if (isDark) {
        bgGrad.addColorStop(0, '#0a0f24');
        bgGrad.addColorStop(1, '#121836');
      } else {
        bgGrad.addColorStop(0, '#0f172a');
        bgGrad.addColorStop(1, '#1e293b');
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // Subtle CAD grid background
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
      ctx.lineWidth = 1;
      for (let gx = 0; gx < W; gx += 36) {
        ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke();
      }
      for (let gy = 0; gy < H; gy += 36) {
        ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
      }

      const scale = (Math.min(W, H) * 0.62 * zoom) / span;
      const cyaw = Math.cos(yaw), syaw = Math.sin(yaw);
      const cpitch = Math.cos(pitch), spitch = Math.sin(pitch);

      // Project triangles
      const lightDir = [0.42, -0.55, 0.72];
      const lLen = Math.hypot(...lightDir);
      lightDir[0] /= lLen; lightDir[1] /= lLen; lightDir[2] /= lLen;

      const projected = [];
      for (let i = 0; i < triangles.length; i++) {
        const tri = triangles[i];
        const pa = rotatePt(tri.a, cyaw, syaw, cpitch, spitch);
        const pb = rotatePt(tri.b, cyaw, syaw, cpitch, spitch);
        const pc = rotatePt(tri.c, cyaw, syaw, cpitch, spitch);
        const pn = rotatePt(tri.n, cyaw, syaw, cpitch, spitch);

        // Screen-space area check for back-face culling in solid mode
        const sxA = W / 2 + pa[0] * scale, syA = H / 2 - pa[2] * scale;
        const sxB = W / 2 + pb[0] * scale, syB = H / 2 - pb[2] * scale;
        const sxC = W / 2 + pc[0] * scale, syC = H / 2 - pc[2] * scale;
        const cross = (sxB - sxA) * (syC - syA) - (syB - syA) * (sxC - sxA);
        if (renderMode === 'solid' && cross > 0.5) continue;

        const avgDepth = (pa[1] + pb[1] + pc[1]) / 3;
        const diff = Math.max(0.18, pn[0] * lightDir[0] + (-pn[1]) * lightDir[1] + pn[2] * lightDir[2]);
        projected.push({ sxA, syA, sxB, syB, sxC, syC, depth: avgDepth, diff });
      }

      projected.sort((u, v) => v.depth - u.depth);

      ctx.lineJoin = 'round';
      for (let i = 0; i < projected.length; i++) {
        const t = projected[i];
        ctx.beginPath();
        ctx.moveTo(t.sxA, t.syA);
        ctx.lineTo(t.sxB, t.syB);
        ctx.lineTo(t.sxC, t.syC);
        ctx.closePath();

        if (renderMode === 'wire') {
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
          ctx.lineWidth = 1;
          ctx.stroke();
        } else {
          const r = Math.round(78 + t.diff * 115);
          const g = Math.round(104 + t.diff * 122);
          const b = Math.round(195 + t.diff * 58);
          ctx.fillStyle = `rgb(${r},${g},${b})`;
          ctx.fill();
          ctx.strokeStyle = 'rgba(15, 23, 42, 0.18)';
          ctx.lineWidth = 0.6;
          ctx.stroke();
        }
      }

      // Bottom-left XYZ CAD gizmo
      const gx = 46, gy = H - 42, al = 24;
      const axes = [
        { v: [1, 0, 0], c: '#f87171', l: 'X' },
        { v: [0, 1, 0], c: '#4ade80', l: 'Y' },
        { v: [0, 0, 1], c: '#60a5fa', l: 'Z' }
      ];
      ctx.font = 'bold 11px system-ui, sans-serif';
      for (const ax of axes) {
        const rp = rotatePt(ax.v, cyaw, syaw, cpitch, spitch);
        ctx.strokeStyle = ax.c;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(gx, gy);
        ctx.lineTo(gx + rp[0] * al, gy - rp[2] * al);
        ctx.stroke();
        ctx.fillStyle = ax.c;
        ctx.fillText(ax.l, gx + rp[0] * (al + 9) - 3, gy - rp[2] * (al + 9) + 4);
      }

      // Bounds badge top-left
      const dx = (bounds.max[0] - bounds.min[0]).toFixed(1);
      const dy = (bounds.max[1] - bounds.min[1]).toFixed(1);
      const dz = (bounds.max[2] - bounds.min[2]).toFixed(1);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.65)';
      ctx.fillRect(12, 12, 230, 26);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '600 11.5px ui-monospace, monospace';
      ctx.fillText(`${dx} x ${dy} x ${dz} ${data.units || 'mm'}`, 20, 29);
    }

    function draw2dBlueprint() {
      const W = canvas.width;
      const H = canvas.height;
      ctx.fillStyle = '#071426';
      ctx.fillRect(0, 0, W, H);

      // Blueprint grid
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.1)';
      ctx.lineWidth = 1;
      for (let gx = 0; gx < W; gx += 30) {
        ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke();
      }
      for (let gy = 0; gy < H; gy += 30) {
        ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke();
      }

      const b = data.dxfBounds || { minX: -60, minY: -60, maxX: 60, maxY: 60 };
      const bw = Math.max(10, (b.maxX - b.minX) || 100);
      const bh = Math.max(10, (b.maxY - b.minY) || 100);
      const pad = 52;
      const s = Math.min((W - pad * 2) / bw, (H - pad * 2) / bh) * zoom;
      const midX = (b.minX + b.maxX) / 2;
      const midY = (b.minY + b.maxY) / 2;
      const tx = (x) => W / 2 + (x - midX) * s;
      const ty = (y) => H / 2 - (y - midY) * s;

      const layerColors = {
        OUTLINE: '#f8fafc',
        HOLES: '#34d399',
        CENTERLINES: '#fb7185',
        DIMENSIONS: '#38bdf8',
        TEXT: '#fde047'
      };

      const ents = Array.isArray(data.dxfEntities) ? data.dxfEntities : [];
      for (const e of ents) {
        ctx.save();
        ctx.strokeStyle = layerColors[e.layer] || '#f8fafc';
        ctx.fillStyle = layerColors[e.layer] || '#fde047';
        ctx.lineWidth = e.layer === 'OUTLINE' ? 2 : 1.25;
        if (e.layer === 'CENTERLINES') ctx.setLineDash([7, 4]);

        if (e.type === 'LINE') {
          ctx.beginPath();
          ctx.moveTo(tx(e.x1), ty(e.y1));
          ctx.lineTo(tx(e.x2), ty(e.y2));
          ctx.stroke();
        } else if (e.type === 'CIRCLE') {
          ctx.beginPath();
          ctx.arc(tx(e.cx), ty(e.cy), Math.max(1, e.r * s), 0, Math.PI * 2);
          ctx.stroke();
        } else if (e.type === 'ARC') {
          ctx.beginPath();
          ctx.arc(tx(e.cx), ty(e.cy), Math.max(1, e.r * s), (-e.endDeg * Math.PI) / 180, (-e.startDeg * Math.PI) / 180);
          ctx.stroke();
        } else if (e.type === 'POLYLINE' && Array.isArray(e.points) && e.points.length > 1) {
          ctx.beginPath();
          ctx.moveTo(tx(e.points[0][0]), ty(e.points[0][1]));
          for (let i = 1; i < e.points.length; i++) {
            ctx.lineTo(tx(e.points[i][0]), ty(e.points[i][1]));
          }
          if (e.closed) ctx.closePath();
          ctx.stroke();
        } else if (e.type === 'TEXT') {
          ctx.font = '600 11.5px ui-monospace, monospace';
          ctx.fillText(e.text || '', tx(e.x), ty(e.y));
        }
        ctx.restore();
      }

      // Layer legend
      ctx.fillStyle = 'rgba(7, 20, 38, 0.8)';
      ctx.fillRect(10, 10, 330, 24);
      ctx.font = '600 11px ui-monospace, monospace';
      ctx.fillStyle = '#f8fafc'; ctx.fillText('OUTLINE', 18, 26);
      ctx.fillStyle = '#34d399'; ctx.fillText('HOLES', 84, 26);
      ctx.fillStyle = '#fb7185'; ctx.fillText('CENTER', 136, 26);
      ctx.fillStyle = '#38bdf8'; ctx.fillText('DIMENSIONS', 194, 26);
      ctx.fillStyle = '#fde047'; ctx.fillText('NOTES', 278, 26);
    }

    // Animation & interaction
    let dragging = false;
    let lastX = 0, lastY = 0;
    let rafId = null;

    canvas.addEventListener('pointerdown', (e) => {
      dragging = true;
      autoRotate = false;
      spinBtn.classList.remove('active');
      lastX = e.clientX;
      lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      yaw += dx * 0.012;
      pitch = Math.max(-1.45, Math.min(1.45, pitch + dy * 0.012));
      if (activeView === '3d') draw3dFrame();
    });
    canvas.addEventListener('pointerup', () => { dragging = false; });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      zoom = Math.max(0.45, Math.min(2.8, zoom * (e.deltaY > 0 ? 0.92 : 1.08)));
      if (activeView === '3d') draw3dFrame();
      else draw2dBlueprint();
    }, { passive: false });

    function loop() {
      if (!document.body.contains(card)) return;
      if (activeView === '3d' && autoRotate && !dragging) {
        yaw += 0.008;
        draw3dFrame();
      }
      rafId = requestAnimationFrame(loop);
    }

    tab3d.addEventListener('click', () => {
      activeView = '3d';
      tab3d.classList.add('active'); tab2d.classList.remove('active');
      optGroup.style.display = 'flex';
      draw3dFrame();
    });
    tab2d.addEventListener('click', () => {
      activeView = '2d';
      tab2d.classList.add('active'); tab3d.classList.remove('active');
      optGroup.style.display = 'none';
      draw2dBlueprint();
    });
    modeSolid.addEventListener('click', () => {
      renderMode = 'solid';
      modeSolid.classList.add('active'); modeWire.classList.remove('active');
      draw3dFrame();
    });
    modeWire.addEventListener('click', () => {
      renderMode = 'wire';
      modeWire.classList.add('active'); modeSolid.classList.remove('active');
      draw3dFrame();
    });
    spinBtn.addEventListener('click', () => {
      autoRotate = !autoRotate;
      spinBtn.classList.toggle('active', autoRotate);
    });
    resetBtn.addEventListener('click', () => {
      yaw = 0.65; pitch = 0.55; zoom = 1.0;
      if (activeView === '3d') draw3dFrame();
      else draw2dBlueprint();
    });

    draw3dFrame();
    rafId = requestAnimationFrame(loop);
  }

  // ==========================================================================
  // 2. REAL-TIME 2D NAVIER-STOKES CFD WIND TUNNEL SIMULATOR
  // ==========================================================================
  function hydrateCfdCard(card) {
    if (card.dataset.hydrated === 'true') return;
    const cfg = decodeB64Json(card.dataset.cfdB64 || '');
    if (!cfg) return;
    card.dataset.hydrated = 'true';

    const NX = 148;
    const NY = 70;
    const SIZE = NX * NY;
    const dt = 0.042;
    const dx = 1.0;

    let geometry = String(cfg.geometry || 'airfoil').toLowerCase();
    let inletSpeed = Number(cfg.inletSpeed) || 1.75;
    let viscosity = Number(cfg.viscosity) || 0.0002;
    let aoaDeg = Number.isFinite(Number(cfg.angleOfAttack)) ? Number(cfg.angleOfAttack) : 8;
    let visualMode = String(cfg.visualMode || 'velocity').toLowerCase();
    let running = true;
    let simTime = 0;

    // Fluid state arrays
    let u = new Float32Array(SIZE);
    let v = new Float32Array(SIZE);
    let uTmp = new Float32Array(SIZE);
    let vTmp = new Float32Array(SIZE);
    let p = new Float32Array(SIZE);
    let div = new Float32Array(SIZE);
    let curl = new Float32Array(SIZE);
    let smoke = new Float32Array(SIZE);
    let smokeTmp = new Float32Array(SIZE);
    const solid = new Uint8Array(SIZE); // 0 = fluid, 1 = solid

    // Tracer particles for streamlines
    const NUM_PARTICLES = 240;
    const particles = new Float32Array(NUM_PARTICLES * 2);
    function initParticles() {
      for (let i = 0; i < NUM_PARTICLES; i++) {
        particles[i * 2] = Math.random() * (NX - 4) + 1;
        particles[i * 2 + 1] = Math.random() * (NY - 4) + 2;
      }
    }

    const idx = (x, y) => y * NX + x;

    function buildGeometryMask(geomName) {
      solid.fill(0);
      // Top & bottom wind tunnel walls
      for (let x = 0; x < NX; x++) {
        solid[idx(x, 0)] = 1;
        solid[idx(x, NY - 1)] = 1;
      }

      if (geomName === 'cylinder') {
        const cx = NX * 0.27, cy = NY * 0.5, r = NY * 0.145;
        for (let y = 1; y < NY - 1; y++) {
          for (let x = 2; x < NX - 2; x++) {
            if (Math.hypot(x - cx, y - cy) <= r) solid[idx(x, y)] = 1;
          }
        }
      } else if (geomName === 'square') {
        const cx = Math.round(NX * 0.26), cy = Math.round(NY * 0.5), hs = Math.round(NY * 0.13);
        for (let y = cy - hs; y <= cy + hs; y++) {
          for (let x = cx - hs; x <= cx + hs; x++) {
            if (x > 2 && x < NX - 2 && y > 1 && y < NY - 1) solid[idx(x, y)] = 1;
          }
        }
      } else if (geomName === 'airfoil') {
        const cx = NX * 0.32, cy = NY * 0.5;
        const chord = NX * 0.28;
        const aoa = (aoaDeg * Math.PI) / 180;
        const ca = Math.cos(aoa), sa = Math.sin(aoa);
        const t = 0.15;
        const camber = 0.03;
        for (let y = 1; y < NY - 1; y++) {
          for (let x = 2; x < NX - 2; x++) {
            const dx0 = x - cx, dy0 = -(y - cy);
            const lx = dx0 * ca - dy0 * sa;
            const ly = dx0 * sa + dy0 * ca;
            const xn = lx / chord + 0.45;
            if (xn >= 0 && xn <= 1) {
              const yt = 5 * t * (0.2969 * Math.sqrt(xn) - 0.1260 * xn - 0.3516 * xn * xn + 0.2843 * xn * xn * xn - 0.1015 * xn * xn * xn * xn);
              const yc = camber * 4 * xn * (1 - xn);
              if (Math.abs(ly / chord - yc) <= yt) solid[idx(x, y)] = 1;
            }
          }
        }
      } else if (geomName === 'venturi') {
        for (let x = 14; x < NX - 20; x++) {
          const t = (x - 14) / (NX - 34);
          const bump = Math.exp(-Math.pow((t - 0.42) / 0.18, 2)) * (NY * 0.27);
          for (let y = 1; y < NY - 1; y++) {
            if (y < bump + 2 || y > NY - 1 - bump - 2) solid[idx(x, y)] = 1;
          }
        }
      } else if (geomName === 'car') {
        // Streamlined vehicle profile on floor road
        const x0 = Math.round(NX * 0.18), len = Math.round(NX * 0.36);
        for (let x = x0; x < x0 + len; x++) {
          const s = (x - x0) / len;
          let h = 0;
          if (s < 0.22) h = 8 + (s / 0.22) * 8;
          else if (s < 0.38) h = 16 + ((s - 0.22) / 0.16) * 9;
          else if (s < 0.72) h = 25;
          else h = 25 - ((s - 0.72) / 0.28) * 9;
          for (let y = NY - 2; y >= Math.max(2, Math.round(NY - 3 - h)); y--) {
            if (y <= NY - 4) solid[idx(x, y)] = 1;
          }
        }
      }
    }

    function resetFlow() {
      simTime = 0;
      p.fill(0);
      div.fill(0);
      smoke.fill(0);
      for (let y = 0; y < NY; y++) {
        for (let x = 0; x < NX; x++) {
          const k = idx(x, y);
          if (solid[k]) {
            u[k] = 0; v[k] = 0;
          } else {
            u[k] = inletSpeed;
            v[k] = 0.02 * Math.sin(y * 0.4);
          }
        }
      }
      initParticles();
    }

    // Build UI Card
    const header = el('div', 'eva-eng-header');
    const titleWrap = el('div', 'eva-eng-title-wrap');
    titleWrap.appendChild(el('div', 'eva-eng-badge', '2D CFD Wind Tunnel • Real-Time Navier-Stokes'));
    titleWrap.appendChild(el('h4', 'eva-eng-title', cfg.title || '2D Navier-Stokes Flow Simulator'));
    const telemetry = el('p', 'eva-eng-sub', 'Initializing solver telemetry...');
    titleWrap.appendChild(telemetry);

    const headBtns = el('div', 'eva-eng-actions');
    const playBtn = el('button', 'eva-eng-btn eva-eng-btn-primary', 'Pause');
    const resetBtn = el('button', 'eva-eng-btn', 'Reset Flow');
    const clearWallsBtn = el('button', 'eva-eng-btn', 'Clear Walls');
    const snapBtn = el('button', 'eva-eng-btn eva-eng-btn-accent', 'Snapshot PNG');
    headBtns.append(playBtn, resetBtn, clearWallsBtn, snapBtn);
    header.append(titleWrap, headBtns);

    // Visualization mode & Geometry controls
    const toolbar = el('div', 'eva-eng-toolbar');
    const modePills = el('div', 'eva-eng-pills');
    const modes = [
      { id: 'velocity', label: 'Velocity' },
      { id: 'vorticity', label: 'Vorticity' },
      { id: 'pressure', label: 'Pressure' },
      { id: 'streamlines', label: 'Streamlines' }
    ];
    const modeBtns = {};
    for (const m of modes) {
      const b = el('button', `eva-eng-pill ${visualMode === m.id ? 'active' : ''}`, m.label);
      b.addEventListener('click', () => {
        visualMode = m.id;
        Object.values(modeBtns).forEach(x => x.classList.remove('active'));
        b.classList.add('active');
      });
      modeBtns[m.id] = b;
      modePills.appendChild(b);
    }

    const geomSelect = document.createElement('select');
    geomSelect.className = 'eva-cfd-select';
    [
      ['airfoil', 'Airfoil Wing'],
      ['cylinder', 'Cylinder (Vortex Street)'],
      ['venturi', 'Venturi Nozzle'],
      ['square', 'Bluff Block'],
      ['car', 'Aerodynamic Vehicle'],
      ['custom', 'Empty Tunnel (Draw Walls)']
    ].forEach(([val, lbl]) => {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = lbl;
      if (val === geometry) opt.selected = true;
      geomSelect.appendChild(opt);
    });
    toolbar.append(modePills, geomSelect);

    // Sliders bar
    const slidersBar = el('div', 'eva-cfd-sliders');
    function makeSlider(labelText, min, max, step, initial, fmtFn, onChange) {
      const wrap = el('label', 'eva-cfd-slider-wrap');
      const top = el('div', 'eva-cfd-slider-top');
      const lbl = el('span', '', labelText);
      const valEl = el('span', 'eva-cfd-slider-val', fmtFn(initial));
      top.append(lbl, valEl);
      const inp = document.createElement('input');
      inp.type = 'range';
      inp.min = String(min);
      inp.max = String(max);
      inp.step = String(step);
      inp.value = String(initial);
      inp.addEventListener('input', () => {
        const val = Number(inp.value);
        valEl.textContent = fmtFn(val);
        onChange(val);
      });
      wrap.append(top, inp);
      return { wrap, inp };
    }

    const speedSlider = makeSlider('Inlet Speed (U)', 0.4, 3.0, 0.1, inletSpeed, v0 => `${v0.toFixed(1)} m/s`, (val) => { inletSpeed = val; });
    const viscSlider = makeSlider('Viscosity', 0.00005, 0.004, 0.00005, viscosity, v0 => v0.toFixed(5), (val) => { viscosity = val; });
    const aoaSlider = makeSlider('Airfoil AoA', -15, 25, 1, aoaDeg, v0 => `${v0.toFixed(0)} deg`, (val) => {
      aoaDeg = val;
      if (geometry === 'airfoil') buildGeometryMask('airfoil');
    });
    slidersBar.append(speedSlider.wrap, viscSlider.wrap, aoaSlider.wrap);

    // Stage canvas
    const stage = el('div', 'eva-eng-stage');
    const simCanvas = document.createElement('canvas');
    simCanvas.className = 'eva-cfd-canvas';
    simCanvas.width = NX * 5;
    simCanvas.height = NY * 5;
    stage.appendChild(simCanvas);

    const offCanvas = document.createElement('canvas');
    offCanvas.width = NX;
    offCanvas.height = NY;
    const offCtx = offCanvas.getContext('2d');
    const imgData = offCtx.createImageData(NX, NY);

    const hint = el('div', 'eva-eng-hint', 'Tip: Click & drag inside the wind tunnel to paint custom solid obstacles (Shift+drag to erase)');

    card.innerHTML = '';
    card.append(header, toolbar, slidersBar, stage, hint);

    const ctx = simCanvas.getContext('2d');

    // Fluid Solver Step (Semi-Lagrangian + Vorticity Confinement + Pressure Projection)
    function sampleField(field, x, y) {
      const cx = Math.max(0.5, Math.min(NX - 1.5, x));
      const cy = Math.max(0.5, Math.min(NY - 1.5, y));
      const i0 = Math.floor(cx), j0 = Math.floor(cy);
      const sx = cx - i0, sy = cy - j0;
      const k00 = idx(i0, j0), k10 = idx(i0 + 1, j0), k01 = idx(i0, j0 + 1), k11 = idx(i0 + 1, j0 + 1);
      return (1 - sx) * ((1 - sy) * field[k00] + sy * field[k01]) + sx * ((1 - sy) * field[k10] + sy * field[k11]);
    }

    function applyBoundary() {
      for (let y = 1; y < NY - 1; y++) {
        const k0 = idx(0, y), k1 = idx(1, y);
        const w0 = (y % 10 < 5) ? 1.0 : 0.0;
        u[k0] = inletSpeed;
        v[k0] = 0.03 * Math.sin(simTime * 3.5 + y * 0.25);
        u[k1] = inletSpeed;
        smoke[k0] = w0;
        smoke[k1] = w0;

        const outL = idx(NX - 2, y), outR = idx(NX - 1, y);
        u[outR] = u[outL];
        v[outR] = v[outL];
        smoke[outR] = smoke[outL];
      }
      for (let i = 0; i < SIZE; i++) {
        if (solid[i]) {
          u[i] = 0;
          v[i] = 0;
          smoke[i] = 0;
        }
      }
    }

    function stepSimulation() {
      simTime += dt;
      applyBoundary();

      // Viscosity damping + Vorticity Confinement
      const damp = Math.max(0.92, 1.0 - viscosity * 18.0);
      for (let y = 1; y < NY - 1; y++) {
        for (let x = 1; x < NX - 1; x++) {
          const k = idx(x, y);
          if (solid[k]) { curl[k] = 0; continue; }
          const dvdx = (v[k + 1] - v[k - 1]) * 0.5;
          const dudy = (u[k + NX] - u[k - NX]) * 0.5;
          curl[k] = dvdx - dudy;
        }
      }

      const eps = 0.22;
      for (let y = 2; y < NY - 2; y++) {
        for (let x = 2; x < NX - 2; x++) {
          const k = idx(x, y);
          if (solid[k]) continue;
          const dcx = (Math.abs(curl[k + 1]) - Math.abs(curl[k - 1])) * 0.5;
          const dcy = (Math.abs(curl[k + NX]) - Math.abs(curl[k - NX])) * 0.5;
          const len = Math.hypot(dcx, dcy) + 1e-5;
          const nx = dcx / len, ny = dcy / len;
          u[k] = (u[k] + dt * eps * (ny * curl[k])) * damp;
          v[k] = (v[k] - dt * eps * (nx * curl[k])) * damp;
        }
      }

      // Compute divergence
      for (let y = 1; y < NY - 1; y++) {
        for (let x = 1; x < NX - 1; x++) {
          const k = idx(x, y);
          if (solid[k]) { div[k] = 0; continue; }
          const uR = solid[k + 1] ? 0 : u[k + 1];
          const uL = solid[k - 1] ? 0 : u[k - 1];
          const vT = solid[k + NX] ? 0 : v[k + NX];
          const vB = solid[k - NX] ? 0 : v[k - NX];
          div[k] = -0.5 * ((uR - uL) + (vT - vB)) / dx;
          p[k] *= 0.85;
        }
      }

      // Pressure Poisson Jacobi iterations
      for (let iter = 0; iter < 18; iter++) {
        for (let y = 1; y < NY - 1; y++) {
          for (let x = 1; x < NX - 1; x++) {
            const k = idx(x, y);
            if (solid[k]) continue;
            const pL = solid[k - 1] ? p[k] : p[k - 1];
            const pR = solid[k + 1] ? p[k] : p[k + 1];
            const pB = solid[k - NX] ? p[k] : p[k - NX];
            const pT = solid[k + NX] ? p[k] : p[k + NX];
            p[k] = (div[k] + pL + pR + pB + pT) * 0.25;
          }
        }
      }

      // Subtract pressure gradient
      for (let y = 1; y < NY - 1; y++) {
        for (let x = 1; x < NX - 1; x++) {
          const k = idx(x, y);
          if (solid[k]) continue;
          const pL = solid[k - 1] ? p[k] : p[k - 1];
          const pR = solid[k + 1] ? p[k] : p[k + 1];
          const pB = solid[k - NX] ? p[k] : p[k - NX];
          const pT = solid[k + NX] ? p[k] : p[k + NX];
          u[k] -= 0.5 * (pR - pL);
          v[k] -= 0.5 * (pT - pB);
        }
      }
      applyBoundary();

      // Semi-Lagrangian Advection
      for (let y = 1; y < NY - 1; y++) {
        for (let x = 1; x < NX - 1; x++) {
          const k = idx(x, y);
          if (solid[k]) {
            uTmp[k] = 0; vTmp[k] = 0; smokeTmp[k] = 0;
            continue;
          }
          const px = x - u[k] * dt * 2.4;
          const py = y - v[k] * dt * 2.4;
          uTmp[k] = sampleField(u, px, py);
          vTmp[k] = sampleField(v, px, py);
          smokeTmp[k] = sampleField(smoke, px, py) * 0.996;
        }
      }
      u.set(uTmp);
      v.set(vTmp);
      smoke.set(smokeTmp);
      applyBoundary();

      // Advect streamline tracer particles
      for (let i = 0; i < NUM_PARTICLES; i++) {
        let px = particles[i * 2];
        let py = particles[i * 2 + 1];
        const ux = sampleField(u, px, py);
        const vy = sampleField(v, px, py);
        px += ux * dt * 2.6;
        py += vy * dt * 2.6;
        const gx = Math.floor(px), gy = Math.floor(py);
        if (px >= NX - 2 || px < 1 || py <= 1 || py >= NY - 2 || (gx >= 0 && gx < NX && gy >= 0 && gy < NY && solid[idx(gx, gy)])) {
          px = 1.5 + Math.random() * 2;
          py = 2 + Math.random() * (NY - 5);
        }
        particles[i * 2] = px;
        particles[i * 2 + 1] = py;
      }
    }

    function turboColor(t) {
      const c = Math.max(0, Math.min(1, t));
      // Smooth scientific heatmap: deep navy -> cyan -> green -> amber -> red
      let r, g, b;
      if (c < 0.25) {
        const s = c / 0.25;
        r = 15 + s * 10; g = 35 + s * 145; b = 110 + s * 135;
      } else if (c < 0.5) {
        const s = (c - 0.25) / 0.25;
        r = 25 + s * 35; g = 180 + s * 55; b = 245 - s * 135;
      } else if (c < 0.75) {
        const s = (c - 0.5) / 0.25;
        r = 60 + s * 190; g = 235 - s * 35; b = 110 - s * 80;
      } else {
        const s = (c - 0.75) / 0.25;
        r = 250; g = 200 - s * 155; b = 30 - s * 15;
      }
      return [r, g, b];
    }

    function renderFluid() {
      const pxBuf = imgData.data;
      let maxVel = 0;
      let minP = Infinity, maxP = -Infinity;

      for (let i = 0; i < SIZE; i++) {
        if (solid[i]) {
          const o = i * 4;
          pxBuf[o] = 203; pxBuf[o + 1] = 213; pxBuf[o + 2] = 225; pxBuf[o + 3] = 255;
          continue;
        }
        const speed = Math.hypot(u[i], v[i]);
        if (speed > maxVel) maxVel = speed;
        if (p[i] < minP) minP = p[i];
        if (p[i] > maxP) maxP = p[i];

        let rgb = [15, 23, 42];
        if (visualMode === 'velocity') {
          rgb = turboColor(speed / Math.max(1.2, inletSpeed * 1.65));
        } else if (visualMode === 'pressure') {
          const pn = 0.5 + Math.max(-0.5, Math.min(0.5, p[i] * 0.45));
          rgb = turboColor(pn);
        } else if (visualMode === 'vorticity') {
          const w = curl[i] * 1.8;
          if (w >= 0) {
            const s = Math.min(1, w);
            rgb = [24 + s * 230, 32 + s * 45, 58 - s * 20];
          } else {
            const s = Math.min(1, -w);
            rgb = [24, 48 + s * 180, 72 + s * 183];
          }
        } else {
          // streamlines mode: dye + velocity glow
          const d = smoke[i];
          const s = Math.min(1, speed / Math.max(1.2, inletSpeed * 1.65));
          rgb = [
            Math.round(14 + d * 42 + s * 28),
            Math.round(22 + d * 175 + s * 60),
            Math.round(48 + d * 205 + s * 40)
          ];
        }
        const o = i * 4;
        pxBuf[o] = rgb[0];
        pxBuf[o + 1] = rgb[1];
        pxBuf[o + 2] = rgb[2];
        pxBuf[o + 3] = 255;
      }

      offCtx.putImageData(imgData, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(offCanvas, 0, 0, simCanvas.width, simCanvas.height);

      // Draw crisp obstacle border highlight & streamline particle streaks
      const sx = simCanvas.width / NX;
      const sy = simCanvas.height / NY;

      ctx.fillStyle = visualMode === 'streamlines' ? 'rgba(255, 255, 255, 0.88)' : 'rgba(255, 255, 255, 0.52)';
      for (let i = 0; i < NUM_PARTICLES; i++) {
        const px = particles[i * 2];
        const py = particles[i * 2 + 1];
        const vx = sampleField(u, px, py);
        const vy = sampleField(v, px, py);
        ctx.strokeStyle = visualMode === 'streamlines' ? 'rgba(224, 242, 254, 0.85)' : 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(px * sx, py * sy);
        ctx.lineTo((px - vx * 0.7) * sx, (py - vy * 0.7) * sy);
        ctx.stroke();
      }

      // Live telemetry update
      const re = Math.round((inletSpeed * 0.35) / Math.max(1e-5, viscosity));
      const dP = Number.isFinite(maxP - minP) ? (maxP - minP).toFixed(2) : '0.00';
      telemetry.textContent = `Re = ${re.toLocaleString()} • Vmax = ${maxVel.toFixed(2)} m/s • dP = ${dP} • t = ${simTime.toFixed(1)}s`;
    }

    // Paint/erase solid obstacle inside tunnel
    let painting = false;
    function paintAtEvent(e) {
      const rect = simCanvas.getBoundingClientRect();
      const gx = Math.floor(((e.clientX - rect.left) / rect.width) * NX);
      const gy = Math.floor(((e.clientY - rect.top) / rect.height) * NY);
      const erase = e.shiftKey;
      for (let oy = -2; oy <= 2; oy++) {
        for (let ox = -2; ox <= 2; ox++) {
          if (ox * ox + oy * oy <= 5) {
            const tx = gx + ox, ty = gy + oy;
            if (tx > 2 && tx < NX - 2 && ty > 1 && ty < NY - 2) {
              solid[idx(tx, ty)] = erase ? 0 : 1;
            }
          }
        }
      }
    }

    simCanvas.addEventListener('pointerdown', (e) => {
      painting = true;
      paintAtEvent(e);
      simCanvas.setPointerCapture(e.pointerId);
    });
    simCanvas.addEventListener('pointermove', (e) => {
      if (painting) paintAtEvent(e);
    });
    simCanvas.addEventListener('pointerup', () => { painting = false; });

    geomSelect.addEventListener('change', () => {
      geometry = geomSelect.value;
      buildGeometryMask(geometry);
      resetFlow();
    });
    playBtn.addEventListener('click', () => {
      running = !running;
      playBtn.textContent = running ? 'Pause' : 'Resume';
    });
    resetBtn.addEventListener('click', () => {
      buildGeometryMask(geometry);
      resetFlow();
    });
    clearWallsBtn.addEventListener('click', () => {
      geometry = 'custom';
      geomSelect.value = 'custom';
      buildGeometryMask('custom');
      resetFlow();
    });
    snapBtn.addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = simCanvas.toDataURL('image/png');
      a.download = `eva_cfd_${geometry}_${Date.now()}.png`;
      a.click();
    });

    buildGeometryMask(geometry);
    resetFlow();
    // Warm up 24 sub-steps so first rendered frame already displays crisp developed flow
    for (let w = 0; w < 24; w++) stepSimulation();

    function frame() {
      if (!document.body.contains(card)) return;
      if (running) {
        stepSimulation();
        stepSimulation();
      }
      renderFluid();
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  function scan(root = document) {
    root.querySelectorAll('.eva-cad-card').forEach(hydrateCadCard);
    root.querySelectorAll('.eva-cfd-card').forEach(hydrateCfdCard);
  }

  window.EvaEngineering = { scan };
})();
