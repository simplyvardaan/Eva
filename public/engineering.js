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

  function encodeB64Json(obj) {
    try {
      const bytes = new TextEncoder().encode(JSON.stringify(obj));
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin);
    } catch (e) {
      return '';
    }
  }

  function defaultCfdPlaneForPreset(preset = '') {
    const p = String(preset || '').toLowerCase();
    if (p === 'aircraft' || p === 'drone' || p === 'laptop') return 'side_yz';
    if (p === 'car' || p === 'lamp' || p === 'robot_arm' || p === 'l_bracket') return 'side_xz';
    if (p === 'rocket') return 'axial_zx';
    if (p === 'airfoil') return 'top_xy';
    return 'front_xz';
  }

  function projectPointPlane(x, y, z, plane) {
    if (plane === 'side_yz') return [-y, z];
    if (plane === 'side_xz') return [-x, z];
    if (plane === 'axial_zx') return [-z, x];
    if (plane === 'top_xy') return [x, y];
    return [x, z];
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
    let zoom = 1.0;

    let rawVerts = Array.isArray(currentData.meshVertices) ? currentData.meshVertices : [];
    let bounds = currentData.bounds || { min: [-50, -50, 0], max: [50, 50, 20] };
    let cx = 0, cy = 0, cz = 0, span = 100, scaleNorm = 0.015;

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
      // Fit cleanly inside viewport across any orbit angle
      scaleNorm = 1.38 / span;
    };
    recomputeBounds();

    const header = el('div', 'eva-eng-header');
    const titleWrap = el('div', 'eva-eng-title-wrap');
    titleWrap.appendChild(el('h4', 'eva-eng-title', currentData.title || 'Parametric CAD Part'));

    const dlGroup = el('div', 'eva-eng-actions');
    const gridToggleBtn = el('button', 'eva-eng-btn active', 'Grid & Dims');
    let showGuides = true;
    const cfdToggleBtn = el('button', 'eva-eng-btn', 'Run CFD');
    const dxfBtn = el('button', 'eva-eng-btn eva-eng-btn-primary', 'Download .dxf');
    dxfBtn.addEventListener('click', () => downloadDataUrlAsFile(currentData.dxfDataUrl, currentData.dxfFileName || 'part.dxf'));
    const stlBtn = el('button', 'eva-eng-btn eva-eng-btn-accent', 'Download .stl');
    stlBtn.addEventListener('click', () => downloadDataUrlAsFile(currentData.stlDataUrl, currentData.stlFileName || 'part.stl'));
    dlGroup.append(gridToggleBtn, cfdToggleBtn, dxfBtn, stlBtn);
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

    const drawGuidesOverlay = () => {
      const { W, H, rotVec } = makeRotProj();
      gridCtx.clearRect(0, 0, W, H);
      hudCtx.clearRect(0, 0, W, H);
      if (!showGuides) return;

      const dark = isDarkMode();
      const dxSpan = Math.max(0.1, bounds.max[0] - bounds.min[0]);
      const dySpan = Math.max(0.1, bounds.max[1] - bounds.min[1]);
      const dzSpan = Math.max(0.1, bounds.max[2] - bounds.min[2]);

      // 1. Clean full-viewport engineering square grid (matches Studio CAD blueprint style)
      gridCtx.save();
      const cellPx = 45;
      gridCtx.lineWidth = 1;
      gridCtx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.09)' : 'rgba(71, 85, 105, 0.11)';
      for (let gx = (W / 2) % cellPx; gx < W; gx += cellPx) {
        gridCtx.beginPath();
        gridCtx.moveTo(gx, 0);
        gridCtx.lineTo(gx, H);
        gridCtx.stroke();
      }
      for (let gy = (H / 2) % cellPx; gy < H; gy += cellPx) {
        gridCtx.beginPath();
        gridCtx.moveTo(0, gy);
        gridCtx.lineTo(W, gy);
        gridCtx.stroke();
      }

      // Major viewport crosshairs
      gridCtx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(71, 85, 105, 0.18)';
      gridCtx.beginPath();
      gridCtx.moveTo(W / 2, 0); gridCtx.lineTo(W / 2, H);
      gridCtx.moveTo(0, H / 2); gridCtx.lineTo(W, H / 2);
      gridCtx.stroke();
      gridCtx.restore();

      // 2. HUD Layer (in front): Clean Top-Left X/Y/Z Dimensions Pill + Bottom-Left XYZ Triad
      const pillBg = dark ? 'rgba(15, 23, 42, 0.82)' : 'rgba(255, 255, 255, 0.9)';
      const pillBorder = dark ? 'rgba(148, 163, 184, 0.24)' : 'rgba(100, 116, 139, 0.28)';
      const textCol = dark ? '#e2e8f0' : '#0f172a';

      const segs = [
        { k: 'X ', col: dark ? '#f87171' : '#dc2626', v: `${dxSpan.toFixed(1)}` },
        { k: ' × Y ', col: dark ? '#4ade80' : '#16a34a', v: `${dySpan.toFixed(1)}` },
        { k: ' × Z ', col: dark ? '#60a5fa' : '#2563eb', v: `${dzSpan.toFixed(1)} mm` }
      ];
      hudCtx.save();
      hudCtx.font = '600 11.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      const totalTxt = `X ${dxSpan.toFixed(1)} × Y ${dySpan.toFixed(1)} × Z ${dzSpan.toFixed(1)} mm`;
      const bw = hudCtx.measureText(totalTxt).width + 18;
      hudCtx.fillStyle = pillBg;
      hudCtx.strokeStyle = pillBorder;
      hudCtx.lineWidth = 1;
      hudCtx.beginPath();
      if (hudCtx.roundRect) hudCtx.roundRect(14, 14, bw, 24, 6);
      else hudCtx.rect(14, 14, bw, 24);
      hudCtx.fill();
      hudCtx.stroke();

      let cursorX = 23;
      hudCtx.textAlign = 'left';
      hudCtx.textBaseline = 'middle';
      for (const s of segs) {
        const prefix = s.k.startsWith(' × ') ? ' × ' : '';
        const axisChar = s.k.replace(' × ', '').trim();
        if (prefix) {
          hudCtx.fillStyle = dark ? '#94a3b8' : '#64748b';
          hudCtx.fillText(prefix, cursorX, 26);
          cursorX += hudCtx.measureText(prefix).width;
        }
        hudCtx.fillStyle = s.col;
        hudCtx.fillText(axisChar + ' ', cursorX, 26);
        cursorX += hudCtx.measureText(axisChar + ' ').width;
        hudCtx.fillStyle = textCol;
        hudCtx.fillText(s.v, cursorX, 26);
        cursorX += hudCtx.measureText(s.v).width;
      }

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

    card.innerHTML = '';
    card.append(header, stage);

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

    let cfdNest = null;
    cfdToggleBtn.addEventListener('click', () => {
      if (!cfdNest) {
        cfdNest = el('div', 'eva-cad-cfd-nest');
        const cfdCard = el('div', 'eva-cfd-card');
        const presetStr = String(currentData.preset || 'custom');
        const defaultAoa = presetStr === 'aircraft' ? 6 : 0;
        const cfdCfg = {
          id: `cfd_cad_${Date.now()}`,
          title: `CFD Airflow — ${currentData.title || 'CAD Model'}`,
          geometry: 'cad_model',
          cadTitle: currentData.title || 'CAD Model',
          cadPreset: presetStr,
          viewPlane: defaultCfdPlaneForPreset(presetStr),
          cadVerts: rawVerts,
          cadBounds: bounds,
          inletSpeed: 1.8,
          viscosity: 0.0002,
          angleOfAttack: defaultAoa,
          visualMode: 'velocity'
        };
        cfdCard.dataset.cfdB64 = encodeB64Json(cfdCfg);
        cfdNest.appendChild(cfdCard);
        card.appendChild(cfdNest);
        hydrateCfdCard(cfdCard);
        cfdToggleBtn.classList.add('active');
        cfdToggleBtn.textContent = 'Hide CFD';
      } else {
        const isHidden = cfdNest.style.display === 'none';
        cfdNest.style.display = isHidden ? '' : 'none';
        cfdToggleBtn.classList.toggle('active', isHidden);
        cfdToggleBtn.textContent = isHidden ? 'Hide CFD' : 'Run CFD';
      }
    });

    // Subtle viewport zoom / reset controls inside bottom-right corner
    const camControls = el('div', 'eva-cad-cam-controls');
    const zoomOutBtn = el('button', 'eva-cad-cam-btn', '−');
    zoomOutBtn.title = 'Zoom Out';
    zoomOutBtn.addEventListener('click', () => {
      zoom = Math.max(0.45, zoom * 0.86);
      drawFrameFn();
    });
    const zoomInBtn = el('button', 'eva-cad-cam-btn', '+');
    zoomInBtn.title = 'Zoom In';
    zoomInBtn.addEventListener('click', () => {
      zoom = Math.min(2.6, zoom * 1.16);
      drawFrameFn();
    });
    const resetCamBtn = el('button', 'eva-cad-cam-btn eva-cad-cam-reset', 'Reset');
    resetCamBtn.title = 'Reset Camera';
    resetCamBtn.addEventListener('click', () => {
      yaw = 0.72;
      pitch = 0.48;
      zoom = 1.0;
      autoRotate = true;
      drawFrameFn();
    });
    camControls.append(zoomOutBtn, zoomInBtn, resetCamBtn);
    stageWrap.appendChild(camControls);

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
    canvas.addEventListener('dblclick', () => {
      yaw = 0.72;
      pitch = 0.48;
      zoom = 1.0;
      autoRotate = true;
      drawFrameFn();
    });
    // Require Ctrl/Meta (or pinch) for wheel zoom so scrolling chat over the card doesn't hijack zoom
    canvas.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoom = Math.max(0.45, Math.min(2.6, zoom * (e.deltaY > 0 ? 0.92 : 1.08)));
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

    let geometry = String(cfg.geometry || (cfg.cadVerts ? 'cad_model' : 'airfoil')).toLowerCase();
    let cadVerts = Array.isArray(cfg.cadVerts) ? cfg.cadVerts : null;
    let cadTitle = cfg.cadTitle || 'CAD Model';
    let viewPlane = String(cfg.viewPlane || defaultCfdPlaneForPreset(cfg.cadPreset || '')).toLowerCase();
    let inletSpeed = Number(cfg.inletSpeed) || 1.75;
    let viscosity = Number(cfg.viscosity) || 0.0002;
    let aoaDeg = Number.isFinite(Number(cfg.angleOfAttack)) ? Number(cfg.angleOfAttack) : (cadVerts ? 0 : 8);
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
      } else if (geomName === 'cad_model' && cadVerts && cadVerts.length >= 9) {
        const triCount = Math.floor(cadVerts.length / 9);
        const projPts = new Float32Array(triCount * 6);
        let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
        for (let t = 0; t < triCount; t++) {
          const o = t * 9;
          for (let k = 0; k < 3; k++) {
            const p2 = projectPointPlane(cadVerts[o + k * 3], cadVerts[o + k * 3 + 1], cadVerts[o + k * 3 + 2], viewPlane);
            projPts[t * 6 + k * 2] = p2[0];
            projPts[t * 6 + k * 2 + 1] = p2[1];
            if (p2[0] < minU) minU = p2[0];
            if (p2[0] > maxU) maxU = p2[0];
            if (p2[1] < minV) minV = p2[1];
            if (p2[1] > maxV) maxV = p2[1];
          }
        }
        const midU = (minU + maxU) * 0.5;
        const midV = (minV + maxV) * 0.5;
        const uSpan = Math.max(1e-3, maxU - minU);
        const vSpan = Math.max(1e-3, maxV - minV);
        const fitScale = Math.min((NX * 0.44) / uSpan, (NY * 0.66) / vSpan);
        const rad = (aoaDeg * Math.PI) / 180;
        const ca = Math.cos(rad), sa = Math.sin(rad);
        const txCenter = NX * 0.36;
        const tyCenter = NY * 0.5;

        const mapPt = (u0, v0) => {
          const du = u0 - midU;
          const dv = v0 - midV;
          const ru = du * ca + dv * sa;
          const rv = -du * sa + dv * ca;
          return [txCenter + ru * fitScale, tyCenter - rv * fitScale];
        };

        const stampSegment = (x0, y0, x1, y1) => {
          const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5));
          for (let s = 0; s <= steps; s++) {
            const gx = Math.round(x0 + ((x1 - x0) * s) / steps);
            const gy = Math.round(y0 + ((y1 - y0) * s) / steps);
            if (gx > 2 && gx < NX - 2 && gy > 1 && gy < NY - 1) solid[idx(gx, gy)] = 1;
          }
        };

        for (let t = 0; t < triCount; t++) {
          const p = t * 6;
          const a = mapPt(projPts[p], projPts[p + 1]);
          const b = mapPt(projPts[p + 2], projPts[p + 3]);
          const c = mapPt(projPts[p + 4], projPts[p + 5]);
          const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
          if (Math.abs(area) < 0.35) {
            stampSegment(a[0], a[1], b[0], b[1]);
            stampSegment(b[0], b[1], c[0], c[1]);
            stampSegment(c[0], c[1], a[0], a[1]);
            continue;
          }
          const xMin = Math.max(2, Math.floor(Math.min(a[0], b[0], c[0])));
          const xMax = Math.min(NX - 3, Math.ceil(Math.max(a[0], b[0], c[0])));
          const yMin = Math.max(1, Math.floor(Math.min(a[1], b[1], c[1])));
          const yMax = Math.min(NY - 2, Math.ceil(Math.max(a[1], b[1], c[1])));
          const sign = area > 0 ? 1 : -1;
          for (let gy = yMin; gy <= yMax; gy++) {
            for (let gx = xMin; gx <= xMax; gx++) {
              const px = gx + 0.5, py = gy + 0.5;
              const e0 = ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])) * sign;
              const e1 = ((c[0] - b[0]) * (py - b[1]) - (c[1] - b[1]) * (px - b[0])) * sign;
              const e2 = ((a[0] - c[0]) * (py - c[1]) - (a[1] - c[1]) * (px - c[0])) * sign;
              if (e0 >= -0.25 && e1 >= -0.25 && e2 >= -0.25) {
                solid[idx(gx, gy)] = 1;
              }
            }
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
    const geomOptions = [];
    if (cadVerts && cadVerts.length >= 9) {
      geomOptions.push(['cad_model', `CAD: ${cadTitle}`]);
    }
    geomOptions.push(
      ['airfoil', 'Airfoil Wing'],
      ['cylinder', 'Cylinder (Vortex Street)'],
      ['venturi', 'Venturi Nozzle'],
      ['square', 'Bluff Block'],
      ['car', 'Aerodynamic Vehicle'],
      ['custom', 'Empty Tunnel (Draw Walls)']
    );
    geomOptions.forEach(([val, lbl]) => {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = lbl;
      if (val === geometry) opt.selected = true;
      geomSelect.appendChild(opt);
    });
    toolbar.append(modePills, geomSelect);

    if (cadVerts && cadVerts.length >= 9) {
      const viewSelect = document.createElement('select');
      viewSelect.className = 'eva-cfd-select';
      [
        ['side_yz', 'Side View (Y-Z)'],
        ['side_xz', 'Profile View (X-Z)'],
        ['front_xz', 'Front View (X-Z)'],
        ['axial_zx', 'Axial View (Z-X)'],
        ['top_xy', 'Top View (X-Y)']
      ].forEach(([val, lbl]) => {
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = lbl;
        if (val === viewPlane) opt.selected = true;
        viewSelect.appendChild(opt);
      });
      viewSelect.addEventListener('change', () => {
        viewPlane = viewSelect.value;
        geometry = 'cad_model';
        geomSelect.value = 'cad_model';
        buildGeometryMask('cad_model');
        resetFlow();
      });
      toolbar.appendChild(viewSelect);
    }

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
    const aoaSlider = makeSlider(cadVerts ? 'Pitch / AoA' : 'Airfoil AoA', -20, 25, 1, aoaDeg, v0 => `${v0.toFixed(0)} deg`, (val) => {
      aoaDeg = val;
      if (geometry === 'airfoil' || geometry === 'cad_model') buildGeometryMask(geometry);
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

      // Live aerodynamic telemetry (Re, Vmax, surface pressure-integrated Cd & Cl)
      let fDrag = 0, fLift = 0, minSolidY = NY, maxSolidY = 0;
      for (let y = 2; y < NY - 2; y++) {
        for (let x = 2; x < NX - 2; x++) {
          const k = idx(x, y);
          if (!solid[k]) continue;
          if (y < minSolidY) minSolidY = y;
          if (y > maxSolidY) maxSolidY = y;
          if (!solid[k - 1]) fDrag += p[k - 1];
          if (!solid[k + 1]) fDrag -= p[k + 1];
          if (!solid[k + NX]) fLift += p[k + NX];
          if (!solid[k - NX]) fLift -= p[k - NX];
        }
      }
      const frontal = Math.max(4, maxSolidY - minSolidY);
      const qDyn = Math.max(0.2, 0.5 * inletSpeed * inletSpeed * frontal);
      const cd = Math.abs(fDrag / qDyn).toFixed(2);
      const cl = (fLift / qDyn).toFixed(2);
      const re = Math.round((inletSpeed * 0.35) / Math.max(1e-5, viscosity));
      telemetry.textContent = `Re = ${re.toLocaleString()} • Vmax = ${maxVel.toFixed(2)} m/s • Cd ≈ ${cd} • Cl ≈ ${cl}`;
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

  async function parseUploadedCadFile(file) {
    const filename = String(file?.name || 'uploaded.stl');
    const ext = String(filename.split('.').pop() || 'stl').toLowerCase();
    const baseTitle = filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 70) || 'Uploaded CAD Model';
    const rawVerts = [];
    const dxfEntities = [];
    let originalTriangleCount = 0;

    const downsample = (allV, maxTris = 2400) => {
      const total = Math.floor(allV.length / 9);
      if (total <= maxTris) return allV;
      const step = total / maxTris;
      const out = [];
      for (let i = 0; i < maxTris; i++) {
        const t = Math.min(total - 1, Math.floor(i * step)) * 9;
        out.push(allV[t], allV[t + 1], allV[t + 2], allV[t + 3], allV[t + 4], allV[t + 5], allV[t + 6], allV[t + 7], allV[t + 8]);
      }
      return out;
    };

    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);

    if (ext === 'stl') {
      let parsedBin = false;
      if (buf.byteLength >= 84) {
        const dv = new DataView(buf);
        const triCount = dv.getUint32(80, true);
        const expected = 84 + triCount * 50;
        const head = new TextDecoder('utf-8').decode(bytes.slice(0, Math.min(512, bytes.length)));
        const looksAscii = head.trim().toLowerCase().startsWith('solid') && head.includes('facet normal');
        if (triCount > 0 && triCount < 5000000 && (!looksAscii || Math.abs(expected - buf.byteLength) <= 4)) {
          originalTriangleCount = triCount;
          const maxKeep = 2400;
          const stride = Math.max(1, triCount / maxKeep);
          const count = Math.min(triCount, maxKeep);
          for (let i = 0; i < count; i++) {
            const triIdx = Math.min(triCount - 1, Math.floor(i * stride));
            const off = 84 + triIdx * 50;
            if (off + 48 > buf.byteLength) break;
            rawVerts.push(
              Number(dv.getFloat32(off + 12, true).toFixed(3)), Number(dv.getFloat32(off + 16, true).toFixed(3)), Number(dv.getFloat32(off + 20, true).toFixed(3)),
              Number(dv.getFloat32(off + 24, true).toFixed(3)), Number(dv.getFloat32(off + 28, true).toFixed(3)), Number(dv.getFloat32(off + 32, true).toFixed(3)),
              Number(dv.getFloat32(off + 36, true).toFixed(3)), Number(dv.getFloat32(off + 40, true).toFixed(3)), Number(dv.getFloat32(off + 44, true).toFixed(3))
            );
          }
          parsedBin = true;
        }
      }
      if (!parsedBin) {
        const text = new TextDecoder('utf-8').decode(bytes);
        const vRe = /vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)/gi;
        const allV = [];
        let m;
        while ((m = vRe.exec(text)) !== null) {
          allV.push(Number(m[1]), Number(m[2]), Number(m[3]));
        }
        originalTriangleCount = Math.floor(allV.length / 9);
        for (const n0 of downsample(allV, 2400)) rawVerts.push(Number(n0.toFixed(3)));
      }
    } else if (ext === 'obj') {
      const text = new TextDecoder('utf-8').decode(bytes);
      const objVerts = [];
      const faces = [];
      for (const lineRaw of text.split(/\r?\n/)) {
        const line = lineRaw.trim();
        if (!line || line.startsWith('#')) continue;
        if (line.startsWith('v ')) {
          const parts = line.split(/\s+/);
          if (parts.length >= 4) objVerts.push([Number(parts[1]) || 0, Number(parts[2]) || 0, Number(parts[3]) || 0]);
        } else if (line.startsWith('f ')) {
          const parts = line.split(/\s+/).slice(1);
          const idxs = parts.map(tok => {
            const vi = parseInt(tok.split('/')[0], 10);
            return vi < 0 ? objVerts.length + vi : vi - 1;
          }).filter(id => id >= 0 && id < objVerts.length);
          for (let k = 1; k + 1 < idxs.length; k++) faces.push([idxs[0], idxs[k], idxs[k + 1]]);
        }
      }
      originalTriangleCount = faces.length;
      const allV = [];
      for (const [ia, ib, ic] of faces) allV.push(...objVerts[ia], ...objVerts[ib], ...objVerts[ic]);
      for (const n0 of downsample(allV, 2400)) rawVerts.push(Number(n0.toFixed(3)));
    } else if (ext === 'dxf') {
      const text = new TextDecoder('utf-8').decode(bytes);
      // Small text DXF: send base64 directly to server parser OR parse basic entities
      if (file.size < 2500000) {
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        return { rawBase64: btoa(bin), fileName: filename, ext, title: baseTitle, isRawDxf: true };
      }
      void text;
    }

    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i + 2 < rawVerts.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        if (rawVerts[i + k] < min[k]) min[k] = rawVerts[i + k];
        if (rawVerts[i + k] > max[k]) max[k] = rawVerts[i + k];
      }
    }
    const bounds = Number.isFinite(min[0]) ? { min, max } : { min: [-25, -25, 0], max: [25, 25, 10] };

    return {
      title: baseTitle,
      fileName: filename,
      ext,
      preset: 'uploaded',
      originalTriangleCount,
      meshVertices: rawVerts,
      bounds,
      dxfEntities
    };
  }

  function scan(root = document) {
    root.querySelectorAll('.eva-cad-card').forEach(hydrateCadCard);
    root.querySelectorAll('.eva-cfd-card').forEach(hydrateCfdCard);
  }

  window.EvaEngineering = { scan, parseUploadedCadFile };
})();
