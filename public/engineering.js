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
  // 1. INTERACTIVE SMOOTH WEBGL 3D CAD VIEWPORT (WITH CANVAS 2D FALLBACK)
  // ==========================================================================
  function buildSmoothGlBuffers(rawVerts, cx, cy, cz, scaleNorm) {
    const triCount = Math.floor(rawVerts.length / 9);
    const pos = new Float32Array(triCount * 9);
    const faceNormals = new Float32Array(triCount * 3);
    const vertexGroups = new Map();

    for (let t = 0; t < triCount; t++) {
      const o = t * 9;
      const ax = (rawVerts[o] - cx) * scaleNorm;
      const ay = (rawVerts[o + 1] - cy) * scaleNorm;
      const az = (rawVerts[o + 2] - cz) * scaleNorm;
      const bx = (rawVerts[o + 3] - cx) * scaleNorm;
      const by = (rawVerts[o + 4] - cy) * scaleNorm;
      const bz = (rawVerts[o + 5] - cz) * scaleNorm;
      const cxv = (rawVerts[o + 6] - cx) * scaleNorm;
      const cyv = (rawVerts[o + 7] - cy) * scaleNorm;
      const czv = (rawVerts[o + 8] - cz) * scaleNorm;

      pos[o] = ax; pos[o + 1] = ay; pos[o + 2] = az;
      pos[o + 3] = bx; pos[o + 4] = by; pos[o + 5] = bz;
      pos[o + 6] = cxv; pos[o + 7] = cyv; pos[o + 8] = czv;

      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cxv - ax, vy = cyv - ay, vz = czv - az;
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      faceNormals[t * 3] = nx; faceNormals[t * 3 + 1] = ny; faceNormals[t * 3 + 2] = nz;

      const keys = [
        `${Math.round(rawVerts[o] * 50)},${Math.round(rawVerts[o + 1] * 50)},${Math.round(rawVerts[o + 2] * 50)}`,
        `${Math.round(rawVerts[o + 3] * 50)},${Math.round(rawVerts[o + 4] * 50)},${Math.round(rawVerts[o + 5] * 50)}`,
        `${Math.round(rawVerts[o + 6] * 50)},${Math.round(rawVerts[o + 7] * 50)},${Math.round(rawVerts[o + 8] * 50)}`
      ];
      for (let k = 0; k < 3; k++) {
        let arr = vertexGroups.get(keys[k]);
        if (!arr) { arr = []; vertexGroups.set(keys[k], arr); }
        arr.push(t);
      }
    }

    // Crease-aware smooth normals: smooth organic curves, preserve sharp CAD edges (> 42 deg)
    const norm = new Float32Array(triCount * 9);
    const cosCrease = 0.72;
    for (let t = 0; t < triCount; t++) {
      const fnx = faceNormals[t * 3], fny = faceNormals[t * 3 + 1], fnz = faceNormals[t * 3 + 2];
      const o = t * 9;
      for (let k = 0; k < 3; k++) {
        const vo = o + k * 3;
        const key = `${Math.round(rawVerts[vo] * 50)},${Math.round(rawVerts[vo + 1] * 50)},${Math.round(rawVerts[vo + 2] * 50)}`;
        const neighbors = vertexGroups.get(key) || [t];
        let sx = 0, sy = 0, sz = 0;
        for (let ni = 0; ni < neighbors.length; ni++) {
          const nt = neighbors[ni];
          const nx = faceNormals[nt * 3], ny = faceNormals[nt * 3 + 1], nz = faceNormals[nt * 3 + 2];
          if (fnx * nx + fny * ny + fnz * nz >= cosCrease) {
            sx += nx; sy += ny; sz += nz;
          }
        }
        const sl = Math.hypot(sx, sy, sz) || 1;
        norm[vo] = sx / sl; norm[vo + 1] = sy / sl; norm[vo + 2] = sz / sl;
      }
    }
    return { pos, norm, vertCount: triCount * 3 };
  }

  function hydrateCadCard(card) {
    if (card.dataset.hydrated === 'true') return;
    let currentData = decodeB64Json(card.dataset.cadB64 || '');
    if (!currentData) return;
    card.dataset.hydrated = 'true';

    let autoRotate = true;
    let yaw = 0.72;
    let pitch = 0.48;
    let zoom = 1.05;

    let rawVerts = Array.isArray(currentData.meshVertices) ? currentData.meshVertices : [];
    let bounds = currentData.bounds || { min: [-50, -50, 0], max: [50, 50, 20] };
    let cx = 0, cy = 0, cz = 0, span = 100, scaleNorm = 0.02;

    const recomputeBounds = () => {
      bounds = currentData.bounds || { min: [-50, -50, 0], max: [50, 50, 20] };
      cx = (bounds.min[0] + bounds.max[0]) / 2;
      cy = (bounds.min[1] + bounds.max[1]) / 2;
      cz = (bounds.min[2] + bounds.max[2]) / 2;
      span = Math.max(
        10,
        bounds.max[0] - bounds.min[0],
        bounds.max[1] - bounds.min[1],
        bounds.max[2] - bounds.min[2]
      );
      scaleNorm = 1.75 / span;
    };
    recomputeBounds();

    const header = el('div', 'eva-eng-header');
    const titleWrap = el('div', 'eva-eng-title-wrap');
    titleWrap.appendChild(el('h4', 'eva-eng-title', currentData.title || 'Parametric CAD Part'));

    const dlGroup = el('div', 'eva-eng-actions');
    const gridToggleBtn = el('button', 'eva-eng-btn active', 'Grid & Dims');
    let showGuides = true;
    const dxfBtn = el('button', 'eva-eng-btn eva-eng-btn-primary', 'Download .dxf');
    dxfBtn.addEventListener('click', () => downloadDataUrlAsFile(currentData.dxfDataUrl, currentData.dxfFileName || 'part.dxf'));
    const stlBtn = el('button', 'eva-eng-btn eva-eng-btn-accent', 'Download .stl');
    stlBtn.addEventListener('click', () => downloadDataUrlAsFile(currentData.stlDataUrl, currentData.stlFileName || 'part.stl'));
    dlGroup.append(gridToggleBtn, dxfBtn, stlBtn);
    header.append(titleWrap, dlGroup);

    const stage = el('div', 'eva-eng-stage eva-cad-studio-stage');
    const stageWrap = el('div', 'eva-cad-stage-wrap');

    const gridCanvas = document.createElement('canvas');
    gridCanvas.className = 'eva-cad-layer eva-cad-grid-canvas';
    gridCanvas.width = 900;
    gridCanvas.height = 500;

    const canvas = document.createElement('canvas');
    canvas.className = 'eva-cad-canvas eva-cad-layer-main';
    canvas.width = 900;
    canvas.height = 500;

    const hudCanvas = document.createElement('canvas');
    hudCanvas.className = 'eva-cad-layer eva-cad-hud-canvas';
    hudCanvas.width = 900;
    hudCanvas.height = 500;

    stageWrap.append(gridCanvas, canvas, hudCanvas);
    stage.appendChild(stageWrap);

    const gridCtx = gridCanvas.getContext('2d');
    const hudCtx = hudCanvas.getContext('2d');

    const isDarkMode = () => document.documentElement.getAttribute('data-theme') === 'dark';

    const niceGridStep = (s) => {
      const target = s / 8;
      const pow = Math.pow(10, Math.floor(Math.log10(Math.max(1, target))));
      const f = target / pow;
      if (f <= 1.5) return pow;
      if (f <= 3.5) return 2 * pow;
      if (f <= 7.5) return 5 * pow;
      return 10 * pow;
    };

    const makeRotProj = () => {
      const W = canvas.width, H = canvas.height;
      const cy0 = Math.cos(yaw), sy0 = Math.sin(yaw);
      const cp0 = Math.cos(pitch), sp0 = Math.sin(pitch);
      const k = 0.85 * zoom * (H / 2);
      const rotVec = (nx, ny, nz) => [
        cy0 * nx - sy0 * ny,
        cp0 * sy0 * nx + cp0 * cy0 * ny - sp0 * nz,
        sp0 * sy0 * nx + sp0 * cy0 * ny + cp0 * nz
      ];
      const projectWorld = (wx, wy, wz) => {
        const p = rotVec((wx - cx) * scaleNorm, (wy - cy) * scaleNorm, (wz - cz) * scaleNorm);
        return [W / 2 + p[0] * k, H / 2 - p[2] * k, p[1]];
      };
      return { W, H, rotVec, projectWorld };
    };

    const drawDimensionLine = (ctx, p1, p2, label, color, pillBg, pillBorder, textCol) => {
      const dx = p2[0] - p1[0], dy = p2[1] - p1[1];
      const len = Math.hypot(dx, dy);
      if (len < 12) return;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.stroke();

      // End ticks / arrowheads
      const ux = dx / len, uy = dy / len;
      const aLen = 6, aWid = 2.8;
      for (const [pt, dir] of [[p1, 1], [p2, -1]]) {
        ctx.beginPath();
        ctx.moveTo(pt[0], pt[1]);
        ctx.lineTo(pt[0] + ux * aLen * dir - uy * aWid, pt[1] + uy * aLen * dir + ux * aWid);
        ctx.lineTo(pt[0] + ux * aLen * dir + uy * aWid, pt[1] + uy * aLen * dir - ux * aWid);
        ctx.closePath();
        ctx.fill();
      }

      const mx = (p1[0] + p2[0]) / 2;
      const my = (p1[1] + p2[1]) / 2;
      ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = ctx.measureText(label).width;
      const pw = tw + 10, ph = 18;
      ctx.fillStyle = pillBg;
      ctx.strokeStyle = pillBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (ctx.roundRect) {
        ctx.roundRect(mx - pw / 2, my - ph / 2, pw, ph, 5);
      } else {
        ctx.rect(mx - pw / 2, my - ph / 2, pw, ph);
      }
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = textCol;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, mx, my + 0.5);
      ctx.restore();
    };

    const drawGuidesOverlay = () => {
      const { W, H, rotVec, projectWorld } = makeRotProj();
      gridCtx.clearRect(0, 0, W, H);
      hudCtx.clearRect(0, 0, W, H);
      if (!showGuides) return;

      const dark = isDarkMode();
      const dxSpan = Math.max(0.1, bounds.max[0] - bounds.min[0]);
      const dySpan = Math.max(0.1, bounds.max[1] - bounds.min[1]);
      const dzSpan = Math.max(0.1, bounds.max[2] - bounds.min[2]);
      const step = niceGridStep(span);
      const gridZ = bounds.min[2];
      const padSpan = span * 0.72;
      const gMinX = Math.floor((cx - padSpan) / step) * step;
      const gMaxX = Math.ceil((cx + padSpan) / step) * step;
      const gMinY = Math.floor((cy - padSpan) / step) * step;
      const gMaxY = Math.ceil((cy + padSpan) / step) * step;

      // 1. 3D Floor Gridlines + Center Axes (drawn on layer behind WebGL solid)
      gridCtx.save();
      gridCtx.lineWidth = 1;
      gridCtx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(71, 85, 105, 0.16)';
      for (let gx = gMinX; gx <= gMaxX + 0.001; gx += step) {
        const a = projectWorld(gx, gMinY, gridZ);
        const b = projectWorld(gx, gMaxY, gridZ);
        gridCtx.beginPath();
        gridCtx.moveTo(a[0], a[1]);
        gridCtx.lineTo(b[0], b[1]);
        gridCtx.stroke();
      }
      for (let gy = gMinY; gy <= gMaxY + 0.001; gy += step) {
        const a = projectWorld(gMinX, gy, gridZ);
        const b = projectWorld(gMaxX, gy, gridZ);
        gridCtx.beginPath();
        gridCtx.moveTo(a[0], a[1]);
        gridCtx.lineTo(b[0], b[1]);
        gridCtx.stroke();
      }

      // Main X (red), Y (green), Z (blue) reference axes through model center / base
      const axLen = padSpan * 0.92;
      const drawFloorAxis = (x0, y0, z0, x1, y1, z1, col) => {
        const p0 = projectWorld(x0, y0, z0);
        const p1 = projectWorld(x1, y1, z1);
        gridCtx.strokeStyle = col;
        gridCtx.lineWidth = 1.6;
        gridCtx.beginPath();
        gridCtx.moveTo(p0[0], p0[1]);
        gridCtx.lineTo(p1[0], p1[1]);
        gridCtx.stroke();
      };
      drawFloorAxis(cx - axLen, cy, gridZ, cx + axLen, cy, gridZ, dark ? 'rgba(248, 113, 113, 0.52)' : 'rgba(220, 38, 38, 0.45)');
      drawFloorAxis(cx, cy - axLen, gridZ, cx, cy + axLen, gridZ, dark ? 'rgba(74, 222, 128, 0.52)' : 'rgba(22, 163, 74, 0.45)');
      drawFloorAxis(cx, cy, gridZ, cx, cy, bounds.max[2] + span * 0.25, dark ? 'rgba(96, 165, 250, 0.52)' : 'rgba(37, 99, 235, 0.45)');
      gridCtx.restore();

      // 2. HUD Layer (in front): Bounding-box millimeter dimension brackets + top summary + XYZ Triad
      const dimOffset = Math.max(8, span * 0.08);
      const pillBg = dark ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.92)';
      const pillBorder = dark ? 'rgba(139, 92, 246, 0.45)' : 'rgba(99, 102, 241, 0.35)';
      const textCol = dark ? '#e2e8f0' : '#0f172a';
      const lineCol = dark ? 'rgba(165, 180, 252, 0.8)' : 'rgba(79, 70, 229, 0.78)';

      // Pick outer visible edges based on yaw
      const frontY = Math.cos(yaw) >= 0 ? bounds.min[1] - dimOffset : bounds.max[1] + dimOffset;
      const rightX = Math.sin(yaw) >= 0 ? bounds.min[0] - dimOffset : bounds.max[0] + dimOffset;
      const sideX = Math.sin(yaw) >= 0 ? bounds.max[0] + dimOffset : bounds.min[0] - dimOffset;

      // Extension ticks & W / D / H dimension lines
      hudCtx.save();
      hudCtx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(100, 116, 139, 0.35)';
      hudCtx.lineWidth = 1;
      hudCtx.setLineDash([3, 3]);
      for (const [a, b] of [
        [[bounds.min[0], Math.cos(yaw) >= 0 ? bounds.min[1] : bounds.max[1], gridZ], [bounds.min[0], frontY, gridZ]],
        [[bounds.max[0], Math.cos(yaw) >= 0 ? bounds.min[1] : bounds.max[1], gridZ], [bounds.max[0], frontY, gridZ]],
        [[Math.sin(yaw) >= 0 ? bounds.max[0] : bounds.min[0], bounds.min[1], gridZ], [sideX, bounds.min[1], gridZ]],
        [[Math.sin(yaw) >= 0 ? bounds.max[0] : bounds.min[0], bounds.max[1], gridZ], [sideX, bounds.max[1], gridZ]],
        [[Math.sin(yaw) >= 0 ? bounds.min[0] : bounds.max[0], frontY, bounds.min[2]], [rightX, frontY, bounds.min[2]]],
        [[Math.sin(yaw) >= 0 ? bounds.min[0] : bounds.max[0], frontY, bounds.max[2]], [rightX, frontY, bounds.max[2]]]
      ]) {
        const pa = projectWorld(a[0], a[1], a[2]);
        const pb = projectWorld(b[0], b[1], b[2]);
        hudCtx.beginPath();
        hudCtx.moveTo(pa[0], pa[1]);
        hudCtx.lineTo(pb[0], pb[1]);
        hudCtx.stroke();
      }
      hudCtx.restore();

      drawDimensionLine(
        hudCtx,
        projectWorld(bounds.min[0], frontY, gridZ),
        projectWorld(bounds.max[0], frontY, gridZ),
        `X: ${dxSpan.toFixed(1)} mm`,
        lineCol, pillBg, pillBorder, textCol
      );
      drawDimensionLine(
        hudCtx,
        projectWorld(sideX, bounds.min[1], gridZ),
        projectWorld(sideX, bounds.max[1], gridZ),
        `Y: ${dySpan.toFixed(1)} mm`,
        lineCol, pillBg, pillBorder, textCol
      );
      drawDimensionLine(
        hudCtx,
        projectWorld(rightX, frontY, bounds.min[2]),
        projectWorld(rightX, frontY, bounds.max[2]),
        `Z: ${dzSpan.toFixed(1)} mm`,
        lineCol, pillBg, pillBorder, textCol
      );

      // Top-left overall bounding summary chip
      const dimBanner = `${dxSpan.toFixed(1)} × ${dySpan.toFixed(1)} × ${dzSpan.toFixed(1)} mm • Grid ${step} mm`;
      hudCtx.save();
      hudCtx.font = '600 11.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      const bw = hudCtx.measureText(dimBanner).width + 16;
      hudCtx.fillStyle = pillBg;
      hudCtx.strokeStyle = pillBorder;
      hudCtx.lineWidth = 1;
      hudCtx.beginPath();
      if (hudCtx.roundRect) hudCtx.roundRect(14, 14, bw, 24, 6);
      else hudCtx.rect(14, 14, bw, 24);
      hudCtx.fill();
      hudCtx.stroke();
      hudCtx.fillStyle = textCol;
      hudCtx.textBaseline = 'middle';
      hudCtx.fillText(dimBanner, 22, 26);

      // Bottom-left 3D XYZ Triad Gizmo
      const gx = 46, gy = H - 44, axisPx = 28;
      const triad = [
        { label: 'X', v: rotVec(1, 0, 0), color: '#ef4444' },
        { label: 'Y', v: rotVec(0, 1, 0), color: '#22c55e' },
        { label: 'Z', v: rotVec(0, 0, 1), color: '#3b82f6' }
      ].sort((a, b) => b.v[1] - a.v[1]);

      for (const ax of triad) {
        const tx = gx + ax.v[0] * axisPx;
        const ty = gy - ax.v[2] * axisPx;
        hudCtx.strokeStyle = ax.color;
        hudCtx.fillStyle = ax.color;
        hudCtx.lineWidth = 2;
        hudCtx.beginPath();
        hudCtx.moveTo(gx, gy);
        hudCtx.lineTo(tx, ty);
        hudCtx.stroke();
        hudCtx.font = '700 11px ui-monospace, monospace';
        hudCtx.textAlign = 'center';
        hudCtx.textBaseline = 'middle';
        hudCtx.fillText(ax.label, gx + ax.v[0] * (axisPx + 10), gy - ax.v[2] * (axisPx + 10));
      }
      hudCtx.restore();
    };

    // Editable Live Dimensions Panel
    const paramDefs = Array.isArray(currentData.paramDefs) && currentData.paramDefs.length > 0
      ? currentData.paramDefs
      : [
          { key: 'scaleX', label: 'Scale X', value: 100, min: 40, max: 220, step: 5, unit: '%' },
          { key: 'scaleY', label: 'Scale Y', value: 100, min: 40, max: 220, step: 5, unit: '%' },
          { key: 'scaleZ', label: 'Scale Z', value: 100, min: 40, max: 220, step: 5, unit: '%' }
        ];
    const currentDims = { ...(currentData.dimensions || {}) };
    for (const p of paramDefs) {
      if (currentDims[p.key] === undefined) currentDims[p.key] = p.value;
    }

    const dimsPanel = el('div', 'eva-cad-dims-bar');
    const dimsGrid = el('div', 'eva-cad-dims-grid');
    dimsPanel.appendChild(dimsGrid);

    card.innerHTML = '';
    card.append(header, stage, dimsPanel);

    const gl = canvas.getContext('webgl', { antialias: true, alpha: true, preserveDrawingBuffer: false });
    let drawFrameFn = null;
    let uploadMeshFn = null;

    if (gl) {
      const vsSrc = `
        attribute vec3 aPos;
        attribute vec3 aNorm;
        uniform mat3 uRot;
        uniform float uZoom;
        uniform float uAspect;
        varying vec3 vNorm;
        varying vec3 vPos;
        void main() {
          vec3 p = uRot * aPos;
          vec3 n = normalize(uRot * aNorm);
          // Z-up model rotated -> X right, Y depth (-1 near, +1 far), Z up on screen
          float scale = 0.85 * uZoom;
          float sx = (p.x * scale) / uAspect;
          float sy = (p.z * scale);
          float sz = clamp(p.y * 0.42, -0.95, 0.95);
          gl_Position = vec4(sx, sy, sz, 1.0);
          vNorm = vec3(n.x, n.z, -n.y);
          vPos = vec3(p.x, p.z, -p.y);
        }
      `;
      const fsSrc = `
        precision mediump float;
        varying vec3 vNorm;
        varying vec3 vPos;
        void main() {
          vec3 N = normalize(vNorm);
          if (!gl_FrontFacing) N = -N;
          vec3 V = vec3(0.0, 0.0, 1.0);
          // Sculptural 3-point studio CAD lighting (anodized pearl-titanium clay finish)
          vec3 L1 = normalize(vec3(0.55, 0.82, 0.62));
          vec3 L2 = normalize(vec3(-0.78, 0.30, 0.42));
          vec3 L3 = normalize(vec3(0.0, -0.55, 0.78));
          float d1 = max(dot(N, L1), 0.0);
          float d2 = max(dot(N, L2), 0.0);
          float d3 = max(dot(N, L3), 0.0);
          vec3 H1 = normalize(L1 + V);
          float spec = pow(max(dot(N, H1), 0.0), 48.0) * 0.34;
          float rim = pow(1.0 - max(dot(N, V), 0.0), 2.8) * 0.16;
          float hemi = 0.5 + 0.5 * N.y;
          vec3 baseCol = vec3(0.75, 0.79, 0.84);
          vec3 col = baseCol * (0.16 + 0.24 * hemi + 0.78 * d1 + 0.22 * d2 + 0.14 * d3)
                   + vec3(0.96, 0.98, 1.0) * (spec + rim);
          gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        }
      `;
      const compile = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        return s;
      };
      const prog = gl.createProgram();
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, vsSrc));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, fsSrc));
      gl.linkProgram(prog);
      gl.useProgram(prog);

      const pBuf = gl.createBuffer();
      const nBuf = gl.createBuffer();
      const aPos = gl.getAttribLocation(prog, 'aPos');
      const aNorm = gl.getAttribLocation(prog, 'aNorm');
      let vertCount = 0;

      uploadMeshFn = () => {
        recomputeBounds();
        const glData = buildSmoothGlBuffers(rawVerts, cx, cy, cz, scaleNorm);
        vertCount = glData.vertCount;

        gl.bindBuffer(gl.ARRAY_BUFFER, pBuf);
        gl.bufferData(gl.ARRAY_BUFFER, glData.pos, gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 0, 0);

        gl.bindBuffer(gl.ARRAY_BUFFER, nBuf);
        gl.bufferData(gl.ARRAY_BUFFER, glData.norm, gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(aNorm);
        gl.vertexAttribPointer(aNorm, 3, gl.FLOAT, false, 0, 0);
      };
      uploadMeshFn();

      const uRot = gl.getUniformLocation(prog, 'uRot');
      const uZoom = gl.getUniformLocation(prog, 'uZoom');
      const uAspect = gl.getUniformLocation(prog, 'uAspect');

      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.viewport(0, 0, canvas.width, canvas.height);

      drawFrameFn = () => {
        drawGuidesOverlay();
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        const cy0 = Math.cos(yaw), sy0 = Math.sin(yaw);
        const cp0 = Math.cos(pitch), sp0 = Math.sin(pitch);
        const rotMat = new Float32Array([
          cy0,       cp0 * sy0,  sp0 * sy0,
          -sy0,      cp0 * cy0,  sp0 * cy0,
          0,         -sp0,       cp0
        ]);
        gl.uniformMatrix3fv(uRot, false, rotMat);
        gl.uniform1f(uZoom, zoom);
        gl.uniform1f(uAspect, canvas.width / canvas.height);
        gl.drawArrays(gl.TRIANGLES, 0, vertCount);
      };
    } else {
      const ctx = canvas.getContext('2d');
      let triangles = [];
      uploadMeshFn = () => {
        recomputeBounds();
        triangles = [];
        for (let i = 0; i + 8 < rawVerts.length; i += 9) {
          const a = [rawVerts[i] - cx, rawVerts[i + 1] - cy, rawVerts[i + 2] - cz];
          const b = [rawVerts[i + 3] - cx, rawVerts[i + 4] - cy, rawVerts[i + 5] - cz];
          const c = [rawVerts[i + 6] - cx, rawVerts[i + 7] - cy, rawVerts[i + 8] - cz];
          const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
          const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
          let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
          const len = Math.hypot(nx, ny, nz) || 1;
          triangles.push({ a, b, c, n: [nx / len, ny / len, nz / len] });
        }
      };
      uploadMeshFn();

      drawFrameFn = () => {
        drawGuidesOverlay();
        const W = canvas.width, H = canvas.height;
        ctx.clearRect(0, 0, W, H);
        const scale = 0.85 * zoom * (H / 2) * scaleNorm;
        const cyaw = Math.cos(yaw), syaw = Math.sin(yaw), cpitch = Math.cos(pitch), spitch = Math.sin(pitch);
        const rot = (p) => {
          const x1 = p[0] * cyaw - p[1] * syaw;
          const y1 = p[0] * syaw + p[1] * cyaw;
          return [x1, y1 * cpitch - p[2] * spitch, y1 * spitch + p[2] * cpitch];
        };
        const proj = [];
        for (const tri of triangles) {
          const pa = rot(tri.a), pb = rot(tri.b), pc = rot(tri.c), pn = rot(tri.n);
          const sxA = W / 2 + pa[0] * scale, syA = H / 2 - pa[2] * scale;
          const sxB = W / 2 + pb[0] * scale, syB = H / 2 - pb[2] * scale;
          const sxC = W / 2 + pc[0] * scale, syC = H / 2 - pc[2] * scale;
          if ((sxB - sxA) * (syC - syA) - (syB - syA) * (sxC - sxA) > 0.5) continue;
          const diff = Math.max(0.2, pn[0] * 0.42 - pn[1] * 0.55 + pn[2] * 0.72);
          proj.push({ sxA, syA, sxB, syB, sxC, syC, depth: (pa[1] + pb[1] + pc[1]) / 3, diff });
        }
        proj.sort((u, v) => v.depth - u.depth);
        for (const t of proj) {
          const shade = Math.round(135 + t.diff * 98);
          const col = `rgb(${shade},${shade + 4},${shade + 10})`;
          ctx.beginPath(); ctx.moveTo(t.sxA, t.syA); ctx.lineTo(t.sxB, t.syB); ctx.lineTo(t.sxC, t.syC); ctx.closePath();
          ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = col; ctx.lineWidth = 0.75; ctx.stroke();
        }
      };
    }

    gridToggleBtn.addEventListener('click', () => {
      showGuides = !showGuides;
      gridToggleBtn.classList.toggle('active', showGuides);
      drawFrameFn();
    });

    // Live parametric rebuild when user adjusts any part dimension
    let rebuildTimer = null;
    let rebuildAbort = null;
    const scheduleRebuild = () => {
      clearTimeout(rebuildTimer);
      rebuildTimer = setTimeout(async () => {
        if (rebuildAbort) rebuildAbort.abort();
        rebuildAbort = new AbortController();
        try {
          const resp = await fetch('/api/cad/rebuild', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: rebuildAbort.signal,
            body: JSON.stringify({
              title: currentData.title,
              preset: currentData.preset,
              units: currentData.units || 'mm',
              outputFormat: currentData.outputFormat || 'both',
              dimensions: currentDims,
              parts3d: currentData.parts3d,
              shapes2d: currentData.shapes2d
            })
          });
          if (!resp.ok) return;
          const json = await resp.json();
          if (json && json.cad) {
            currentData = {
              ...json.cad,
              parts3d: currentData.parts3d || json.cad.parts3d,
              shapes2d: currentData.shapes2d || json.cad.shapes2d
            };
            rawVerts = Array.isArray(currentData.meshVertices) ? currentData.meshVertices : [];
            uploadMeshFn();
            drawFrameFn();
          }
        } catch (err) {
          if (err.name !== 'AbortError') console.warn('CAD live rebuild error:', err);
        }
      }, 90);
    };

    for (const p of paramDefs) {
      const item = el('div', 'eva-cad-param-item');
      const top = el('div', 'eva-cad-param-top');
      const lbl = el('label', 'eva-cad-param-label', p.label);

      const inputWrap = el('div', 'eva-cad-param-valwrap');
      const numInput = document.createElement('input');
      numInput.type = 'number';
      numInput.className = 'eva-cad-num-input';
      numInput.min = String(p.min);
      numInput.max = String(p.max);
      numInput.step = String(p.step);
      numInput.value = String(currentDims[p.key] ?? p.value);

      const range = document.createElement('input');
      range.type = 'range';
      range.className = 'eva-cad-range';
      range.min = String(p.min);
      range.max = String(p.max);
      range.step = String(p.step);
      range.value = String(currentDims[p.key] ?? p.value);

      const unitEl = el('span', 'eva-cad-param-unit', p.unit || 'mm');
      inputWrap.append(numInput, unitEl);
      top.append(lbl, inputWrap);

      range.addEventListener('input', () => {
        const val = Number(range.value);
        numInput.value = String(val);
        currentDims[p.key] = val;
        scheduleRebuild();
      });

      numInput.addEventListener('change', () => {
        let val = Number(numInput.value);
        if (!Number.isFinite(val)) val = p.value;
        val = Math.max(p.min, Math.min(p.max, val));
        numInput.value = String(val);
        range.value = String(val);
        currentDims[p.key] = val;
        scheduleRebuild();
      });

      item.append(top, range);
      dimsGrid.appendChild(item);
    }

    let dragging = false;
    let lastX = 0, lastY = 0;

    canvas.addEventListener('pointerdown', (e) => {
      dragging = true;
      autoRotate = false;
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
      drawFrameFn();
    });
    canvas.addEventListener('pointerup', () => { dragging = false; });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      zoom = Math.max(0.45, Math.min(2.8, zoom * (e.deltaY > 0 ? 0.92 : 1.08)));
      drawFrameFn();
    }, { passive: false });

    function loop() {
      if (!document.body.contains(card)) return;
      if (autoRotate && !dragging) {
        yaw += 0.007;
        drawFrameFn();
      }
      requestAnimationFrame(loop);
    }

    drawFrameFn();
    requestAnimationFrame(loop);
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

    card.innerHTML = '';
    card.append(header, toolbar, slidersBar, stage);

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
