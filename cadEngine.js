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
class StlBuilder {
  constructor(name = 'eva_cad_part') {
    this.name = String(name || 'eva_cad_part').replace(/[^a-zA-Z0-9_-]/g, '_');
    this.triangles = [];
    this.tx = null;
  }

  transformPt(v) {
    if (!this.tx) return v;
    const { x = 0, y = 0, z = 0, cx = 1, sx = 0, cy = 1, sy = 0, cz = 1, sz = 0 } = this.tx;
    // Rotate X -> Y -> Z (Euler XYZ in degrees), then translate
    const px = v[0], py = v[1], pz = v[2];
    const y1 = py * cx - pz * sx;
    const z1 = py * sx + pz * cx;
    const x2 = px * cy + z1 * sy;
    const z2 = -px * sy + z1 * cy;
    const x3 = x2 * cz - y1 * sz;
    const y3 = x2 * sz + y1 * cz;
    return [x3 + x, y3 + y, z2 + z];
  }

  withTransform({ x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0 } = {}, fn) {
    const prev = this.tx;
    const rxr = (Number(rx) * Math.PI) / 180;
    const ryr = (Number(ry) * Math.PI) / 180;
    const rzr = (Number(rz) * Math.PI) / 180;
    this.tx = {
      x: Number(x) || 0,
      y: Number(y) || 0,
      z: Number(z) || 0,
      cx: Math.cos(rxr), sx: Math.sin(rxr),
      cy: Math.cos(ryr), sy: Math.sin(ryr),
      cz: Math.cos(rzr), sz: Math.sin(rzr)
    };
    try {
      fn();
    } finally {
      this.tx = prev;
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

export function generateCadArtifacts(args = {}) {
  const title = String(args.title || 'Eva Parametric CAD Model').trim().slice(0, 80);
  const preset = String(args.preset || 'custom').toLowerCase().trim();
  const dims = (args.dimensions && typeof args.dimensions === 'object') ? args.dimensions : {};
  const outputFormat = String(args.outputFormat || 'both').toLowerCase();

  const dxf = new DxfBuilder();
  const stl = new StlBuilder(title);

  let meta;
  if (preset === 'spur_gear' || preset === 'gear') {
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
