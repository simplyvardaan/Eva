/**
 * Parametric 2D AutoCAD (.dxf R12) & 3D Mesh (.stl) Engineering CAD Engine
 * Pure JavaScript geometry kernel — works locally and on serverless (Vercel) with zero native dependencies.
 */

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function num(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function fmt(n) {
  return Number(n).toFixed(4);
}

// ==========================================================================
// 2D AUTOCAD DXF (AC1009 / R12 ASCII) BUILDER
// ==========================================================================
class DxfBuilder {
  constructor() {
    this.entities = [];
    this.minX = Infinity;
    this.minY = Infinity;
    this.maxX = -Infinity;
    this.maxY = -Infinity;
  }

  track(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < this.minX) this.minX = x;
    if (y < this.minY) this.minY = y;
    if (x > this.maxX) this.maxX = x;
    if (y > this.maxY) this.maxY = y;
  }

  line(x1, y1, x2, y2, layer = 'OUTLINE') {
    this.track(x1, y1);
    this.track(x2, y2);
    this.entities.push({ type: 'LINE', layer, x1, y1, x2, y2 });
  }

  rect(x, y, w, h, layer = 'OUTLINE') {
    this.line(x, y, x + w, y, layer);
    this.line(x + w, y, x + w, y + h, layer);
    this.line(x + w, y + h, x, y + h, layer);
    this.line(x, y + h, x, y, layer);
  }

  circle(cx, cy, r, layer = 'OUTLINE') {
    this.track(cx - r, cy - r);
    this.track(cx + r, cy + r);
    this.entities.push({ type: 'CIRCLE', layer, cx, cy, r });
  }

  arc(cx, cy, r, startDeg, endDeg, layer = 'OUTLINE') {
    this.track(cx - r, cy - r);
    this.track(cx + r, cy + r);
    this.entities.push({ type: 'ARC', layer, cx, cy, r, startDeg, endDeg });
  }

  polyline(points, closed = true, layer = 'OUTLINE') {
    if (!Array.isArray(points) || points.length < 2) return;
    for (const pt of points) this.track(pt[0], pt[1]);
    this.entities.push({ type: 'POLYLINE', layer, points, closed });
  }

  text(x, y, content, height = 3.5, layer = 'TEXT') {
    this.track(x, y);
    this.entities.push({
      type: 'TEXT',
      layer,
      x,
      y,
      height,
      text: String(content || '').replace(/[\r\n]/g, ' ').slice(0, 120)
    });
  }

  dimension(x1, y1, x2, y2, offset = 10, label = '') {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) return;
    const nx = (-dy / len) * offset;
    const ny = (dx / len) * offset;
    const px1 = x1 + nx;
    const py1 = y1 + ny;
    const px2 = x2 + nx;
    const py2 = y2 + ny;
    this.line(x1, y1, px1, py1, 'DIMENSIONS');
    this.line(x2, y2, px2, py2, 'DIMENSIONS');
    this.line(px1, py1, px2, py2, 'DIMENSIONS');
    const txt = label || `${len.toFixed(1)} mm`;
    this.text((px1 + px2) / 2 - txt.length * 0.8, (py1 + py2) / 2 + 1.8, txt, 2.8, 'DIMENSIONS');
  }

  crosshair(cx, cy, size, layer = 'CENTERLINES') {
    this.line(cx - size, cy, cx + size, cy, layer);
    this.line(cx, cy - size, cx, cy + size, layer);
  }

  toDxfString() {
    const minX = Number.isFinite(this.minX) ? this.minX - 10 : -50;
    const minY = Number.isFinite(this.minY) ? this.minY - 10 : -50;
    const maxX = Number.isFinite(this.maxX) ? this.maxX + 10 : 50;
    const maxY = Number.isFinite(this.maxY) ? this.maxY + 10 : 50;

    const out = [
      '0', 'SECTION',
      '2', 'HEADER',
      '9', '$ACADVER', '1', 'AC1009',
      '9', '$INSUNITS', '70', '4',
      '9', '$EXTMIN', '10', fmt(minX), '20', fmt(minY), '30', '0.0',
      '9', '$EXTMAX', '10', fmt(maxX), '20', fmt(maxY), '30', '0.0',
      '0', 'ENDSEC',
      '0', 'SECTION',
      '2', 'TABLES',
      '0', 'TABLE', '2', 'LTYPE', '70', '2',
      '0', 'LTYPE', '2', 'CONTINUOUS', '70', '0', '3', 'Solid line', '72', '65', '73', '0', '40', '0.0',
      '0', 'LTYPE', '2', 'DASHED', '70', '0', '3', 'Dashed __ __ __', '72', '65', '73', '2', '40', '6.0', '49', '4.0', '49', '-2.0',
      '0', 'ENDTAB',
      '0', 'TABLE', '2', 'LAYER', '70', '5',
      '0', 'LAYER', '2', 'OUTLINE', '70', '0', '62', '7', '6', 'CONTINUOUS',
      '0', 'LAYER', '2', 'HOLES', '70', '0', '62', '3', '6', 'CONTINUOUS',
      '0', 'LAYER', '2', 'CENTERLINES', '70', '0', '62', '1', '6', 'DASHED',
      '0', 'LAYER', '2', 'DIMENSIONS', '70', '0', '62', '4', '6', 'CONTINUOUS',
      '0', 'LAYER', '2', 'TEXT', '70', '0', '62', '2', '6', 'CONTINUOUS',
      '0', 'ENDTAB',
      '0', 'ENDSEC',
      '0', 'SECTION',
      '2', 'ENTITIES'
    ];

    for (const e of this.entities) {
      if (e.type === 'LINE') {
        out.push(
          '0', 'LINE', '8', e.layer,
          '10', fmt(e.x1), '20', fmt(e.y1), '30', '0.0',
          '11', fmt(e.x2), '21', fmt(e.y2), '31', '0.0'
        );
      } else if (e.type === 'CIRCLE') {
        out.push(
          '0', 'CIRCLE', '8', e.layer,
          '10', fmt(e.cx), '20', fmt(e.cy), '30', '0.0',
          '40', fmt(e.r)
        );
      } else if (e.type === 'ARC') {
        out.push(
          '0', 'ARC', '8', e.layer,
          '10', fmt(e.cx), '20', fmt(e.cy), '30', '0.0',
          '40', fmt(e.r),
          '50', fmt(e.startDeg), '51', fmt(e.endDeg)
        );
      } else if (e.type === 'POLYLINE') {
        out.push(
          '0', 'POLYLINE', '8', e.layer,
          '66', '1',
          '70', e.closed ? '1' : '0'
        );
        for (const pt of e.points) {
          out.push(
            '0', 'VERTEX', '8', e.layer,
            '10', fmt(pt[0]), '20', fmt(pt[1]), '30', '0.0'
          );
        }
        out.push('0', 'SEQEND', '8', e.layer);
      } else if (e.type === 'TEXT') {
        out.push(
          '0', 'TEXT', '8', e.layer,
          '10', fmt(e.x), '20', fmt(e.y), '30', '0.0',
          '40', fmt(e.height),
          '1', e.text
        );
      }
    }

    out.push('0', 'ENDSEC', '0', 'EOF');
    return out.join('\n');
  }
}

// ==========================================================================
// 3D TRIANGLE MESH & STL BUILDER
// ==========================================================================
function makeTransformMat({ x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0 } = {}) {
  const rxr = (Number(rx) * Math.PI) / 180;
  const ryr = (Number(ry) * Math.PI) / 180;
  const rzr = (Number(rz) * Math.PI) / 180;
  const cx = Math.cos(rxr), sx = Math.sin(rxr);
  const cy = Math.cos(ryr), sy = Math.sin(ryr);
  const cz = Math.cos(rzr), sz = Math.sin(rzr);
  // R = Rz * Ry * Rx, combined with translation (x, y, z)
  return [
    cy * cz, cz * sx * sy - cx * sz, cx * cz * sy + sx * sz, Number(x) || 0,
    cy * sz, cx * cz + sx * sy * sz, cx * sy * sz - cz * sx, Number(y) || 0,
    -sy,     cy * sx,                cx * cy,                Number(z) || 0,
    0,       0,                      0,                      1
  ];
}

function mulMat4(a, b) {
  const out = new Array(16).fill(0);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      out[r * 4 + c] =
        a[r * 4 + 0] * b[0 * 4 + c] +
        a[r * 4 + 1] * b[1 * 4 + c] +
        a[r * 4 + 2] * b[2 * 4 + c] +
        a[r * 4 + 3] * b[3 * 4 + c];
    }
  }
  return out;
}

class StlBuilder {
  constructor(name = 'eva_cad_part') {
    this.name = String(name || 'eva_cad_part').replace(/[^a-zA-Z0-9_-]/g, '_');
    this.triangles = [];
    this.mat = null;
  }

  transformPt(v) {
    const m = this.mat;
    if (!m) return v;
    const x = v[0], y = v[1], z = v[2];
    return [
      m[0] * x + m[1] * y + m[2] * z + m[3],
      m[4] * x + m[5] * y + m[6] * z + m[7],
      m[8] * x + m[9] * y + m[10] * z + m[11]
    ];
  }

  withTransform(opts = {}, fn) {
    const prev = this.mat;
    const local = makeTransformMat(opts);
    this.mat = prev ? mulMat4(prev, local) : local;
    try {
      fn();
    } finally {
      this.mat = prev;
    }
  }

