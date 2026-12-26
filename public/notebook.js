(function () {
  const PAGE_W = 1240;
  const PAGE_H = 1754;
  const MARGIN_X = 124;
  const TEXT_X = 142;
  const MAX_TEXT_W = PAGE_W - TEXT_X - 68;
  const TOP_RULE_Y = 148;
  const FIRST_LINE_Y = 196;
  const LINE_GAP = 42;
  const LINES_PER_PAGE = 35;

  const DARK_BLUE_PEN = {
    heading: '#0d215c',
    answer: '#132d75',
    subtle: '#1a388c'
  };

  function hashStr(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function makeRng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  async function ensureFontsLoaded() {
    try {
      await document.fonts.ready;
      await Promise.all([
        document.fonts.load('400 22px "Cedarville Cursive"'),
        document.fonts.load('400 25px "Cedarville Cursive"'),
        document.fonts.load('400 22px "Caveat"'),
        document.fonts.load('400 22px "Kalam"')
      ]);
    } catch (e) {}
  }

  function getMeasureCtx() {
    const c = document.createElement('canvas');
    c.width = 100;
    c.height = 100;
    return c.getContext('2d');
  }

  const BODY_FONT = '400 22px "Cedarville Cursive", "Caveat", "Kalam", cursive';
  const HEADER_NAME_FONT = '400 26px "Cedarville Cursive", "Caveat", "Kalam", cursive';
  const HEADER_ROLL_FONT = '400 21px "Cedarville Cursive", "Caveat", "Kalam", cursive';
  const MARGIN_FONT = '400 21px "Cedarville Cursive", "Caveat", "Kalam", cursive';
  const LABEL_FONT = '400 18px "Cedarville Cursive", "Caveat", "Kalam", cursive';

  function wrapParagraph(ctx, text, font, maxWidth) {
    ctx.font = font;
    const rawLines = String(text || '').replace(/\r\n/g, '\n').split('\n');
    const out = [];

    for (const raw of rawLines) {
      const trimmed = raw.trimEnd();
      if (!trimmed) {
        out.push('');
        continue;
      }
      const leadingSpaces = raw.match(/^\s*/)?.[0]?.length || 0;
      const indentPx = Math.min(160, leadingSpaces * 8);
      const words = trimmed.trim().split(/\s+/);
      const prefixIndent = indentPx ? ' '.repeat(Math.floor(leadingSpaces / 2)) : '';
      let line = '';
      for (let i = 0; i < words.length; i++) {
        const w = words[i];
        const test = line ? `${line} ${w}` : w;
        if (ctx.measureText(test).width + indentPx <= maxWidth) {
          line = test;
        } else {
          if (line) {
            out.push(prefixIndent + line);
            line = '';
          }
          if (ctx.measureText(w).width + indentPx <= maxWidth) {
            line = w;
          } else {
            let part = '';
            for (const ch of w) {
              if (ctx.measureText(part + ch).width + indentPx > maxWidth && part) {
                out.push(prefixIndent + part);
                part = ch;
              } else {
                part += ch;
              }
            }
            line = part;
          }
        }
      }
      if (line) {
        out.push(prefixIndent + line);
      }
    }
    return out;
  }

  function paginateNotebook(nbData) {
    const ctx = getMeasureCtx();
    const rawSlots = [];
    const items = Array.isArray(nbData?.items) ? nbData.items : [];

    items.forEach((item, idx) => {
      const qLabel = String(item.qNumber || `Q${idx + 1}`).replace(/\.+$/, '');
      const paras = Array.isArray(item.answerParagraphs)
        ? item.answerParagraphs
        : [String(item.answer || '')];

      let placedQNum = false;
      paras.forEach((para) => {
        const cleanPara = String(para || '').trim();
        if (!cleanPara) return;
        const wrapped = wrapParagraph(ctx, cleanPara, BODY_FONT, MAX_TEXT_W);
        wrapped.forEach((wLine) => {
          if (!wLine) {
            rawSlots.push({ kind: 'blank', text: '', margin: '' });
          } else {
            rawSlots.push({
              kind: 'answer',
              text: wLine,
              margin: !placedQNum ? `${qLabel})` : ''
            });
            placedQNum = true;
          }
        });
      });

      if (item.diagram && Array.isArray(item.diagram.shapes) && item.diagram.shapes.length > 0) {
        rawSlots.push({ kind: 'diagram', diagram: item.diagram, heightLines: 6 });
      }

      if (idx < items.length - 1) {
        rawSlots.push({ kind: 'blank', text: '', margin: '' });
      }
    });

    while (rawSlots.length > 0 && rawSlots[rawSlots.length - 1].kind === 'blank') {
      rawSlots.pop();
    }

    const pages = [];
    let currentPage = [];
    let usedLines = 0;

    for (const slot of rawSlots) {
      const need = slot.kind === 'diagram' ? (slot.heightLines || 6) : 1;
      if (usedLines + need > LINES_PER_PAGE && currentPage.length > 0) {
        pages.push(currentPage);
        currentPage = [];
        usedLines = 0;
        if (slot.kind === 'blank') continue;
      }
      currentPage.push({ ...slot, startLine: usedLines });
      usedLines += need;
    }
    if (currentPage.length > 0) pages.push(currentPage);
    if (pages.length === 0) {
      pages.push([{ kind: 'answer', text: 'No content to render.', margin: '', startLine: 0 }]);
    }
    return pages;
  }

  function drawSpiralBinding(ctx) {
    // Realistic left spiral binding shadow + twin-wire rings matching real spiral registers
    const edgeGrad = ctx.createLinearGradient(0, 0, 44, 0);
    edgeGrad.addColorStop(0, 'rgba(38, 42, 52, 0.24)');
    edgeGrad.addColorStop(0.65, 'rgba(60, 64, 76, 0.08)');
    edgeGrad.addColorStop(1, 'rgba(60, 64, 76, 0)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, 44, PAGE_H);

    const holeSpacing = 54;
    for (let y = 44; y < PAGE_H - 30; y += holeSpacing) {
      // Punched square/rounded hole
      ctx.save();
      ctx.fillStyle = '#2b2f38';
      ctx.beginPath();
      ctx.arc(36, y, 7.5, 0, Math.PI * 2);
      ctx.fill();

      // Dark metallic twin-wire loop wrapping from left page edge into hole
      ctx.strokeStyle = '#1b1f27';
      ctx.lineWidth = 4.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-4, y - 5);
      ctx.quadraticCurveTo(18, y - 7, 36, y - 2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(2, y - 6.2);
      ctx.quadraticCurveTo(18, y - 7.8, 33, y - 3.2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawNotebookPaper(ctx, pageNum, nbData) {
    // Realistic natural cool off-white register paper (matches photo tone)
    const grad = ctx.createLinearGradient(0, 0, PAGE_W, PAGE_H);
    grad.addColorStop(0, '#f4f3ee');
    grad.addColorStop(0.5, '#f6f5f0');
    grad.addColorStop(1, '#efeee8');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);

    // Subtle paper micro-grain
    const rng = makeRng(pageNum * 9973 + 17);
    ctx.fillStyle = 'rgba(70, 75, 88, 0.025)';
    for (let i = 0; i < 700; i++) {
      ctx.fillRect(rng() * PAGE_W, rng() * PAGE_H, 1.4, 1.4);
    }

    // Horizontal grey-blue ruled lines
    ctx.strokeStyle = 'rgba(92, 108, 132, 0.46)';
    ctx.lineWidth = 1.15;
    for (let i = 0; i < LINES_PER_PAGE + 1; i++) {
      const y = FIRST_LINE_Y + i * LINE_GAP;
      if (y > PAGE_H - 36) break;
      ctx.beginPath();
      ctx.moveTo(42, y);
      ctx.lineTo(PAGE_W, y);
      ctx.stroke();
    }

    // Faint top header line + faint left margin line
    ctx.strokeStyle = 'rgba(198, 104, 122, 0.56)';
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.moveTo(42, TOP_RULE_Y);
    ctx.lineTo(PAGE_W, TOP_RULE_Y);
    ctx.stroke();

    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(MARGIN_X, 0);
    ctx.lineTo(MARGIN_X, PAGE_H);
    ctx.stroke();

    // Empty Page No. & Date outline box (never filled)
    ctx.save();
    ctx.strokeStyle = 'rgba(198, 104, 122, 0.48)';
    ctx.lineWidth = 1.1;
    ctx.strokeRect(PAGE_W - 204, 42, 146, 70);
    ctx.beginPath();
    ctx.moveTo(PAGE_W - 204, 77);
    ctx.lineTo(PAGE_W - 58, 77);
    ctx.stroke();
    ctx.font = '500 16px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = 'rgba(192, 92, 112, 0.72)';
    ctx.fillText('Page No.', PAGE_W - 192, 65);
    ctx.fillText('Date', PAGE_W - 192, 101);
    ctx.restore();

    drawSpiralBinding(ctx);

    // First-page optional top header supplied from backend .env
    if (pageNum === 1) {
      const h1 = String(nbData?.headerLine1 || '').trim();
      const h2 = String(nbData?.headerLine2 || '').trim();
      if (h1) drawConnectedLine(ctx, h1, TEXT_X, 74, HEADER_NAME_FONT, DARK_BLUE_PEN.heading, 'header-name');
      if (h2) drawConnectedLine(ctx, h2, TEXT_X + 2, 116, HEADER_ROLL_FONT, DARK_BLUE_PEN.heading, 'header-roll');
    }
  }

  function drawHandArrow(ctx, startX, baselineY, color, seedStr) {
    const rng = makeRng(hashStr(seedStr));
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = 0.88;
    const midY = baselineY - 7 + (rng() - 0.5) * 1.4;
    ctx.beginPath();
    ctx.moveTo(startX, midY - 2.4);
    ctx.lineTo(startX + 18, midY - 2.1);
    ctx.moveTo(startX, midY + 2.4);
    ctx.lineTo(startX + 18, midY + 2.1);
    ctx.moveTo(startX + 13, midY - 6);
    ctx.lineTo(startX + 21, midY);
    ctx.lineTo(startX + 13, midY + 6);
    ctx.stroke();
    ctx.restore();
    return 26;
  }

  function drawHandDoubleUnderline(ctx, startX, y, width, color, seedStr) {
    const rng = makeRng(hashStr(seedStr));
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.72;
    [0, 3.8].forEach((offset, idx) => {
      ctx.lineWidth = idx === 0 ? 1.5 : 1.15;
      ctx.beginPath();
      ctx.moveTo(startX, y + offset + (rng() - 0.5) * 1.2);
      for (let s = 1; s <= 5; s++) {
        ctx.lineTo(startX + (width * s) / 5, y + offset + (rng() - 0.5) * 1.5);
      }
      ctx.stroke();
    });
    ctx.restore();
  }

  function drawConnectedLine(ctx, text, startX, baselineY, font, color, seedStr) {
    if (!text) return 0;
    const rng = makeRng(hashStr(seedStr + '|' + text));
    ctx.save();
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.shadowColor = 'rgba(13, 33, 92, 0.2)';
    ctx.shadowBlur = 0.55;
    ctx.textBaseline = 'alphabetic';

    let x = startX + (rng() - 0.5) * 3;
    let remaining = text;

    // Preserve leading indent
    const leadMatch = remaining.match(/^(\s+)/);
    if (leadMatch) {
      x += leadMatch[1].length * 9;
      remaining = remaining.slice(leadMatch[1].length);
    }

    // Replace leading "=>" or "->" with hand-drawn arrow matching student notebook style
    if (/^(?:=>|->)\s*/.test(remaining)) {
      const adv = drawHandArrow(ctx, x, baselineY, color, seedStr + '-arr');
      x += adv + 8;
      remaining = remaining.replace(/^(?:=>|->)\s*/, '');
    }

    // Underline short label before ':' (e.g. "Unit cell:", "Primitive:", "Given:", "Formula:", "Ans:")
    let underlineEndIdx = -1;
    const colonMatch = remaining.match(/^([A-Za-z0-9 ()\/.-]{2,26}:)/);
    if (colonMatch) {
      underlineEndIdx = colonMatch[1].length;
    }

    const tokens = remaining.split(/(\s+)/);
    const spaceBase = ctx.measureText(' ').width;
    const slope = (rng() - 0.5) * 0.0016;
    let charPos = 0;
    let ulStart = null;
    let ulWidth = 0;

    for (const tok of tokens) {
      if (!tok) continue;
      if (/^\s+$/.test(tok)) {
        x += spaceBase * tok.length * (0.88 + rng() * 0.28);
        charPos += tok.length;
        continue;
      }

      const w = ctx.measureText(tok).width;
      const dy = (rng() - 0.5) * 1.6 + (x - startX) * slope;
      const rot = (rng() - 0.5) * 0.016;
      const alpha = 0.86 + rng() * 0.11;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x + w * 0.5, baselineY + dy);
      ctx.transform(1, 0, -0.06, 1, 0, 0);
      ctx.rotate(rot);
      ctx.fillText(tok, -w * 0.5, 0);
      ctx.restore();

      if (underlineEndIdx > 0 && charPos < underlineEndIdx) {
        if (ulStart === null) ulStart = x;
        ulWidth = x + w - ulStart;
      }

      x += w;
      charPos += tok.length;
    }

    if (ulStart !== null && ulWidth > 14) {
      drawHandDoubleUnderline(ctx, ulStart, baselineY + 5, ulWidth, color, seedStr + '-ul');
    }

    ctx.restore();
    return x - startX;
  }

  function drawHandSegment(ctx, x1, y1, x2, y2, rng) {
    const mx = (x1 + x2) / 2 + (rng() - 0.5) * 2.4;
    const my = (y1 + y2) / 2 + (rng() - 0.5) * 2.4;
    ctx.beginPath();
    ctx.moveTo(x1 + (rng() - 0.5) * 1.2, y1 + (rng() - 0.5) * 1.2);
    ctx.quadraticCurveTo(mx, my, x2 + (rng() - 0.5) * 1.2, y2 + (rng() - 0.5) * 1.2);
    ctx.stroke();
  }

  function drawDiagramBlock(ctx, diagram, topRuleY, heightLines, pageNum) {
    const boxX = TEXT_X + 40;
    const boxW = 460;
    const boxH = heightLines * LINE_GAP - 16;
    const boxY = topRuleY + 4;
    const rng = makeRng(hashStr(`diag-p${pageNum}-${topRuleY}-${diagram.caption || ''}`));

    ctx.save();
    ctx.strokeStyle = DARK_BLUE_PEN.heading;
    ctx.fillStyle = DARK_BLUE_PEN.heading;
    ctx.lineWidth = 1.85;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = 0.88;

    const px = (v) => boxX + (Math.max(0, Math.min(100, Number(v) || 0)) / 100) * boxW;
    const py = (v) => boxY + (Math.max(0, Math.min(100, Number(v) || 0)) / 100) * boxH;

    for (const sh of diagram.shapes || []) {
      if (!sh || !sh.type) continue;
      if (sh.type === 'line') {
        drawHandSegment(ctx, px(sh.x1), py(sh.y1), px(sh.x2), py(sh.y2), rng);
      } else if (sh.type === 'arrow') {
        const x1 = px(sh.x1), y1 = py(sh.y1), x2 = px(sh.x2), y2 = py(sh.y2);
        drawHandSegment(ctx, x1, y1, x2, y2, rng);
        const ang = Math.atan2(y2 - y1, x2 - x1);
        const len = 11;
        drawHandSegment(ctx, x2, y2, x2 - len * Math.cos(ang - 0.45), y2 - len * Math.sin(ang - 0.45), rng);
        drawHandSegment(ctx, x2, y2, x2 - len * Math.cos(ang + 0.45), y2 - len * Math.sin(ang + 0.45), rng);
      } else if (sh.type === 'rect') {
        const x = px(sh.x), y = py(sh.y), w = (Number(sh.w) || 10) / 100 * boxW, h = (Number(sh.h) || 10) / 100 * boxH;
        drawHandSegment(ctx, x, y, x + w, y, rng);
        drawHandSegment(ctx, x + w, y, x + w, y + h, rng);
        drawHandSegment(ctx, x + w, y + h, x, y + h, rng);
        drawHandSegment(ctx, x, y + h, x, y, rng);
      } else if (sh.type === 'circle') {
        const cx = px(sh.x), cy = py(sh.y), r = Math.max(3.5, ((Number(sh.r) || 3) / 100) * Math.min(boxW, boxH));
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      } else if (sh.type === 'text' && sh.text) {
        drawConnectedLine(ctx, String(sh.text), px(sh.x), py(sh.y), LABEL_FONT, DARK_BLUE_PEN.heading, `dl-${sh.text}`);
      }
    }

    if (diagram.caption) {
      drawConnectedLine(ctx, String(diagram.caption), boxX + boxW * 0.34, boxY + boxH + 14, LABEL_FONT, DARK_BLUE_PEN.heading, `dcap-${diagram.caption}`);
    }

    ctx.restore();
  }

  function renderPage(canvas, pageSlots, pageNum, totalPages, nbData) {
    if (!canvas) return;
    canvas.width = PAGE_W;
    canvas.height = PAGE_H;
    const ctx = canvas.getContext('2d');

    drawNotebookPaper(ctx, pageNum, nbData);

    pageSlots.forEach((slot, idx) => {
      const lineIdx = typeof slot.startLine === 'number' ? slot.startLine : idx;
      const ruleY = FIRST_LINE_Y + lineIdx * LINE_GAP;
      const baseline = ruleY - 7;
      const seed = `p${pageNum}-l${lineIdx}`;

      if (slot.kind === 'diagram' && slot.diagram) {
        drawDiagramBlock(ctx, slot.diagram, ruleY, slot.heightLines || 6, pageNum);
        return;
      }

      if (slot.margin) {
        drawConnectedLine(ctx, slot.margin, 64, baseline, MARGIN_FONT, DARK_BLUE_PEN.heading, `${seed}-margin`);
      }

      if (!slot.text || slot.kind === 'blank') return;

      drawConnectedLine(ctx, slot.text, TEXT_X, baseline, BODY_FONT, DARK_BLUE_PEN.answer, seed);
    });
  }

  async function hydrateCard(card, nbData) {
    if (!card || !nbData) return;
    card.dataset.rendered = 'true';
    await ensureFontsLoaded();

    const pages = paginateNotebook(nbData);
    let currentPage = 0;

    const title = nbData.title || 'Solved Assignment Notebook';
    const metaParts = [
      nbData.headerLine1 ? String(nbData.headerLine1).trim() : '',
      nbData.headerLine2 ? String(nbData.headerLine2).trim() : '',
      `${pages.length} ${pages.length === 1 ? 'Page' : 'Pages'}`
    ].filter(Boolean);
    card.innerHTML = `
      <div class="eva-nb-header">
        <div class="eva-nb-title-wrap">
          <img src="/logo.png?v=2" alt="Eva" class="eva-mail-mini-logo">
          <div>
            <div class="eva-nb-title">${escapeSafe(title)}</div>
            <div class="eva-nb-sub">${escapeSafe(metaParts.join(' · '))}</div>
          </div>
        </div>
        <div class="eva-nb-controls">
          <button type="button" class="eva-nb-pdf-btn">Download PDF</button>
        </div>
      </div>
      <div class="eva-nb-stage">
        <canvas class="eva-nb-canvas"></canvas>
      </div>
      <div class="eva-nb-footer">
        <button type="button" class="eva-nb-nav-btn eva-nb-prev">Prev Page</button>
        <span class="eva-nb-page-label">Page 1 of ${pages.length}</span>
        <button type="button" class="eva-nb-nav-btn eva-nb-next">Next Page</button>
      </div>
    `;

    const canvas = card.querySelector('.eva-nb-canvas');
    const pageLabel = card.querySelector('.eva-nb-page-label');
    const prevBtn = card.querySelector('.eva-nb-prev');
    const nextBtn = card.querySelector('.eva-nb-next');
    const pdfBtn = card.querySelector('.eva-nb-pdf-btn');

    function drawCurrent() {
      renderPage(canvas, pages[currentPage], currentPage + 1, pages.length, nbData);
      if (pageLabel) pageLabel.textContent = `Page ${currentPage + 1} of ${pages.length}`;
      if (prevBtn) prevBtn.disabled = currentPage <= 0;
      if (nextBtn) nextBtn.disabled = currentPage >= pages.length - 1;
    }

    prevBtn?.addEventListener('click', () => {
      if (currentPage > 0) {
        currentPage--;
        drawCurrent();
      }
    });

    nextBtn?.addEventListener('click', () => {
      if (currentPage < pages.length - 1) {
        currentPage++;
        drawCurrent();
      }
    });

    pdfBtn?.addEventListener('click', async () => {
      if (pdfBtn.disabled) return;
      const JsPDFCtor = window.jspdf && window.jspdf.jsPDF;
      if (!JsPDFCtor) {
        alert('PDF library is still loading. Please try again in a second.');
        return;
      }
      const origText = pdfBtn.textContent;
      pdfBtn.disabled = true;
      try {
        await ensureFontsLoaded();
        const doc = new JsPDFCtor({ orientation: 'portrait', unit: 'mm', format: 'a4' });
        const offCanvas = document.createElement('canvas');
        for (let i = 0; i < pages.length; i++) {
          pdfBtn.textContent = `Exporting (${i + 1}/${pages.length})...`;
          renderPage(offCanvas, pages[i], i + 1, pages.length, nbData);
          const imgData = offCanvas.toDataURL('image/jpeg', 0.93);
          if (i > 0) doc.addPage('a4', 'portrait');
          doc.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
        }
        const safeSlug = String(nbData.title || 'Assignment')
          .replace(/[^a-zA-Z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 36);
        const ownerSlug = String(nbData.headerLine1 || 'Notebook')
          .replace(/[^a-zA-Z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 28);
        doc.save(`${ownerSlug || 'Notebook'}_${safeSlug || 'Solutions'}.pdf`);
      } catch (err) {
        alert(`Failed to create PDF: ${err.message}`);
      } finally {
        pdfBtn.disabled = false;
        pdfBtn.textContent = origText;
      }
    });

    drawCurrent();
  }

  function escapeSafe(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function decodeB64(b64) {
    if (!b64) return null;
    try {
      const bin = atob(b64);
      const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch (e) {
      try { return JSON.parse(atob(b64)); } catch { return null; }
    }
  }

  function scan(container) {
    const root = container || document;
    root.querySelectorAll('.eva-notebook-card').forEach((card) => {
      if (card.dataset.rendered === 'true' && card.children.length > 0) return;
      const b64 = card.getAttribute('data-nb-b64');
      const data = b64 ? decodeB64(b64) : null;
      if (data) {
        hydrateCard(card, data);
        return;
      }
      const nbId = card.getAttribute('data-nb-id');
      if (nbId && !card.dataset.fetching) {
        card.dataset.fetching = 'true';
        fetch(`/api/notebook/${encodeURIComponent(nbId)}`)
          .then(r => (r.ok ? r.json() : null))
          .then(serverData => {
            if (serverData) hydrateCard(card, serverData);
          })
          .catch(() => {});
      }
    });
  }

  window.EvaNotebook = { scan, paginateNotebook, renderPage };
})();
