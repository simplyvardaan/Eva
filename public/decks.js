/**
 * EVA DECKS - Aesthetic Presentation Engine & Viewer
 * Human-designed Canva / Hackathon Slide Deck Renderer & Exporter
 */

(function () {
  'use strict';

  const decksMap = new Map();
  let currentModalDeck = null;
  let currentModalSlideIdx = 0;

  // Colors & Aesthetic Tokens
  const C = {
    paytmNavy: '#002970',
    paytmCyan: '#00BAF2',
    greenBadge: '#75C651',
    darkText: '#111827',
    mutedText: '#4B5563',
    borderBlack: '#111827',
    coral: '#DC2626',
    purple: '#8B5CF6',
    iceBlue: '#E0F2FE'
  };

  function renderBrandLogo(deck) {
    const rawBrand = String(deck?.brandName || "Inner Circle Hack '26").trim();
    if (/^paytm$/i.test(rawBrand)) {
      return '<span class="brand-text-navy">pay</span><span class="brand-text-cyan">tm</span>';
    }
    const compact = rawBrand.length > 28
      ? (deck?.shortName || rawBrand.split(/[:\-—]/)[0].trim().split(/\s+/).slice(0, 4).join(' ')).slice(0, 28)
      : rawBrand;
    return `<span class="brand-text-navy">${escapeHtml(compact.toUpperCase())}</span>`;
  }

  function renderSlideTopBar(deck) {
    return `
      <div class="slide-top-bar">
        <img src="/jiit-logo.png" alt="JIIT Logo" class="slide-jiit-logo" />
        <div class="slide-brand-header">${renderBrandLogo(deck)}</div>
      </div>
    `;
  }

  /**
   * Render individual slide HTML
   */
  function renderSlideHTML(slide, deck, scale = 1) {
    const type = slide.type || 'generic';
    const topBarHtml = renderSlideTopBar(deck);

    let content = '';

    switch (type) {
      case 'cover': {
        const rawT1 = String(slide.titlePart1 || "INNER CIRCLE HACK '26").trim();
        const rawT2 = String(slide.titlePart2 || '').trim();
        const mergedHack = (rawT1.toUpperCase() === 'INNER CIRCLE' && rawT2.toUpperCase() === "HACK '26")
          ? ["INNER CIRCLE HACK '26", '']
          : [rawT1, rawT2];
        content = `
          <div class="deck-slide cover-slide">
            ${topBarHtml}
            <div class="cover-layout">
              <div class="cover-left">
                <div class="cover-titles">
                  <h1 class="cover-heading-1">${escapeHtml(mergedHack[0])}</h1>
                  ${mergedHack[1] ? `<h1 class="cover-heading-2">${escapeHtml(mergedHack[1])}</h1>` : ''}
                  <div class="cover-heading-row">
                    <span class="cover-heading-highlight">${escapeHtml(slide.titleHighlight || 'EVA — PERSONAL AI')}</span>
                    <span class="cover-year-pill">${escapeHtml(slide.yearBadge || deck.year || '2026')}</span>
                  </div>
                </div>

                <div class="cover-problem-box">
                  <p class="cover-problem-text">
                    <strong>${escapeHtml(slide.problemTitle || 'Problem Statement:')}</strong>
                    ${escapeHtml(slide.problemDescription || deck.problemStatement || '')}
                  </p>
                </div>

                <div class="cover-team-section">
                  <h4 class="cover-team-label">${escapeHtml(slide.presentedByLabel || `PRESENTED BY ${String(deck.teamName || 'TEAM X').toUpperCase()}:`)}</h4>
                  <ul class="cover-team-list">
                    ${(slide.teamMembers || deck.teamMembers || []).map(m => `
                      <li class="${m.includes('Lead') ? 'team-highlight' : ''}">• ${escapeHtml(m)}</li>
                    `).join('')}
                  </ul>
                </div>
              </div>

              <div class="cover-right">
                <div class="vector-hero-stage">
                  <!-- Desktop Eva UI Window Frame -->
                  <div class="mockup-qr-card">
                    <img src="/eva-desktop-preview.jpg?v=3" alt="Eva Desktop UI" class="desktop-screen-preview" />
                  </div>
                  <!-- Smartphone Eva UI Mockup -->
                  <div class="mockup-phone">
                    <img src="/eva-phone-preview.jpg?v=3" alt="Eva Mobile UI" class="phone-screen-preview" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        `;
        break;
      }

      case 'problem': {
        const flow = slide.problemFlow || [];
        const f0 = flow[0] || { left: { title: 'Root Cause 1', desc: '' }, right: { title: 'Impact 1', desc: '' } };
        const f1 = flow[1] || { left: { title: 'Root Cause 2', desc: '' }, right: { title: 'Impact 2', desc: '' } };
        const f2 = flow[2] || { center: { title: 'Core Bottleneck', desc: '' } };
        content = `
          <div class="deck-slide problem-slide">
            ${topBarHtml}
            <div class="slide-top-header">
              <h2 class="two-tone-title">
                <span class="title-dark">${escapeHtml(slide.headerPart1 || 'PROBLEM')}</span>
                <span class="title-blue">${escapeHtml(slide.headerPart2 || 'STATEMENT')}</span>
              </h2>
            </div>
            <div class="problem-content-grid">
              <div class="problem-left-col">
                <p class="narrative-paragraph">${escapeHtml(slide.narrative || '')}</p>
                <div class="how-might-we-card">
                  <p><strong>How might we</strong> ${escapeHtml((slide.howMightWe || '').replace(/^How might we\s*/i, ''))}</p>
                </div>
              </div>
              <div class="problem-right-col">
                <div class="flow-row">
                  <div class="flow-card">
                    <span class="flow-title">${escapeHtml(f0.left?.title || '')}</span>
                    <span class="flow-sub">${escapeHtml(f0.left?.desc || '')}</span>
                  </div>
                  <div class="flow-arrow">→</div>
                  <div class="flow-card">
                    <span class="flow-title">${escapeHtml(f0.right?.title || '')}</span>
                    <span class="flow-sub">${escapeHtml(f0.right?.desc || '')}</span>
                  </div>
                </div>

                <div class="flow-row">
                  <div class="flow-card">
                    <span class="flow-title">${escapeHtml(f1.left?.title || '')}</span>
                    <span class="flow-sub">${escapeHtml(f1.left?.desc || '')}</span>
                  </div>
                  <div class="flow-arrow">→</div>
                  <div class="flow-card">
                    <span class="flow-title">${escapeHtml(f1.right?.title || '')}</span>
                    <span class="flow-sub">${escapeHtml(f1.right?.desc || '')}</span>
                  </div>
                </div>

                <div class="flow-connector-down"></div>
                <div class="flow-row justify-center">
                  <div class="flow-card guesswork-card">
                    <span class="flow-title">${escapeHtml(f2.center?.title || '')}</span>
                    <span class="flow-sub">${escapeHtml(f2.center?.desc || '')}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        `;
        break;
      }

      case 'solution': {
        const arch = slide.architecture || {};
        const inputs = arch.inputs || [{ name: 'Input', tech: 'Voice / Text' }, { name: 'Vision', tech: 'Screen / Cam' }, { name: 'Files', tech: 'Docs / Data' }];
        content = `
          <div class="deck-slide solution-slide">
            ${topBarHtml}
            <div class="slide-top-header">
              <h2 class="two-tone-title">
                <span class="title-dark">${escapeHtml(slide.headerPart1 || 'PROPOSED')}</span>
                <span class="title-blue">${escapeHtml(slide.headerPart2 || 'SOLUTION')}</span>
              </h2>
            </div>

            <!-- Architecture Diagram -->
            <div class="solution-arch-row">
              <div class="arch-inputs-col">
                ${inputs.slice(0, 3).map(inp => `
                  <div class="arch-pill pill-green"><strong>${escapeHtml(inp.name)}</strong><span>${escapeHtml(inp.tech)}</span></div>
                `).join('')}
              </div>
              <div class="arch-arrow">→</div>
              <div class="arch-box arch-engine">
                <span class="engine-title">${escapeHtml(arch.engine?.name || `${deck.shortName || 'AI'} Engine`)}</span>
                <span class="engine-sub">${escapeHtml(arch.engine?.tech || 'Gemini Reasoning')}</span>
              </div>
              <div class="arch-arrow">→</div>
              <div class="arch-box arch-tools">
                <span class="engine-title">${escapeHtml(arch.fixedTools?.name || 'Tool Layer')}</span>
                <span class="engine-sub">${escapeHtml(arch.fixedTools?.tech || 'Live APIs')}</span>
              </div>
              <div class="arch-arrow">→</div>
              <div class="arch-diamond">
                <span>${escapeHtml(arch.decision || 'Action needed?')}</span>
              </div>
              <div class="arch-branches">
                <div class="branch-row">
                  <span class="branch-tag">No →</span>
                  <div class="arch-pill pill-yellow"><strong>${escapeHtml(arch.pathNo?.name || 'Explain')}</strong><span>${escapeHtml(arch.pathNo?.tech || 'AI Response')}</span></div>
                  <span class="branch-arrow">→</span>
                  <div class="arch-pill pill-lime"><strong>${escapeHtml(arch.output?.name || 'User')}</strong><span>${escapeHtml(arch.output?.tech || 'Acts')}</span></div>
                </div>
                <div class="branch-row">
                  <span class="branch-tag">Yes ↓</span>
                  <div class="arch-pill pill-yellow"><strong>${escapeHtml(arch.pathYes?.name || 'Confirm')}</strong><span>${escapeHtml(arch.pathYes?.tech || 'User Gate')}</span></div>
                  <span class="branch-arrow">→</span>
                  <div class="arch-pill pill-purple"><strong>${escapeHtml(arch.execute?.name || 'Execute')}</strong><span>${escapeHtml(arch.execute?.tech || 'Live Action')}</span></div>
                </div>
              </div>
            </div>

            <!-- Numbered Key Features Grid -->
            <div class="solution-features-grid">
              ${(slide.keyFeatures || []).map(f => `
                <div class="feature-item">
                  <div class="feature-number-badge">${f.number}</div>
                  <div class="feature-text">
                    <h4 class="feature-title">${escapeHtml(f.title)}</h4>
                    <p class="feature-desc">${escapeHtml(f.desc)}</p>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        `;
        break;
      }

      case 'technical': {
        const steps = slide.pipelineSteps || [];
        const s6a = steps[5] || { title: 'Monitor', sub: 'Real-time Alerts' };
        const s6b = steps[6] || { title: 'Deliver', sub: 'Live Output' };
        content = `
          <div class="deck-slide technical-slide">
            ${topBarHtml}
            <div class="slide-top-header">
              <h2 class="two-tone-title">
                <span class="title-dark">${escapeHtml(slide.headerPart1 || 'TECHNICAL')}</span>
                <span class="title-blue">${escapeHtml(slide.headerPart2 || 'APPROACH')}</span>
              </h2>
            </div>

            <!-- Pipeline Row -->
            <div class="pipeline-row">
              ${steps.slice(0, 5).map((st, i) => `
                <div class="pipeline-card card-${st.border || 'dark'}">
                  <span class="step-num">${st.num}. ${escapeHtml(st.title)}</span>
                  <strong class="step-sub">${escapeHtml(st.sub)}</strong>
                </div>
                ${i < 4 ? '<div class="pipeline-arrow">→</div>' : ''}
              `).join('')}
              <div class="pipeline-arrow">→</div>
              <div class="pipeline-split-col">
                <div class="split-pill split-red">6.(a) ${escapeHtml(s6a.title)}<br><span>${escapeHtml(s6a.sub)}</span></div>
                <div class="split-pill split-purple">6.(b) ${escapeHtml(s6b.title)}<br><span>${escapeHtml(s6b.sub)}</span></div>
              </div>
            </div>

            <!-- Tech Stack & Value Highlights Row -->
            <div class="technical-bottom-row">
              <div class="tech-stack-box">
                <div class="tech-stack-center">
                  <span>TECH<br>STACK</span>
                </div>
                <div class="tech-stack-grid">
                  ${(slide.techStack || []).map(item => `
                    <div class="tech-item">
                      <span class="tech-cat">${escapeHtml(item.category)}</span>
                      <span class="tech-desc">${escapeHtml(item.desc)}</span>
                    </div>
                  `).join('')}
                </div>
              </div>

              <div class="tech-highlights-col">
                ${(slide.highlights || []).map(h => `
                  <div class="highlight-pill pill-color-${h.color || 'cyan'}">
                    <span class="pill-num-badge">${h.num}</span>
                    <span class="pill-text">${escapeHtml(h.text)}</span>
                  </div>
                `).join('')}
              </div>
            </div>
          </div>
        `;
        break;
      }

      case 'comparison':
        content = `
          <div class="deck-slide comparison-slide">
            ${topBarHtml}
            <div class="slide-top-header">
              <h2 class="two-tone-title">
                <span class="title-dark">${escapeHtml(slide.headerPart1 || 'USP & HOW')}</span>
                <span class="title-blue">${escapeHtml(slide.headerPart2 || 'WE ARE BETTER')}</span>
              </h2>
              <h3 class="comparison-subheading">${escapeHtml(slide.subheading || 'WHAT EXISTING SOLUTIONS LACKS')}</h3>
            </div>

            <!-- Comparison Table -->
            <div class="matrix-table-container">
              <table class="deck-matrix-table">
                <thead>
                  <tr>
                    ${(slide.table?.columns || []).map((col, idx) => `
                      <th class="${idx === (slide.table.columns.length - 1) ? 'col-highlight' : ''}">${escapeHtml(col)}</th>
                    `).join('')}
                  </tr>
                </thead>
                <tbody>
                  ${(slide.table?.rows || []).map(row => `
                    <tr>
                      ${row.map((cell, idx) => `
                        <td class="${idx === 0 ? 'text-left' : 'text-center'} ${idx === 4 ? 'col-highlight' : ''}">
                          ${cell === '✓' ? '<span class="cell-check">✓</span>' : (cell === '✗' ? '<span class="cell-cross">✗</span>' : `<span class="cell-dash">${escapeHtml(cell)}</span>`)}
                        </td>
                      `).join('')}
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>

            <!-- Bottom 3 Callout Badges -->
            <div class="matrix-callouts-row">
              ${(slide.callouts || []).map(c => `
                <div class="callout-card">
                  <span>${escapeHtml(c)}</span>
                </div>
              `).join('')}
            </div>
          </div>
        `;
        break;

      case 'impact':
        content = `
          <div class="deck-slide impact-slide">
            ${topBarHtml}
            <div class="slide-top-header">
              <h2 class="two-tone-title">
                <span class="title-dark">${escapeHtml(slide.headerPart1 || 'IMPACT &')}</span>
                <span class="title-blue">${escapeHtml(slide.headerPart2 || 'BENEFITS')}</span>
              </h2>
            </div>

            <!-- 4-Column Progression Flow -->
            <div class="impact-columns-row">
              ${(slide.columns || []).map((col, cIdx) => `
                <div class="impact-col">
                  <div class="impact-col-header">${escapeHtml(col.header)}</div>
                  <div class="impact-col-cards">
                    ${(col.items || []).map(it => `
                      <div class="impact-card">${escapeHtml(it)}</div>
                    `).join('')}
                  </div>
                </div>
                ${cIdx < 3 ? '<div class="impact-arrow-col"><span>→</span><span>→</span><span>→</span><span>→</span></div>' : ''}
              `).join('')}
            </div>

            <!-- Bottom Stakeholder Bubbles -->
            <div class="stakeholders-row">
              <span class="stakeholder-label">WHO GAINS??</span>
              <div class="bubbles-list">
                ${(slide.stakeholders || []).map(s => `
                  <div class="stakeholder-bubble">
                    <strong>${escapeHtml(s.name)}:</strong> ${escapeHtml(s.benefit)}
                  </div>
                `).join('')}
              </div>
            </div>
          </div>
        `;
        break;

      case 'business':
        content = `
          <div class="deck-slide business-slide">
            ${topBarHtml}
            <div class="slide-top-header">
              <h2 class="two-tone-title">
                <span class="title-dark">${escapeHtml(slide.headerPart1 || 'BUSINESS')}</span>
                <span class="title-blue">${escapeHtml(slide.headerPart2 || 'MODEL')}</span>
              </h2>
            </div>

            <!-- Business Model Canvas Map -->
            <div class="canvas-map-stage">
              <!-- Central Hub -->
              <div class="canvas-center-wrapper">
                <div class="canvas-post-it"></div>
                <div class="canvas-center-oval">
                  <span>${escapeHtml(slide.centerHub || deck.shortName || 'CORE')}</span>
                </div>
              </div>

              <!-- 6 Surrounding Cards -->
              <div class="canvas-cards-layout">
                <div class="canvas-col left-col">
                  ${(slide.cards || []).slice(0, 3).map(c => `
                    <div class="canvas-card">
                      <div class="card-header-bar">
                        <span class="card-title">${escapeHtml(c.title)}</span>
                        <span class="card-sub">${escapeHtml(c.sub)}</span>
                      </div>
                      <ul class="card-points">
                        ${(c.points || []).map(p => `<li>• ${escapeHtml(p)}</li>`).join('')}
                      </ul>
                    </div>
                  `).join('')}
                </div>

                <div class="canvas-col right-col">
                  ${(slide.cards || []).slice(3, 6).map(c => `
                    <div class="canvas-card">
                      <div class="card-header-bar">
                        <span class="card-title">${escapeHtml(c.title)}</span>
                        <span class="card-sub">${escapeHtml(c.sub)}</span>
                      </div>
                      <ul class="card-points">
                        ${(c.points || []).map(p => `<li>• ${escapeHtml(p)}</li>`).join('')}
                      </ul>
                    </div>
                  `).join('')}
                </div>
              </div>
            </div>
          </div>
        `;
        break;

      case 'closing':
        content = `
          <div class="deck-slide closing-slide">
            ${topBarHtml}
            <div class="closing-center-box">
              <div class="closing-title-3d">
                <span class="layer-back">${escapeHtml(slide.thankYouText || 'THANK YOU !!')}</span>
                <span class="layer-mid">${escapeHtml(slide.thankYouText || 'THANK YOU !!')}</span>
                <span class="layer-front">${escapeHtml(slide.thankYouText || 'THANK YOU !!')}</span>
              </div>
              <h3 class="closing-team-subtitle">${escapeHtml(slide.teamText || `TEAM NAME : ${(deck.teamName || 'TEAM').toUpperCase()}`)}</h3>
            </div>
          </div>
        `;
        break;

      default:
        content = `
          <div class="deck-slide generic-slide">
            ${topBarHtml}
            <div class="slide-top-header">
              <h2 class="two-tone-title">
                <span class="title-dark">${escapeHtml(slide.title || 'Slide')}</span>
              </h2>
            </div>
            <p>${escapeHtml(slide.content || '')}</p>
          </div>
        `;
        break;
    }

    return content;
  }

  function escapeHtml(text) {
    if (!text) return '';
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  /**
   * Initializes interactive deck cards injected into chat bubbles
   */
  function initDeckCard(cardEl) {
    if (cardEl.dataset.initialized) return;
    cardEl.dataset.initialized = 'true';

    const deckId = cardEl.getAttribute('data-deck-id');
    const deckB64 = cardEl.getAttribute('data-deck-b64');
    const pptxUrl = cardEl.getAttribute('data-pptx');

    if (!deckB64) return;

    let deck = null;
    try {
      const jsonStr = decodeURIComponent(escape(atob(deckB64)));
      deck = JSON.parse(jsonStr);
    } catch (e) {
      try {
        deck = JSON.parse(atob(deckB64));
      } catch (err) {
        console.error('Failed to parse deck json:', err);
        return;
      }
    }

    if (!deck || !deck.slides || deck.slides.length === 0) return;

    decksMap.set(deckId, {
      deck,
      pptxUrl,
      currentSlide: 0
    });

    const frameEl = cardEl.querySelector(`#frame-${deckId}`);
    const counterEl = cardEl.querySelector(`#counter-${deckId}`);
    const prevBtn = cardEl.querySelector('.deck-prev-btn');
    const nextBtn = cardEl.querySelector('.deck-next-btn');
    const presentBtn = cardEl.querySelector('.eva-btn-present');

    const updateInlineSlide = (idx) => {
      const state = decksMap.get(deckId);
      if (!state) return;
      state.currentSlide = Math.max(0, Math.min(idx, deck.slides.length - 1));
      
      const slide = deck.slides[state.currentSlide];
      frameEl.innerHTML = renderSlideHTML(slide, deck);
      if (counterEl) {
        counterEl.textContent = `Slide ${state.currentSlide + 1} of ${deck.slides.length}`;
      }
      if (prevBtn) prevBtn.disabled = state.currentSlide === 0;
      if (nextBtn) nextBtn.disabled = state.currentSlide === deck.slides.length - 1;
    };

    updateInlineSlide(0);

    if (prevBtn) {
      prevBtn.addEventListener('click', () => {
        const state = decksMap.get(deckId);
        if (state) updateInlineSlide(state.currentSlide - 1);
      });
    }

    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        const state = decksMap.get(deckId);
        if (state) updateInlineSlide(state.currentSlide + 1);
      });
    }

    if (presentBtn) {
      presentBtn.addEventListener('click', () => {
        openDeckModal(deckId);
      });
    }
  }

  /**
   * Fullscreen Presentation Modal Manager
   */
  function openDeckModal(deckId, initialSlide = 0) {
    const state = decksMap.get(deckId);
    if (!state) return;

    currentModalDeck = state.deck;
    currentModalSlideIdx = initialSlide || state.currentSlide || 0;

    const modal = document.getElementById('deck-modal');
    if (!modal) return;

    modal.classList.remove('hidden');
    document.body.classList.add('deck-modal-open');

    renderModalSlide();
    renderThumbnails();
  }

  function closeDeckModal() {
    const modal = document.getElementById('deck-modal');
    if (modal) modal.classList.add('hidden');
    document.body.classList.remove('deck-modal-open');
    currentModalDeck = null;
  }

  function renderModalSlide() {
    if (!currentModalDeck) return;
    const stage = document.getElementById('modal-deck-stage');
    const counter = document.getElementById('modal-slide-counter');
    const title = document.getElementById('modal-deck-title');

    const slide = currentModalDeck.slides[currentModalSlideIdx];
    if (stage) {
      stage.innerHTML = renderSlideHTML(slide, currentModalDeck);
    }
    if (counter) {
      counter.textContent = `${currentModalSlideIdx + 1} / ${currentModalDeck.slides.length}`;
    }
    if (title) {
      title.textContent = currentModalDeck.projectName || currentModalDeck.topic || 'Presentation';
    }
    const brandWrap = document.querySelector('#deck-modal .deck-brand-wrap');
    if (brandWrap) {
      brandWrap.innerHTML = renderBrandLogo(currentModalDeck);
    }

    // Highlight active thumbnail
    document.querySelectorAll('.deck-thumb-btn').forEach((btn, i) => {
      btn.classList.toggle('active', i === currentModalSlideIdx);
    });
  }

  function renderThumbnails() {
    if (!currentModalDeck) return;
    const thumbsContainer = document.getElementById('modal-thumbs-bar');
    if (!thumbsContainer) return;

    thumbsContainer.innerHTML = '';
    currentModalDeck.slides.forEach((slide, idx) => {
      const btn = document.createElement('button');
      btn.className = `deck-thumb-btn ${idx === currentModalSlideIdx ? 'active' : ''}`;
      btn.title = `Slide ${idx + 1}`;
      btn.innerHTML = `<span class="thumb-number">${idx + 1}</span>`;
      btn.addEventListener('click', () => {
        currentModalSlideIdx = idx;
        renderModalSlide();
      });
      thumbsContainer.appendChild(btn);
    });
  }

  // Keyboard navigation inside modal
  window.addEventListener('keydown', (e) => {
    const modal = document.getElementById('deck-modal');
    if (!modal || modal.classList.contains('hidden')) return;

    if (e.key === 'ArrowRight' || e.key === 'Space') {
      if (currentModalDeck && currentModalSlideIdx < currentModalDeck.slides.length - 1) {
        currentModalSlideIdx++;
        renderModalSlide();
      }
    } else if (e.key === 'ArrowLeft') {
      if (currentModalDeck && currentModalSlideIdx > 0) {
        currentModalSlideIdx--;
        renderModalSlide();
      }
    } else if (e.key === 'Escape') {
      closeDeckModal();
    }
  });

  // Global Deck Controller
  window.EvaDecks = {
    initCard: initDeckCard,
    open: openDeckModal,
    close: closeDeckModal,
    scan: () => {
      document.querySelectorAll('.eva-deck-card').forEach(initDeckCard);
    }
  };

  // Wire up modal listeners once DOM is ready
  document.addEventListener('DOMContentLoaded', () => {
    const closeBtn = document.getElementById('close-deck-modal-btn');
    if (closeBtn) closeBtn.addEventListener('click', closeDeckModal);

    const prevModalBtn = document.getElementById('modal-prev-slide');
    if (prevModalBtn) {
      prevModalBtn.addEventListener('click', () => {
        if (currentModalDeck && currentModalSlideIdx > 0) {
          currentModalSlideIdx--;
          renderModalSlide();
        }
      });
    }

    const nextModalBtn = document.getElementById('modal-next-slide');
    if (nextModalBtn) {
      nextModalBtn.addEventListener('click', () => {
        if (currentModalDeck && currentModalSlideIdx < currentModalDeck.slides.length - 1) {
          currentModalSlideIdx++;
          renderModalSlide();
        }
      });
    }

    const downloadModalBtn = document.getElementById('modal-download-pptx');
    if (downloadModalBtn) {
      downloadModalBtn.addEventListener('click', () => {
        if (currentModalDeck) {
          const state = decksMap.get(currentModalDeck.id);
          if (state && state.pptxUrl) {
            const a = document.createElement('a');
            a.href = state.pptxUrl;
            a.download = `deck_${currentModalDeck.id}.pptx`;
            a.click();
          }
        }
      });
    }
  });

})();