  addTriangle(a0, b0, c0) {
    const a = this.transformPt(a0);
    const b = this.transformPt(b0);
    const c = this.transformPt(c0);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-8) return;
    nx /= len; ny /= len; nz /= len;
    this.triangles.push({ n: [nx, ny, nz], a, b, c });
  }

  addQuad(a, b, c, d) {
    this.addTriangle(a, b, c);
    this.addTriangle(a, c, d);
  }

  addBox(cx, cy, cz, sx, sy, sz) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const x0 = cx - hx, x1 = cx + hx;
    const y0 = cy - hy, y1 = cy + hy;
    const z0 = cz - hz, z1 = cz + hz;
    // Top (+Z) and Bottom (-Z)
    this.addQuad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    this.addQuad([x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]);
    // Front (-Y) and Back (+Y)
    this.addQuad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    this.addQuad([x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]);
    // Left (-X) and Right (+X)
    this.addQuad([x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]);
    this.addQuad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]);
  }

  addCylinder(cx, cy, z0, z1, radius, segments = 32) {
    if (radius <= 0 || z1 <= z0) return;
    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const x0 = cx + Math.cos(a0) * radius;
      const y0 = cy + Math.sin(a0) * radius;
      const x1 = cx + Math.cos(a1) * radius;
      const y1 = cy + Math.sin(a1) * radius;
      this.addTriangle([cx, cy, z1], [x0, y0, z1], [x1, y1, z1]);
      this.addTriangle([cx, cy, z0], [x1, y1, z0], [x0, y0, z0]);
      this.addQuad([x0, y0, z0], [x1, y1, z0], [x1, y1, z1], [x0, y0, z1]);
    }
  }

  addAnnularRing(cx, cy, z0, z1, innerR, outerR, segments = 36) {
    if (outerR <= innerR || z1 <= z0) return;
    if (innerR <= 1e-4) {
      this.addCylinder(cx, cy, z0, z1, outerR, segments);
      return;
    }
    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);
      const ox0 = cx + c0 * outerR, oy0 = cy + s0 * outerR;
      const ox1 = cx + c1 * outerR, oy1 = cy + s1 * outerR;
      const ix0 = cx + c0 * innerR, iy0 = cy + s0 * innerR;
      const ix1 = cx + c1 * innerR, iy1 = cy + s1 * innerR;
      // Top & bottom annular faces
      this.addQuad([ix0, iy0, z1], [ox0, oy0, z1], [ox1, oy1, z1], [ix1, iy1, z1]);
      this.addQuad([ox0, oy0, z0], [ix0, iy0, z0], [ix1, iy1, z0], [ox1, oy1, z0]);
      // Outer & inner walls
      this.addQuad([ox0, oy0, z0], [ox1, oy1, z0], [ox1, oy1, z1], [ox0, oy0, z1]);
      this.addQuad([ix1, iy1, z0], [ix0, iy0, z0], [ix0, iy0, z1], [ix1, iy1, z1]);
    }
  }

  addCone(cx, cy, z0, z1, rBottom, rTop = 0, segments = 28) {
    for (let i = 0; i < segments; i++) {
      const a0 = (i / segments) * Math.PI * 2;
      const a1 = ((i + 1) / segments) * Math.PI * 2;
      const bx0 = cx + Math.cos(a0) * rBottom, by0 = cy + Math.sin(a0) * rBottom;
      const bx1 = cx + Math.cos(a1) * rBottom, by1 = cy + Math.sin(a1) * rBottom;
      this.addTriangle([cx, cy, z0], [bx1, by1, z0], [bx0, by0, z0]);
      if (rTop <= 1e-4) {
        this.addTriangle([bx0, by0, z0], [bx1, by1, z0], [cx, cy, z1]);
      } else {
        const tx0 = cx + Math.cos(a0) * rTop, ty0 = cy + Math.sin(a0) * rTop;
        const tx1 = cx + Math.cos(a1) * rTop, ty1 = cy + Math.sin(a1) * rTop;
        this.addTriangle([cx, cy, z1], [tx0, ty0, z1], [tx1, ty1, z1]);
        this.addQuad([bx0, by0, z0], [bx1, by1, z0], [tx1, ty1, z1], [tx0, ty0, z1]);
      }
    }
  }

  addSphere(cx, cy, cz, r, latSteps = 12, lonSteps = 20) {
    for (let lat = 0; lat < latSteps; lat++) {
      const t0 = (lat / latSteps) * Math.PI;
      const t1 = ((lat + 1) / latSteps) * Math.PI;
      for (let lon = 0; lon < lonSteps; lon++) {
        const p0 = (lon / lonSteps) * Math.PI * 2;
        const p1 = ((lon + 1) / lonSteps) * Math.PI * 2;
        const pt = (t, p) => [
          cx + r * Math.sin(t) * Math.cos(p),
          cy + r * Math.sin(t) * Math.sin(p),
          cz + r * Math.cos(t)
        ];
        const v00 = pt(t0, p0), v10 = pt(t1, p0), v11 = pt(t1, p1), v01 = pt(t0, p1);
        if (lat > 0) this.addTriangle(v00, v10, v01);
        if (lat < latSteps - 1) this.addTriangle(v01, v10, v11);
      }
    }
  }

  /**
   * Circular tube or torus arc around local Z axis in XY plane
   */
  addTorusArc(majorR = 30, minorR = 6, startDeg = 0, endDeg = 360, majorSegs = 32, minorSegs = 14) {
    const sRad = (startDeg * Math.PI) / 180;
    const eRad = (endDeg * Math.PI) / 180;
    const isClosed = Math.abs(endDeg - startDeg) >= 359.5;
    const ringPt = (u, v) => [
      (majorR + minorR * Math.cos(v)) * Math.cos(u),
      (majorR + minorR * Math.cos(v)) * Math.sin(u),
      minorR * Math.sin(v)
    ];

    for (let i = 0; i < majorSegs; i++) {
      const u0 = sRad + (i / majorSegs) * (eRad - sRad);
      const u1 = sRad + ((i + 1) / majorSegs) * (eRad - sRad);
      for (let j = 0; j < minorSegs; j++) {
        const v0 = (j / minorSegs) * Math.PI * 2;
        const v1 = ((j + 1) / minorSegs) * Math.PI * 2;
        this.addQuad(ringPt(u0, v0), ringPt(u1, v0), ringPt(u1, v1), ringPt(u0, v1));
      }
    }

    if (!isClosed) {
      for (const [ang, flip] of [[sRad, true], [eRad, false]]) {
        const cPt = [majorR * Math.cos(ang), majorR * Math.sin(ang), 0];
        for (let j = 0; j < minorSegs; j++) {
          const v0 = (j / minorSegs) * Math.PI * 2;
          const v1 = ((j + 1) / minorSegs) * Math.PI * 2;
          const p0 = ringPt(ang, v0);
          const p1 = ringPt(ang, v1);
          if (flip) this.addTriangle(cPt, p1, p0);
          else this.addTriangle(cPt, p0, p1);
        }
      }
    }
  }

  /**
   * Curved rectangular strap/band along circular arc in XY plane (ideal for headbands, handles, arches)
   */
  addArcBand(radius = 75, thickness = 5, width = 22, startDeg = 15, endDeg = 165, segs = 28) {
    const sRad = (startDeg * Math.PI) / 180;
    const eRad = (endDeg * Math.PI) / 180;
    const ri = Math.max(2, radius - thickness / 2);
    const ro = radius + thickness / 2;
    const hz = width / 2;
    const sec = (a) => [
      [Math.cos(a) * ri, Math.sin(a) * ri, -hz],
      [Math.cos(a) * ro, Math.sin(a) * ro, -hz],
      [Math.cos(a) * ro, Math.sin(a) * ro, hz],
      [Math.cos(a) * ri, Math.sin(a) * ri, hz]
    ];
    for (let i = 0; i < segs; i++) {
      const a0 = sRad + (i / segs) * (eRad - sRad);
      const a1 = sRad + ((i + 1) / segs) * (eRad - sRad);
      const q0 = sec(a0), q1 = sec(a1);
      this.addQuad(q0[1], q1[1], q1[2], q0[2]); // outer
      this.addQuad(q1[0], q0[0], q0[3], q1[3]); // inner
      this.addQuad(q0[3], q0[2], q1[2], q1[3]); // +Z side
      this.addQuad(q0[0], q1[0], q1[1], q0[1]); // -Z side
    }
    const qs = sec(sRad), qe = sec(eRad);
    this.addQuad(qs[0], qs[3], qs[2], qs[1]);
    this.addQuad(qe[0], qe[1], qe[2], qe[3]);
  }

  /**
   * Smooth multi-station surface loft across closed 3D rings [ [[x,y,z], ...], ... ]
   */
  addLoft(rings, closeCaps = true) {
    if (!Array.isArray(rings) || rings.length < 2) return;
    const m = rings[0].length;
    if (m < 3) return;
    for (let i = 0; i < rings.length - 1; i++) {
      const r0 = rings[i];
      const r1 = rings[i + 1];
      for (let j = 0; j < m; j++) {
        const jn = (j + 1) % m;
        this.addQuad(r0[j], r1[j], r1[jn], r0[jn]);
      }
    }
    if (closeCaps) {
      const first = rings[0];
      const last = rings[rings.length - 1];
      const centroid = (ring) => {
        let cx = 0, cy = 0, cz = 0;
        for (const p of ring) { cx += p[0]; cy += p[1]; cz += p[2]; }
        return [cx / ring.length, cy / ring.length, cz / ring.length];
      };
      const c0 = centroid(first);
      const c1 = centroid(last);
      for (let j = 0; j < m; j++) {
        const jn = (j + 1) % m;
        this.addTriangle(c0, first[jn], first[j]);
        this.addTriangle(c1, last[j], last[jn]);
      }
    }
  }

  /**
   * Revolved solid around local Z axis from 2D [r, z] profile points
   */
  addLathe(profile, segments = 28) {
    if (!Array.isArray(profile) || profile.length < 2) return;
    for (let i = 0; i < profile.length - 1; i++) {
      const r0 = Math.max(0, Number(profile[i][0]) || 0);
      const z0 = Number(profile[i][1]) || 0;
      const r1 = Math.max(0, Number(profile[i + 1][0]) || 0);
      const z1 = Number(profile[i + 1][1]) || 0;
      if (r0 <= 1e-4 && r1 <= 1e-4) continue;
      for (let s = 0; s < segments; s++) {
        const a0 = (s / segments) * Math.PI * 2;
        const a1 = ((s + 1) / segments) * Math.PI * 2;
        const p00 = [Math.cos(a0) * r0, Math.sin(a0) * r0, z0];
        const p10 = [Math.cos(a1) * r0, Math.sin(a1) * r0, z0];
        const p11 = [Math.cos(a1) * r1, Math.sin(a1) * r1, z1];
        const p01 = [Math.cos(a0) * r1, Math.sin(a0) * r1, z1];
        if (r0 <= 1e-4) {
          this.addTriangle(p00, p11, p01);
        } else if (r1 <= 1e-4) {
          this.addTriangle(p00, p10, p01);
        } else {
          this.addQuad(p00, p10, p11, p01);
        }
      }
    }
  }

  /**
   * Extrude a clean CCW 2D polygon loop [ [x,y], ... ] from z0 to z1.
   * For star-shaped or convex profiles (gears, airfoils, rings with center point), supports optional innerLoop or centroid fan.
   */
  addExtrudedProfile(outerPoints, z0, z1, innerRadius = 0) {
    const n = outerPoints.length;
    if (n < 3) return;
    // Side walls
    for (let i = 0; i < n; i++) {
      const p0 = outerPoints[i];
      const p1 = outerPoints[(i + 1) % n];
      this.addQuad([p0[0], p0[1], z0], [p1[0], p1[1], z0], [p1[0], p1[1], z1], [p0[0], p0[1], z1]);
    }
    if (innerRadius > 1e-4) {
      // Connect each outer segment radially to matching inner circle point
      for (let i = 0; i < n; i++) {
        const p0 = outerPoints[i];
        const p1 = outerPoints[(i + 1) % n];
        const a0 = Math.atan2(p0[1], p0[0]);
        const a1 = Math.atan2(p1[1], p1[0]);
        const ix0 = Math.cos(a0) * innerRadius, iy0 = Math.sin(a0) * innerRadius;
        const ix1 = Math.cos(a1) * innerRadius, iy1 = Math.sin(a1) * innerRadius;
        this.addQuad([ix0, iy0, z1], [p0[0], p0[1], z1], [p1[0], p1[1], z1], [ix1, iy1, z1]);
        this.addQuad([p0[0], p0[1], z0], [ix0, iy0, z0], [ix1, iy1, z0], [p1[0], p1[1], z0]);
        this.addQuad([ix1, iy1, z0], [ix0, iy0, z0], [ix0, iy0, z1], [ix1, iy1, z1]);
      }
    } else {
      // Signed-area centroid fan (works cleanly for convex and airfoil sections)
      let cx = 0, cy = 0;
      for (const p of outerPoints) { cx += p[0]; cy += p[1]; }
      cx /= n; cy /= n;
      for (let i = 0; i < n; i++) {
        const p0 = outerPoints[i];
        const p1 = outerPoints[(i + 1) % n];
        this.addTriangle([cx, cy, z1], [p0[0], p0[1], z1], [p1[0], p1[1], z1]);
        this.addTriangle([cx, cy, z0], [p1[0], p1[1], z0], [p0[0], p0[1], z0]);
      }
    }
  }

  getBounds() {
    let min = [Infinity, Infinity, Infinity];
    let max = [-Infinity, -Infinity, -Infinity];
    for (const tri of this.triangles) {
      for (const v of [tri.a, tri.b, tri.c]) {
        for (let k = 0; k < 3; k++) {
          if (v[k] < min[k]) min[k] = v[k];
          if (v[k] > max[k]) max[k] = v[k];
        }
      }
    }
    if (!Number.isFinite(min[0])) return { min: [0, 0, 0], max: [0, 0, 0] };
    return { min, max };
  }

  toAsciiStl() {
    const lines = [`solid ${this.name}`];
    for (const t of this.triangles) {
      lines.push(`  facet normal ${t.n[0].toFixed(6)} ${t.n[1].toFixed(6)} ${t.n[2].toFixed(6)}`);
      lines.push('    outer loop');
      lines.push(`      vertex ${t.a[0].toFixed(4)} ${t.a[1].toFixed(4)} ${t.a[2].toFixed(4)}`);
      lines.push(`      vertex ${t.b[0].toFixed(4)} ${t.b[1].toFixed(4)} ${t.b[2].toFixed(4)}`);
      lines.push(`      vertex ${t.c[0].toFixed(4)} ${t.c[1].toFixed(4)} ${t.c[2].toFixed(4)}`);
      lines.push('    endloop');
      lines.push('  endfacet');
    }
    lines.push(`endsolid ${this.name}`);
    return lines.join('\n');
  }

  toCompactPreviewMesh() {
    // Compact flat float array [v0x,v0y,v0z,v1x,v1y,v1z,v2x,v2y,v2z,...] rounded to 2 decimals for tiny payload
    const verts = [];
    for (const t of this.triangles) {
      verts.push(
        Number(t.a[0].toFixed(2)), Number(t.a[1].toFixed(2)), Number(t.a[2].toFixed(2)),
        Number(t.b[0].toFixed(2)), Number(t.b[1].toFixed(2)), Number(t.b[2].toFixed(2)),
        Number(t.c[0].toFixed(2)), Number(t.c[1].toFixed(2)), Number(t.c[2].toFixed(2))
      );
    }
    return verts;
  }
}

// ==========================================================================
// PARAMETRIC ENGINEERING GENERATORS
// ==========================================================================

function buildSpurGear(dims, dxf, stl, title) {
  const teeth = Math.round(clamp(num(dims.teeth, 20), 8, 60));
  const od = num(dims.outerDiameter, 90);
  const outerR = od / 2;
  const pitchR = (outerR * teeth) / (teeth + 2);
  const rootR = Math.max(8, pitchR - (outerR - pitchR) * 1.15);
  const boreR = clamp(num(dims.boreDiameter, od * 0.22) / 2, 3, rootR - 4);
  const thickness = num(dims.thickness, 14);

  const pts = [];
  for (let i = 0; i < teeth; i++) {
    const base = (i / teeth) * Math.PI * 2;
    const step = (Math.PI * 2) / teeth;
    pts.push([Math.cos(base) * rootR, Math.sin(base) * rootR]);
    pts.push([Math.cos(base + step * 0.16) * rootR, Math.sin(base + step * 0.16) * rootR]);
    pts.push([Math.cos(base + step * 0.26) * outerR, Math.sin(base + step * 0.26) * outerR]);
    pts.push([Math.cos(base + step * 0.50) * outerR, Math.sin(base + step * 0.50) * outerR]);
    pts.push([Math.cos(base + step * 0.60) * rootR, Math.sin(base + step * 0.60) * rootR]);
  }

  // 2D DXF
  dxf.polyline(pts, true, 'OUTLINE');
  dxf.circle(0, 0, pitchR, 'CENTERLINES');
  dxf.circle(0, 0, boreR, 'HOLES');
  dxf.crosshair(0, 0, outerR + 8, 'CENTERLINES');
  dxf.dimension(-outerR, 0, outerR, 0, outerR + 12, `OD ${od.toFixed(1)} mm (${teeth}T)`);
  dxf.text(-outerR, -outerR - 14, `${title} | Bore ${(boreR * 2).toFixed(1)}mm | T=${thickness}mm`, 3.2);

  // 3D STL
  stl.addExtrudedProfile(pts, 0, thickness, boreR);
  return { summary: `${teeth}-tooth spur gear, OD ${od}mm, bore ${(boreR * 2).toFixed(1)}mm, thickness ${thickness}mm` };
}

function buildFlange(dims, dxf, stl, title) {
  const od = num(dims.outerDiameter, 120);
  const outerR = od / 2;
  const boreR = clamp(num(dims.boreDiameter, 40) / 2, 4, outerR - 18);
  const bcd = clamp(num(dims.boltCircleDiameter, (od + boreR * 2) * 0.52), boreR * 2 + 12, od - 10);
  const bcdR = bcd / 2;
  const boltCount = Math.round(clamp(num(dims.boltCount, 6), 3, 16));
  const boltHoleR = clamp(num(dims.boltHoleDiameter, 10) / 2, 1.5, 14);
  const thickness = num(dims.thickness, 12);
  const hubHeight = num(dims.hubHeight, thickness + 10);
  const hubOuterR = clamp(boreR + (bcdR - boreR) * 0.55, boreR + 5, bcdR - boltHoleR - 2);

  dxf.circle(0, 0, outerR, 'OUTLINE');
  dxf.circle(0, 0, hubOuterR, 'OUTLINE');
  dxf.circle(0, 0, boreR, 'HOLES');
  dxf.circle(0, 0, bcdR, 'CENTERLINES');
  dxf.crosshair(0, 0, outerR + 8, 'CENTERLINES');
  for (let i = 0; i < boltCount; i++) {
    const a = (i / boltCount) * Math.PI * 2;
    const hx = Math.cos(a) * bcdR;
    const hy = Math.sin(a) * bcdR;
    dxf.circle(hx, hy, boltHoleR, 'HOLES');
    dxf.crosshair(hx, hy, boltHoleR + 2.5, 'CENTERLINES');
  }
  dxf.dimension(-outerR, 0, outerR, 0, outerR + 12, `OD ${od.toFixed(1)} mm`);
  dxf.dimension(-bcdR, -outerR - 6, bcdR, -outerR - 6, -8, `BCD ${bcd.toFixed(1)} mm (${boltCount}x D${(boltHoleR * 2).toFixed(0)})`);
  dxf.text(-outerR, -outerR - 24, `${title} | Bore ${(boreR * 2).toFixed(1)}mm | T=${thickness}mm`, 3.2);

  // 3D STL: base annular disk + raised collar hub + raised bolt bosses outline indicator
  stl.addAnnularRing(0, 0, 0, thickness, boreR, outerR, 40);
  stl.addAnnularRing(0, 0, thickness, hubHeight, boreR, hubOuterR, 32);
  for (let i = 0; i < boltCount; i++) {
    const a = (i / boltCount) * Math.PI * 2;
    stl.addAnnularRing(Math.cos(a) * bcdR, Math.sin(a) * bcdR, thickness, thickness + 1.5, boltHoleR, boltHoleR + 2.2, 16);
  }
  return { summary: `Bolt flange OD ${od}mm, BCD ${bcd.toFixed(1)}mm (${boltCount} bolts), bore ${(boreR * 2).toFixed(1)}mm` };
}

function buildLBracket(dims, dxf, stl, title) {
  const width = num(dims.width, 80);
  const height = num(dims.height, 70);
  const depth = num(dims.length, 50);
  const t = clamp(num(dims.thickness, 8), 2, Math.min(width, height) * 0.25);
  const holeR = clamp(num(dims.boltHoleDiameter, 8) / 2, 2, Math.min(depth, width) * 0.18);

  // 2D DXF: Side L-profile + Top mounting pattern next to it
  const profile = [
    [0, 0], [width, 0], [width, t], [t, t], [t, height], [0, height]
  ];
  dxf.polyline(profile, true, 'OUTLINE');
  // Gusset triangle edge line in DXF
  const rib = Math.min(width - t, height - t) * 0.55;
  dxf.line(t, t + rib, t + rib, t, 'OUTLINE');
  dxf.dimension(0, 0, width, 0, -10, `${width.toFixed(1)} mm`);
  dxf.dimension(0, 0, 0, height, 10, `${height.toFixed(1)} mm`);

  // Top footprint offset to right
  const ox = width + 25;
  dxf.rect(ox, 0, width, depth, 'OUTLINE');
  dxf.line(ox + t, 0, ox + t, depth, 'CENTERLINES');
  dxf.circle(ox + width * 0.65, depth * 0.28, holeR, 'HOLES');
  dxf.circle(ox + width * 0.65, depth * 0.72, holeR, 'HOLES');
  dxf.text(0, -22, `${title} | ${width}x${height}x${depth}mm, t=${t}mm`, 3.2);

  // 3D STL centered around origin XY
  const cx = -width / 2, cy = -depth / 2;
  stl.addBox(0, 0, t / 2, width, depth, t); // Base plate
  stl.addBox(cx + t / 2, 0, height / 2, t, depth, height); // Vertical wall
  // Center gusset rib
  const gx0 = cx + t, gz0 = t;
  const ribLen = Math.min(width - t, height - t) * 0.55;
  const ribT = Math.max(4, t * 0.75);
  const y0 = -ribT / 2, y1 = ribT / 2;
  stl.addTriangle([gx0, y0, gz0], [gx0 + ribLen, y0, gz0], [gx0, y0, gz0 + ribLen]);
  stl.addTriangle([gx0, y1, gz0], [gx0, y1, gz0 + ribLen], [gx0 + ribLen, y1, gz0]);
  stl.addQuad([gx0 + ribLen, y0, gz0], [gx0 + ribLen, y1, gz0], [gx0, y1, gz0 + ribLen], [gx0, y0, gz0 + ribLen]);

  return { summary: `L-Bracket ${width}x${height}x${depth}mm, wall ${t}mm with center gusset rib` };
}

function buildEnclosure(dims, dxf, stl, title) {
  const len = num(dims.length, 120);
  const w = num(dims.width, 80);
  const h = num(dims.height, 45);
  const t = clamp(num(dims.wallThickness || dims.thickness, 3), 1.5, Math.min(len, w, h) * 0.2);

  // 2D DXF: Outer shell + inner cavity wall + corner screw bosses
  dxf.rect(-len / 2, -w / 2, len, w, 'OUTLINE');
  dxf.rect(-len / 2 + t, -w / 2 + t, len - 2 * t, w - 2 * t, 'OUTLINE');
  const inset = t + 5;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      dxf.circle(sx * (len / 2 - inset), sy * (w / 2 - inset), 2.2, 'HOLES');
    }
  }
  dxf.dimension(-len / 2, -w / 2, len / 2, -w / 2, -10, `${len.toFixed(1)} mm`);
  dxf.dimension(len / 2, -w / 2, len / 2, w / 2, -10, `${w.toFixed(1)} mm`);
  dxf.text(-len / 2, -w / 2 - 20, `${title} | ${len}x${w}x${h}mm | Wall ${t}mm`, 3.2);

  // 3D STL: floor + 4 walls + 4 corner bosses
  stl.addBox(0, 0, t / 2, len, w, t);
  stl.addBox(0, -(w - t) / 2, h / 2, len, t, h);
  stl.addBox(0, (w - t) / 2, h / 2, len, t, h);
  stl.addBox(-(len - t) / 2, 0, h / 2, t, w - 2 * t, h);
  stl.addBox((len - t) / 2, 0, h / 2, t, w - 2 * t, h);
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      stl.addAnnularRing(sx * (len / 2 - inset), sy * (w / 2 - inset), t, h - 2, 1.8, 4.2, 16);
    }
  }
  return { summary: `Electronics enclosure ${len}x${w}x${h}mm, wall ${t}mm with 4 internal standoffs` };
}

function buildHeatsink(dims, dxf, stl, title) {
  const w = num(dims.width, 80);
  const len = num(dims.length, 90);
  const baseT = clamp(num(dims.thickness, 6), 2, 20);
  const finH = num(dims.height, 26);
  const finCount = Math.round(clamp(num(dims.finCount, 10), 3, 24));
  const finT = clamp((w * 0.42) / finCount, 1.2, 6);
  const pitch = (w - finT) / (finCount - 1);

  // 2D DXF: Front cross section + top layout
  dxf.rect(-w / 2, 0, w, baseT, 'OUTLINE');
  for (let i = 0; i < finCount; i++) {
    const fx = -w / 2 + i * pitch;
    dxf.rect(fx, baseT, finT, finH, 'OUTLINE');
  }
  dxf.dimension(-w / 2, 0, w / 2, 0, -10, `${w.toFixed(1)} mm (${finCount} fins)`);
  dxf.text(-w / 2, -20, `${title} | ${w}x${len}x${baseT + finH}mm`, 3.2);

  // 3D STL
  stl.addBox(0, 0, baseT / 2, w, len, baseT);
  for (let i = 0; i < finCount; i++) {
    const fx = -w / 2 + finT / 2 + i * pitch;
    stl.addBox(fx, 0, baseT + finH / 2, finT, len, finH);
  }
  return { summary: `Finned aluminum heatsink ${w}x${len}x${baseT + finH}mm with ${finCount} cooling fins` };
}

function buildAircraft(dims, dxf, stl, title) {
  const span = clamp(num(dims.span || dims.width, 260), 140, 600);
  const length = clamp(num(dims.length, 175), 100, 420);
  const halfSpan = span / 2;

  // 2D AutoCAD DXF Top Planform
  dxf.line(0, -length * 0.52, 0, length * 0.52, 'CENTERLINES');
  dxf.polyline([
    [0, length * 0.5], [14, length * 0.18], [halfSpan, -length * 0.08], [halfSpan * 0.96, -length * 0.18],
    [13, -length * 0.06], [10, -length * 0.36], [halfSpan * 0.36, -length * 0.5], [halfSpan * 0.32, -length * 0.56],
    [0, -length * 0.48], [-halfSpan * 0.32, -length * 0.56], [-halfSpan * 0.36, -length * 0.5], [-10, -length * 0.36],
    [-13, -length * 0.06], [-halfSpan * 0.96, -length * 0.18], [-halfSpan, -length * 0.08], [-14, length * 0.18]
  ], true, 'OUTLINE');
  dxf.dimension(-halfSpan, 0, halfSpan, 0, -length * 0.62, `Wingspan ${span.toFixed(0)} mm`);
  dxf.text(-halfSpan * 0.6, -length * 0.72, `${title} | Blended-Wing V-Tail UAV`, 3.2);

  // 1) Smooth Sculpted Fuselage Loft along Y (+Y = nose forward, -Y = tail aft, +Z = up)
  const fuseSegs = 28;
  const fuseRings = [];
  const stations = [
    // [tNorm (1=nose..-1=tail), rx, rzTop, rzBot, zOff]
    [0.50, 0.2, 0.2, 0.2, -1],
    [0.48, 3.6, 3.2, 2.8, -0.5],
    [0.44, 7.2, 6.2, 4.8, 0.5],
    [0.36, 11.4, 9.6, 6.4, 1.5],
    [0.24, 14.2, 11.8, 7.2, 2.0],
    [0.10, 14.8, 12.2, 7.4, 1.6],
    [-0.05, 13.6, 10.6, 6.8, 1.0],
    [-0.20, 10.6, 8.2, 5.8, 1.0],
    [-0.34, 7.8, 6.4, 5.0, 2.4],
    [-0.44, 7.4, 6.2, 4.8, 4.5],
    [-0.50, 5.4, 4.8, 3.8, 6.2],
    [-0.53, 0.3, 0.3, 0.3, 6.5]
  ];
  for (const [yn, rx, rzTop, rzBot, zOff] of stations) {
    const y = yn * length;
    const ring = [];
    for (let j = 0; j < fuseSegs; j++) {
      const a = (j / fuseSegs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      // Slight sculpted dorsal spine pinch on upper half for aerodynamic blend
      const rz = sa >= 0 ? rzTop : rzBot;
      const ridge = sa > 0.35 ? Math.pow(sa, 3) * 1.4 : 0;
      ring.push([ca * rx, y, zOff + sa * rz + ridge]);
    }
    fuseRings.push(ring);
  }
  stl.addLoft(fuseRings, true);

  // Helper to build a smooth swept, flared, airfoil-section wing/tail surface
  const makeWingSection = (s, chord, thick, yCenter, zCenter, xPos, rollRad = 0) => {
    const nPts = 28; // closed airfoil loop around chord
    const ring = [];
    for (let k = 0; k < nPts; k++) {
      // Closed param from trailing edge -> upper -> leading edge -> lower -> trailing edge
      const ang = (k / nPts) * Math.PI * 2;
      const xc = 0.5 * (1 + Math.cos(ang)); // 1 at TE -> 0 at LE -> 1 at TE
      const sign = Math.sin(ang) >= 0 ? 1 : -1;
      const yt = 5 * thick * (0.2969 * Math.sqrt(Math.max(0, xc)) - 0.1260 * xc - 0.3516 * xc * xc + 0.2843 * xc * xc * xc - 0.1015 * xc * xc * xc * xc);
      const localY = (0.38 - xc) * chord; // leading edge forward (+Y)
      const localZ = sign * yt * chord + 0.02 * chord * (4 * xc * (1 - xc));
      // Rotate span section around local Y if V-tail dihedral
      const cr = Math.cos(rollRad), sr = Math.sin(rollRad);
      const wx = xPos - localZ * sr;
      const wz = zCenter + localZ * cr;
      ring.push([wx, yCenter + localY, wz]);
    }
    return ring;
  };

  // 2) Smooth Swept Main Wings (Left & Right) with Flared Blended Wing-Root Fillets
  for (const sx of [-1, 1]) {
    const wingRings = [];
    const spanSteps = 14;
    for (let i = 0; i <= spanSteps; i++) {
      const s = i / spanSteps;
      const xMag = 5 + s * (halfSpan - 5);
      // Wide root fillet flare smoothly tapering into straight tapered wing & rounded tip
      const rootFlare = 26 * Math.exp(-Math.pow(s / 0.16, 2));
      const tipTaper = s > 0.88 ? Math.sqrt(Math.max(0.02, 1 - Math.pow((s - 0.88) / 0.12, 2))) : 1.0;
      const chord = (36 - 15 * s + rootFlare) * tipTaper;
      const thick = (0.14 - 0.04 * s) * (s > 0.9 ? tipTaper : 1.0);
      const ySweep = length * 0.04 - s * length * 0.15 + rootFlare * 0.15;
      const zDihedral = 1.5 + s * 6.5 - (s > 0.92 ? (s - 0.92) * 18 : 0);
      wingRings.push(makeWingSection(s, chord, thick, ySweep, zDihedral, sx * xMag, 0));
    }
    // Note: mirror X reverses winding, so reverse ring order for left wing so normals stay outward
    stl.addLoft(sx < 0 ? wingRings.reverse() : wingRings, true);
  }

  // 3) Smooth Swept V-Tail Stabilizers with Root Fillets
  const tailSpan = halfSpan * 0.36;
  const vAngle = (32 * Math.PI) / 180;
  for (const sx of [-1, 1]) {
    const tailRings = [];
    const steps = 10;
    for (let i = 0; i <= steps; i++) {
      const s = i / steps;
      const dist = 2 + s * tailSpan;
      const rootFlare = 14 * Math.exp(-Math.pow(s / 0.22, 2));
      const tipTaper = s > 0.86 ? Math.sqrt(Math.max(0.04, 1 - Math.pow((s - 0.86) / 0.14, 2))) : 1.0;
      const chord = (22 - 7 * s + rootFlare) * tipTaper;
      const thick = 0.11 * tipTaper;
      const yPos = -length * 0.42 - s * length * 0.12;
      const xPos = sx * dist * Math.cos(vAngle);
      const zPos = 5.5 + dist * Math.sin(vAngle);
      tailRings.push(makeWingSection(s, chord, thick, yPos, zPos, xPos, sx * vAngle));
    }
    stl.addLoft(sx < 0 ? tailRings.reverse() : tailRings, true);
  }

  return { summary: `Blended-wing V-tail aircraft CAD, wingspan ${span}mm, length ${length}mm` };
}

function buildHeadphones(dims, dxf, stl, title) {
  const bandR = clamp(num(dims.outerDiameter, 164) / 2, 55, 110);
  const cupR = clamp(num(dims.cupRadius, 36), 24, 52);
  const bandWidth = clamp(num(dims.width, 22), 14, 34);

  // 2D DXF: Front Elevation
  dxf.arc(0, 26, bandR, 15, 165, 'OUTLINE');
  dxf.arc(0, 26, bandR - 7, 30, 150, 'OUTLINE');
  dxf.crosshair(0, 26, 12, 'CENTERLINES');
  for (const sx of [-1, 1]) {
    dxf.rect(sx * (bandR - 6) - 3, 4, 6, 36, 'OUTLINE');
    dxf.rect(sx * 58 - 10, -34 - cupR, 20, cupR * 2, 'OUTLINE');
    dxf.rect(sx * 45 - 5, -34 - cupR * 0.85, 10, cupR * 1.7, 'HOLES');
  }
  dxf.dimension(-bandR, -34 - cupR, bandR, -34 - cupR, -14, `Span ${(bandR * 2).toFixed(0)} mm`);
  dxf.text(-bandR, -34 - cupR - 30, `${title} | Over-Ear CAD Assembly`, 3.2);

  // 3D STL: Headband arch + inner soft cushion (Z-up: arch rises in +Z, left/right along X)
  stl.withTransform({ x: 0, y: 0, z: 26, rx: 90 }, () => {
    stl.addArcBand(bandR, 6, bandWidth, 14, 166, 34);
    stl.addArcBand(bandR - 6.5, 8, bandWidth + 2, 36, 144, 26);
  });

  // Left & Right telescoping sliders, C-yoke forks, earcup shells, outer caps, & plush cushions
  for (const sx of [-1, 1]) {
    // Slider stem connecting headband tip to yoke
    stl.withTransform({ x: sx * (bandR - 4), y: 0, z: 26, ry: sx * -8 }, () => {
      stl.addBox(0, 0, 0, 6.5, 14, 38);
    });
    // Swivel hinge cylinder
    stl.withTransform({ x: sx * (bandR - 8), y: 0, z: 9, rx: 90 }, () => {
      stl.addCylinder(0, 0, -9, 9, 6.5, 20);
    });
    // Yoke fork arms embracing earcup front & back
    stl.withTransform({ x: sx * (bandR - 8), y: 0, z: 6 }, () => {
      stl.addBox(0, 0, 0, 6, 48, 6);
    });
    for (const sy of [-1, 1]) {
      stl.withTransform({ x: sx * (bandR - 10), y: sy * 22, z: -15, ry: sx * 10 }, () => {
        stl.addBox(0, 0, 0, 5.5, 6, 44);
      });
      stl.withTransform({ x: sx * (bandR - 18), y: sy * 21, z: -34, ry: 90 }, () => {
        stl.addCylinder(0, 0, -8, 8, 3.5, 14);
      });
    }

    // Earcup assembly rotated outward along sx * X
    stl.withTransform({ x: sx * (bandR - 22), y: 0, z: -34, ry: sx * 90 }, () => {
      stl.addCylinder(0, 0, 0, 14, cupR, 28);
      stl.addCone(0, 0, 14, 24, cupR, cupR * 0.72, 28);
      stl.withTransform({ z: 23 }, () => stl.addTorusArc(cupR * 0.72, 2.2, 0, 360, 24, 8));
      // Plush ear cushion facing inward (-Z in local earcup frame)
      stl.withTransform({ z: -6 }, () => stl.addTorusArc(cupR * 0.76, 9.5, 0, 360, 26, 12));
      // Inner acoustic driver plate
      stl.addCylinder(0, 0, -4, 0, cupR * 0.65, 22);
    });
  }

  // Tactile buttons on right outer cup edge
  stl.withTransform({ x: bandR - 14, y: -cupR * 0.85, z: -34, rx: 90 }, () => {
    stl.addBox(0, 0, 0, 6, 12, 4);
  });

  return { summary: `Wireless over-ear headphones assembly, span ${(bandR * 2).toFixed(0)}mm, earcups D${(cupR * 2).toFixed(0)}mm` };
}

function buildDrone(dims, dxf, stl, title) {
  const armSpan = clamp(num(dims.outerDiameter || dims.width, 260), 140, 500);
  const armLen = armSpan * 0.45;
  const propR = clamp(armSpan * 0.2, 26, 85);

  // 2D DXF: Top X-frame layout
  dxf.rect(-36, -54, 72, 108, 'OUTLINE');
  for (const ang of [45, 135, 225, 315]) {
    const rad = (ang * Math.PI) / 180;
    const mx = Math.cos(rad) * armLen;
    const my = Math.sin(rad) * armLen;
    dxf.line(0, 0, mx, my, 'CENTERLINES');
    dxf.circle(mx, my, 12, 'OUTLINE');
    dxf.circle(mx, my, propR, 'HOLES');
  }
  dxf.dimension(-armLen * 0.71, -armLen * 0.71, armLen * 0.71, -armLen * 0.71, -18, `Wheelbase ${armSpan.toFixed(0)} mm`);
  dxf.text(-armSpan * 0.4, -armSpan * 0.55, `${title} | Quadcopter X-Frame`, 3.2);

  // 3D STL: Fuselage + canopy + camera pod
  stl.addBox(0, 0, 10, 66, 104, 18);
  stl.withTransform({ x: 0, y: 0, z: 22 }, () => stl.addCone(0, 0, -4, 14, 34, 16, 20));
  stl.withTransform({ x: 0, y: 54, z: 2, rx: 90 }, () => stl.addCylinder(0, 0, -8, 8, 9, 18));

  // 4 Arms, Motor bells, & 2-blade propellers
  for (const ang of [45, 135, 225, 315]) {
    const rad = (ang * Math.PI) / 180;
    const mx = Math.cos(rad) * armLen;
    const my = Math.sin(rad) * armLen;
    stl.withTransform({ x: mx * 0.52, y: my * 0.52, z: 10, rz: ang }, () => {
      stl.addBox(0, 0, 0, armLen * 0.92, 11, 9);
    });
    stl.withTransform({ x: mx, y: my, z: 18 }, () => {
      stl.addCylinder(0, 0, -8, 12, 13, 20);
      stl.addCone(0, 0, 12, 21, 5, 1, 14);
      // 2-blade propeller
      stl.withTransform({ z: 13, rz: ang + 20 }, () => {
        stl.addBox(0, 0, 0, propR * 2, 10, 2.2);
      });
    });
  }

  // Twin landing skids
  for (const sx of [-1, 1]) {
    stl.addBox(sx * 30, 0, -18, 5, 92, 5);
    stl.withTransform({ x: sx * 26, y: 30, z: -8, ry: sx * -15 }, () => stl.addBox(0, 0, 0, 5, 5, 22));
    stl.withTransform({ x: sx * 26, y: -30, z: -8, ry: sx * -15 }, () => stl.addBox(0, 0, 0, 5, 5, 22));
  }

  return { summary: `Quadcopter drone X-frame, span ${armSpan}mm with 4 rotors & landing skids` };
}

function buildRocket(dims, dxf, stl, title) {
  const height = clamp(num(dims.height || dims.length, 220), 100, 500);
  const bodyR = clamp(num(dims.outerDiameter, 44) / 2, 12, 60);

  dxf.rect(-bodyR, 0, bodyR * 2, height * 0.68, 'OUTLINE');
  dxf.polyline([[-bodyR, height * 0.68], [0, height], [bodyR, height * 0.68]], false, 'OUTLINE');
  dxf.line(0, -24, 0, height + 10, 'CENTERLINES');
  for (const sx of [-1, 1]) {
    dxf.polyline([[sx * bodyR, 8], [sx * bodyR * 2.2, 0], [sx * bodyR * 2.0, 42], [sx * bodyR, 56]], true, 'OUTLINE');
  }
  dxf.text(-bodyR * 2, -32, `${title} | H=${height}mm, D=${(bodyR * 2).toFixed(0)}mm`, 3.2);

  // Main fuselage & ogive nosecone
  stl.addCylinder(0, 0, 0, height * 0.68, bodyR, 32);
  stl.withTransform({ z: height * 0.68 }, () => {
    stl.addLathe([
      [bodyR, 0],
      [bodyR * 0.9, height * 0.08],
      [bodyR * 0.68, height * 0.17],
      [bodyR * 0.36, height * 0.25],
      [0, height * 0.32]
    ], 32);
  });
  // Interstage ring & engine nozzle bell
  stl.addAnnularRing(0, 0, height * 0.42, height * 0.45, bodyR * 0.95, bodyR * 1.06, 28);
  stl.addCone(0, 0, -20, 0, bodyR * 0.85, bodyR * 0.45, 24);
  // 4 Swept delta fins
  for (let i = 0; i < 4; i++) {
    stl.withTransform({ rz: i * 90 }, () => {
      stl.withTransform({ x: bodyR * 1.45, z: 24, ry: -12 }, () => {
        stl.addBox(0, 0, 0, bodyR * 1.15, 3.5, 44);
      });
    });
  }

  return { summary: `Aerospace rocket assembly, height ${height}mm, body D${(bodyR * 2).toFixed(0)}mm, 4 fins` };
}

function buildCar(dims, dxf, stl, title) {
  const len = clamp(num(dims.length, 200), 100, 450);
  const w = clamp(num(dims.width, 92), 50, 220);
  const wheelR = clamp(len * 0.11, 14, 38);

  dxf.rect(-len / 2, -w / 2, len, w, 'OUTLINE');
  dxf.rect(-len * 0.24, -w * 0.38, len * 0.44, w * 0.76, 'OUTLINE');
  for (const wx of [-len * 0.3, len * 0.3]) {
    for (const wy of [-w * 0.48, w * 0.48]) {
      dxf.rect(wx - wheelR, wy - 7, wheelR * 2, 14, 'HOLES');
    }
  }
  dxf.dimension(-len / 2, -w / 2, len / 2, -w / 2, -16, `Length ${len.toFixed(0)} mm`);
  dxf.text(-len / 2, -w / 2 - 32, `${title} | ${len}x${w}mm`, 3.2);

  // Lower body + sculpted hood/cabin + rear wing
  stl.addBox(0, 0, wheelR + 10, len, w * 0.86, 22);
  stl.addBox(-len * 0.04, 0, wheelR + 28, len * 0.46, w * 0.72, 20);
  stl.withTransform({ x: len * 0.26, y: 0, z: wheelR + 18, ry: 10 }, () => {
    stl.addBox(0, 0, 0, len * 0.34, w * 0.8, 12);
  });
  // Rear aero spoiler
  stl.addBox(-len * 0.46, 0, wheelR + 34, 18, w * 0.9, 4);
  for (const sy of [-w * 0.26, w * 0.26]) {
    stl.addBox(-len * 0.44, sy, wheelR + 25, 8, 4, 16);
  }
  // 4 Wheels
  for (const wx of [-len * 0.3, len * 0.3]) {
    for (const wy of [-w * 0.46, w * 0.46]) {
      stl.withTransform({ x: wx, y: wy, z: wheelR, rx: 90 }, () => {
        stl.addCylinder(0, 0, -7, 7, wheelR, 24);
        stl.addTorusArc(wheelR * 0.65, 2.5, 0, 360, 20, 8);
      });
    }
  }

  return { summary: `Streamlined sports car CAD, ${len}x${w}mm with 4 wheels & rear wing` };
}

function buildVessel(dims, dxf, stl, title) {
  const h = clamp(num(dims.height, 110), 40, 280);
  const r = clamp(num(dims.outerDiameter, 84) / 2, 20, 90);
  const isBottle = /bottle|flask|vase/i.test(title);

  dxf.rect(-r, 0, r * 2, h, 'OUTLINE');
  dxf.line(0, -10, 0, h + 10, 'CENTERLINES');
  dxf.text(-r, -20, `${title} | D=${(r * 2).toFixed(0)}mm, H=${h}mm`, 3.2);

  if (isBottle) {
    stl.addLathe([
      [0, 0], [r * 0.9, 0], [r, h * 0.08], [r, h * 0.62],
      [r * 0.38, h * 0.8], [r * 0.36, h * 0.95], [r * 0.42, h],
      [r * 0.3, h], [r * 0.28, h * 0.8], [r * 0.88, h * 0.6], [r * 0.88, 6], [0, 6]
    ], 32);
  } else {
    // Coffee mug with curved side handle
    stl.addLathe([
      [0, 0], [r, 0], [r * 1.03, h], [r * 0.88, h], [r * 0.86, 6], [0, 6]
    ], 32);
    stl.withTransform({ x: r * 0.95, y: 0, z: h * 0.52, rx: 90, rz: -90 }, () => {
      stl.addArcBand(h * 0.28, 7, 14, 0, 180, 24);
    });
  }

  return { summary: `${title}, D${(r * 2).toFixed(0)}mm x H${h}mm` };
}

function buildAirfoil(dims, dxf, stl, title) {
  const chord = num(dims.chord || dims.length, 120);
  const span = num(dims.span || dims.width, 140);
  const thicknessRatio = clamp(num(dims.thicknessRatio, 0.12), 0.06, 0.24);
  const camberRatio = clamp(Number(dims.camberRatio ?? 0.02), 0, 0.08);
  const mPos = 0.4;
  const aoaDeg = Number.isFinite(Number(dims.angleOfAttack)) ? clamp(Number(dims.angleOfAttack), -20, 25) : 0;
  const aoa = (-aoaDeg * Math.PI) / 180;

  const samples = 28;
  const upper = [];
  const lower = [];
  for (let i = 0; i <= samples; i++) {
    const beta = (i / samples) * Math.PI;
    const x = 0.5 * (1 - Math.cos(beta));
    const yt = 5 * thicknessRatio * (
      0.2969 * Math.sqrt(x) - 0.1260 * x - 0.3516 * x * x + 0.2843 * x * x * x - 0.1015 * x * x * x * x
    );
    let yc = 0;
    let dyc = 0;
    if (camberRatio > 0) {
      if (x < mPos) {
        yc = (camberRatio / (mPos * mPos)) * (2 * mPos * x - x * x);
        dyc = ((2 * camberRatio) / (mPos * mPos)) * (mPos - x);
      } else {
        yc = (camberRatio / Math.pow(1 - mPos, 2)) * ((1 - 2 * mPos) + 2 * mPos * x - x * x);
        dyc = ((2 * camberRatio) / Math.pow(1 - mPos, 2)) * (mPos - x);
      }
    }
    const theta = Math.atan(dyc);
    const xu = (x - yt * Math.sin(theta) - 0.5) * chord;
    const yu = (yc + yt * Math.cos(theta)) * chord;
    const xl = (x + yt * Math.sin(theta) - 0.5) * chord;
    const yl = (yc - yt * Math.cos(theta)) * chord;

    const rot = (px, py) => [
      px * Math.cos(aoa) - py * Math.sin(aoa),
      px * Math.sin(aoa) + py * Math.cos(aoa)
    ];
    upper.push(rot(xu, yu));
    lower.push(rot(xl, yl));
  }

  // Build single closed CCW loop around the wing section
  const loop = [...lower, ...upper.slice(1, -1).reverse()];
  dxf.polyline(loop, true, 'OUTLINE');
  dxf.line(-chord / 2, 0, chord / 2, 0, 'CENTERLINES');
  dxf.dimension(-chord / 2, -chord * 0.18, chord / 2, -chord * 0.18, -8, `Chord ${chord.toFixed(1)} mm`);
  dxf.text(-chord / 2, -chord * 0.34, `${title} | Span ${span}mm | AoA ${aoaDeg} deg`, 3.2);

  stl.addExtrudedProfile(loop, 0, span, 0);
  return { summary: `Airfoil wing section chord ${chord}mm, span ${span}mm, thickness ${(thicknessRatio * 100).toFixed(0)}%, AoA ${aoaDeg} deg` };
}

function buildCustomCad(args, dxf, stl, title) {
  const shapes = Array.isArray(args.shapes2d) ? args.shapes2d : [];
  const parts = Array.isArray(args.parts3d) ? args.parts3d : [];

  for (const s of shapes) {
    if (!s || typeof s !== 'object') continue;
    const layer = String(s.layer || 'OUTLINE').toUpperCase();
    if (s.type === 'line') {
      dxf.line(Number(s.x1 || 0), Number(s.y1 || 0), Number(s.x2 || 0), Number(s.y2 || 0), layer);
    } else if (s.type === 'rect') {
      dxf.rect(Number(s.x || 0), Number(s.y || 0), Number(s.w || 20), Number(s.h || 20), layer);
    } else if (s.type === 'circle') {
      dxf.circle(Number(s.cx || 0), Number(s.cy || 0), Number(s.r || 10), layer);
    } else if (s.type === 'arc') {
      dxf.arc(Number(s.cx || 0), Number(s.cy || 0), Number(s.r || 10), Number(s.startDeg || 0), Number(s.endDeg || 180), layer);
    } else if (s.type === 'polyline' && Array.isArray(s.points)) {
      dxf.polyline(s.points.map(p => [Number(p[0] || 0), Number(p[1] || 0)]), s.closed !== false, layer);
    } else if (s.type === 'text') {
      dxf.text(Number(s.x || 0), Number(s.y || 0), s.text || '', Number(s.height || 3.2), layer);
    }
  }

  for (const p of parts) {
    if (!p || typeof p !== 'object') continue;
    const xform = {
      x: Number(p.x || 0),
      y: Number(p.y || 0),
      z: Number(p.z || 0),
      rx: Number(p.rx || 0),
      ry: Number(p.ry || 0),
      rz: Number(p.rz || 0)
    };
    stl.withTransform(xform, () => {
      if (p.type === 'box') {
        const sx = num(p.sx, 20), sy = num(p.sy, 20), sz = num(p.sz, 20);
        stl.addBox(0, 0, 0, sx, sy, sz);
        if (shapes.length === 0) dxf.rect(xform.x - sx / 2, xform.y - sy / 2, sx, sy, 'OUTLINE');
      } else if (p.type === 'cylinder') {
        const r = num(p.r || p.radius, 12);
        const h = num(p.h || p.height, 25);
        const innerR = Number(p.innerR || 0);
        stl.addAnnularRing(0, 0, -h / 2, h / 2, innerR, r, 28);
        if (shapes.length === 0) {
          dxf.circle(xform.x, xform.y, r, 'OUTLINE');
          if (innerR > 0) dxf.circle(xform.x, xform.y, innerR, 'HOLES');
        }
      } else if (p.type === 'cone') {
        const rb = num(p.rBottom || p.r, 15);
        const rt = Number(p.rTop || 0);
        const h = num(p.h || p.height, 30);
        stl.addCone(0, 0, -h / 2, h / 2, rb, rt, 28);
        if (shapes.length === 0) dxf.circle(xform.x, xform.y, rb, 'OUTLINE');
      } else if (p.type === 'sphere') {
        const r = num(p.r || p.radius, 15);
        stl.addSphere(0, 0, 0, r);
        if (shapes.length === 0) dxf.circle(xform.x, xform.y, r, 'OUTLINE');
      } else if (p.type === 'torus') {
        const majorR = num(p.majorR || p.r, 30);
        const minorR = num(p.minorR || p.thickness, 6);
        const startDeg = Number.isFinite(Number(p.startDeg)) ? Number(p.startDeg) : 0;
        const endDeg = Number.isFinite(Number(p.endDeg)) ? Number(p.endDeg) : 360;
        stl.addTorusArc(majorR, minorR, startDeg, endDeg);
        if (shapes.length === 0) dxf.arc(xform.x, xform.y, majorR, startDeg, endDeg, 'OUTLINE');
      } else if (p.type === 'arc_band') {
        const radius = num(p.r || p.majorR || p.radius, 75);
        const thickness = num(p.thickness || p.minorR, 5);
        const width = num(p.width || p.sy || p.h, 20);
        const startDeg = Number.isFinite(Number(p.startDeg)) ? Number(p.startDeg) : 15;
        const endDeg = Number.isFinite(Number(p.endDeg)) ? Number(p.endDeg) : 165;
        stl.addArcBand(radius, thickness, width, startDeg, endDeg);
        if (shapes.length === 0) dxf.arc(xform.x, xform.y, radius, startDeg, endDeg, 'OUTLINE');
      } else if (p.type === 'lathe' && Array.isArray(p.profile)) {
        stl.addLathe(p.profile, 28);
      }
    });
  }

  // Never silently turn a custom assembly into an unrelated flange!
  if (dxf.entities.length === 0 && stl.triangles.length === 0) {
    throw new Error(`No CAD geometry provided for "${title}"`);
  }
  if (stl.triangles.length === 0 && dxf.entities.length > 0) {
    const b = {
      w: Math.max(20, (dxf.maxX - dxf.minX) || 80),
      h: Math.max(20, (dxf.maxY - dxf.minY) || 60)
    };
    const cx = Number.isFinite(dxf.minX) ? (dxf.minX + dxf.maxX) / 2 : 0;
    const cy = Number.isFinite(dxf.minY) ? (dxf.minY + dxf.maxY) / 2 : 0;
    stl.addBox(cx, cy, 2, b.w, b.h, 4);
  }

  return { summary: `${title} (${dxf.entities.length} DXF entities, ${stl.triangles.length} 3D facets)` };
}

function buildLamp(dims, dxf, stl, title) {
  const h = clamp(num(dims.height, 260), 120, 480);
  const baseR = clamp(num(dims.outerDiameter, 110) / 2, 35, 90);

  dxf.rect(-baseR, 0, baseR * 2, 14, 'OUTLINE');
  dxf.line(0, 14, -22, h * 0.55, 'OUTLINE');
  dxf.line(-22, h * 0.55, 36, h * 0.92, 'OUTLINE');
  dxf.circle(52, h * 0.84, 34, 'OUTLINE');
  dxf.text(-baseR, -20, `${title} | Articulated Desk Lamp H=${h}mm`, 3.2);

  // Weighted cylindrical base + swivel collar
  stl.addCylinder(0, 0, 0, 14, baseR, 28);
  stl.addCylinder(0, 0, 14, 26, 14, 20);
  // Lower articulated arm (angled back)
  stl.withTransform({ x: -16, y: 0, z: h * 0.3, ry: -16 }, () => {
    stl.addBox(0, 0, 0, 10, 14, h * 0.48);
  });
  // Elbow joint
  stl.withTransform({ x: -32, y: 0, z: h * 0.53, rx: 90 }, () => {
    stl.addCylinder(0, 0, -10, 10, 10, 20);
  });
  // Upper articulated arm (angled forward)
  stl.withTransform({ x: 8, y: 0, z: h * 0.72, ry: 42 }, () => {
    stl.addBox(0, 0, 0, 9, 12, h * 0.44);
  });
  // Lamp shade cone + glowing bulb sphere
  stl.withTransform({ x: 46, y: 0, z: h * 0.84, ry: 145 }, () => {
    stl.addCone(0, 0, -24, 20, 42, 14, 28);
    stl.addSphere(0, 0, -10, 14, 10, 16);
  });

  return { summary: `Articulated desk lamp CAD, base D${(baseR * 2).toFixed(0)}mm, height ${h}mm` };
}

function buildRobotArm(dims, dxf, stl, title) {
  const reach = clamp(num(dims.length || dims.height, 220), 120, 420);
  const seg = reach * 0.46;

  dxf.rect(-45, 0, 90, 22, 'OUTLINE');
  dxf.circle(0, 40, 16, 'OUTLINE');
  dxf.line(0, 40, 45, 40 + seg, 'CENTERLINES');
  dxf.line(45, 40 + seg, 45 + seg * 0.85, 40 + seg * 0.65, 'CENTERLINES');
  dxf.text(-55, -20, `${title} | 4-DOF Robotic Arm + Gripper`, 3.2);

  // Turret base + pedestal
  stl.addCylinder(0, 0, 0, 18, 46, 28);
  stl.addCylinder(0, 0, 18, 38, 28, 24);
  // Shoulder servo & lower link
  stl.withTransform({ x: 0, y: 0, z: 42, rx: 90 }, () => stl.addCylinder(0, 0, -18, 18, 15, 20));
  stl.withTransform({ x: 22, y: 0, z: 42 + seg * 0.45, ry: 22 }, () => stl.addBox(0, 0, 0, 18, 22, seg));
  // Elbow joint & forearm link
  const ex = 44, ez = 42 + seg * 0.9;
  stl.withTransform({ x: ex, y: 0, z: ez, rx: 90 }, () => stl.addCylinder(0, 0, -15, 15, 13, 20));
  stl.withTransform({ x: ex + seg * 0.4, y: 0, z: ez - 10, ry: 105 }, () => stl.addBox(0, 0, 0, 15, 18, seg * 0.85));
  // Wrist & dual parallel gripper fingers
  const wx = ex + seg * 0.82, wz = ez - 22;
  stl.withTransform({ x: wx, y: 0, z: wz, ry: 90 }, () => stl.addCylinder(0, 0, -8, 8, 12, 18));
  stl.addBox(wx + 12, 0, wz, 10, 38, 14);
  for (const sy of [-1, 1]) {
    stl.addBox(wx + 28, sy * 15, wz, 26, 6, 10);
  }

  return { summary: `4-DOF robotic arm with parallel gripper, reach ~${reach}mm` };
}

function buildLaptop(dims, dxf, stl, title) {
  const w = clamp(num(dims.width, 310), 180, 440);
  const d = clamp(num(dims.length, 215), 130, 310);

  dxf.rect(-w / 2, 0, w, 12, 'OUTLINE');
  dxf.rect(-w / 2, 14, w, d, 'OUTLINE');
  dxf.rect(-w * 0.44, 24, w * 0.88, d - 22, 'HOLES');
  dxf.text(-w / 2, -18, `${title} | ${w}x${d}mm Unibody Laptop`, 3.2);

  // Base deck + keyboard well + trackpad recess
  stl.addBox(0, 0, 6, w, d, 11);
  stl.addBox(0, 22, 11.8, w * 0.84, d * 0.44, 1.5);
  stl.addBox(0, -d * 0.28, 11.8, w * 0.34, d * 0.24, 1.2);
  // Hinge barrel + tilted lid & screen bezel
  stl.withTransform({ x: 0, y: d / 2 - 4, z: 12, ry: 90 }, () => stl.addCylinder(0, 0, -w * 0.42, w * 0.42, 5, 16));
  stl.withTransform({ x: 0, y: d / 2 + d * 0.22, z: 12 + d * 0.44, rx: -25 }, () => {
    stl.addBox(0, 0, 0, w, 6, d);
    stl.addBox(0, -2.5, 0, w * 0.92, 2, d * 0.88);
  });

  return { summary: `Unibody laptop assembly ${w}x${d}mm with tilted display lid` };
}

function buildTurbine(dims, dxf, stl, title) {
  const blades = Math.round(clamp(num(dims.teeth || dims.finCount, 5), 3, 12));
  const od = clamp(num(dims.outerDiameter, 160), 60, 400);
  const r = od / 2;

  dxf.circle(0, 0, r, 'OUTLINE');
  dxf.circle(0, 0, r * 0.22, 'HOLES');
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2;
    dxf.line(Math.cos(a) * r * 0.22, Math.sin(a) * r * 0.22, Math.cos(a) * r, Math.sin(a) * r, 'CENTERLINES');
  }
  dxf.text(-r, -r - 16, `${title} | ${blades}-Blade Rotor D=${od}mm`, 3.2);

  // Center spinner nosecone + hub cylinder
  stl.addCylinder(0, 0, -10, 12, r * 0.22, 24);
  stl.addCone(0, 0, 12, 34, r * 0.22, 2, 24);
  for (let i = 0; i < blades; i++) {
    stl.withTransform({ rz: (i * 360) / blades }, () => {
      stl.withTransform({ x: r * 0.56, y: 0, z: 1, rx: 28 }, () => {
        stl.addBox(0, 0, 0, r * 0.78, 18, 3.5);
      });
    });
  }

  return { summary: `${blades}-blade rotor / turbine assembly, OD ${od}mm` };
}

export function resolveBuiltInCadPreset(preset = '', title = '', prompt = '') {
  const combined = `${preset} ${title} ${prompt}`.toLowerCase();
  if (/aircraft|airplane|aeroplane|plane|fighter|jet|glider|blended\s*wing|v[-\s]*tail/.test(combined)) return 'aircraft';
  if (/headphone|earphone|headset/.test(combined)) return 'headphones';
  if (/quadcopter|drone|uav|multirotor/.test(combined)) return 'drone';
  if (/rocket|spacecraft|missile/.test(combined)) return 'rocket';
  if (/\b(?:car|vehicle|sedan|racecar|f1\s*car|truck)\b/.test(combined)) return 'car';
  if (/\b(?:mug|coffee\s*cup|cup|bottle|flask|vase|tumbler)\b/.test(combined)) return 'vessel';
  if (/desk\s*lamp|\blamp\b/.test(combined)) return 'lamp';
  if (/robot\w*\s*arm|gripper|manipulator/.test(combined)) return 'robot_arm';
  if (/laptop|macbook|notebook\s*pc/.test(combined)) return 'laptop';
  if (/turbine|propeller|rotor|impeller|\bfan\b/.test(combined)) return 'turbine';
  if (/spur[_\s-]*gear|\bgear\b|cogwheel/.test(combined)) return 'spur_gear';
  if (/flange|collar/.test(combined)) return 'flange';
  if (/l[_\s-]*bracket|\bbracket\b|gusset/.test(combined)) return 'l_bracket';
  if (/enclosure|project\s*box|housing|casing/.test(combined)) return 'enclosure';
  if (/heat[_\s-]*sink|cooling\s*fins/.test(combined)) return 'heatsink';
  if (/airfoil|naca|wing\s*rib/.test(combined)) return 'airfoil';
  return String(preset || 'custom').toLowerCase().trim() || 'custom';
}

export function generateCadArtifacts(args = {}) {
  const title = String(args.title || 'Eva Parametric CAD Model').trim().slice(0, 80);
  const preset = resolveBuiltInCadPreset(args.preset, title, args.userPrompt || '');
  const dims = (args.dimensions && typeof args.dimensions === 'object') ? args.dimensions : {};
  const outputFormat = String(args.outputFormat || 'both').toLowerCase();

  const dxf = new DxfBuilder();
  const stl = new StlBuilder(title);

  let meta;
  if (preset === 'aircraft') {
    meta = buildAircraft(dims, dxf, stl, title);
  } else if (preset === 'headphones') {
    meta = buildHeadphones(dims, dxf, stl, title);
  } else if (preset === 'drone') {
    meta = buildDrone(dims, dxf, stl, title);
  } else if (preset === 'rocket') {
    meta = buildRocket(dims, dxf, stl, title);
  } else if (preset === 'car') {
    meta = buildCar(dims, dxf, stl, title);
  } else if (preset === 'vessel') {
    meta = buildVessel(dims, dxf, stl, title);
  } else if (preset === 'lamp') {
    meta = buildLamp(dims, dxf, stl, title);
  } else if (preset === 'robot_arm') {
    meta = buildRobotArm(dims, dxf, stl, title);
  } else if (preset === 'laptop') {
    meta = buildLaptop(dims, dxf, stl, title);
  } else if (preset === 'turbine') {
    meta = buildTurbine(dims, dxf, stl, title);
  } else if (preset === 'spur_gear' || preset === 'gear') {
    meta = buildSpurGear(dims, dxf, stl, title);
  } else if (preset === 'flange' || preset === 'bolt_flange') {
    meta = buildFlange(dims, dxf, stl, title);
  } else if (preset === 'l_bracket' || preset === 'bracket') {
    meta = buildLBracket(dims, dxf, stl, title);
  } else if (preset === 'enclosure' || preset === 'box') {
    meta = buildEnclosure(dims, dxf, stl, title);
  } else if (preset === 'heatsink' || preset === 'heat_sink') {
    meta = buildHeatsink(dims, dxf, stl, title);
  } else if (preset === 'airfoil' || preset === 'wing') {
    meta = buildAirfoil(dims, dxf, stl, title);
  } else {
    meta = buildCustomCad(args, dxf, stl, title);
  }

  const dxfString = dxf.toDxfString();
  const stlString = stl.toAsciiStl();
  const dxfB64 = Buffer.from(dxfString, 'utf8').toString('base64');
  const stlB64 = Buffer.from(stlString, 'utf8').toString('base64');
  const safeSlug = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'eva_cad';
  const bounds = stl.getBounds();

  const payload = {
    id: `cad_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    preset,
    summary: meta.summary,
    units: args.units || 'mm',
    outputFormat,
    dxfFileName: `${safeSlug}.dxf`,
    stlFileName: `${safeSlug}.stl`,
    dxfDataUrl: `data:application/dxf;base64,${dxfB64}`,
    stlDataUrl: `data:model/stl;base64,${stlB64}`,
    entityCount: dxf.entities.length,
    triangleCount: stl.triangles.length,
    bounds,
    dxfEntities: dxf.entities,
    dxfBounds: {
      minX: dxf.minX,
      minY: dxf.minY,
      maxX: dxf.maxX,
      maxY: dxf.maxY
    },
    meshVertices: stl.toCompactPreviewMesh()
  };

  return payload;
}
