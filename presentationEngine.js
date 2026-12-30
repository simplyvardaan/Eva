import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const pptxgen = require('pptxgenjs');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_VERCEL = Boolean(process.env.VERCEL);
const PRESENTATIONS_DIR = IS_VERCEL
  ? '/tmp/eva-presentations'
  : path.join(__dirname, 'public', 'presentations');

/**
 * Signature Canva / Hackathon Aesthetic Color Palette
 */
export const PALETTE = {
  bgWhite: 'FFFFFF',
  bgIceBlue: 'E0F2FE',
  bgLightGray: 'F8FAFC',
  textDark: '111827',
  textMuted: '4B5563',
  paytmNavy: '002970',
  paytmCyan: '00BAF2',
  accentGreen: '75C651',
  accentCoral: 'DC2626',
  accentPurple: '8B5CF6',
  cardLilac: 'F3E8FF',
  cardLime: 'ECFDF5',
  cardYellow: 'FEF9C3',
  cardPeach: 'FFEDD5',
  cardBlue: 'EFF6FF',
  borderBlack: '111827',
  borderLight: 'E2E8F0'
};

/**
 * Creates default presentation deck structure based on user topic & prompt
 */
export function buildPresentationDeck(options = {}) {
  const {
    topic = "Inner Circle Hack '26",
    projectName = "Smart AI Innovation Platform",
    shortName = "CORE",
    teamName = "Team X",
    year = "2026",
    brandName = "Inner Circle Hack '26",
    teamMembers = [
      "Team Lead"
    ],
    problemStatement = "Solving real-world workflow bottlenecks with fast, reliable, domain-grounded AI assistance.",
    customSlides = null
  } = options;

  if (customSlides && Array.isArray(customSlides) && customSlides.length > 0) {
    return {
      id: `deck_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      topic,
      projectName,
      shortName,
      teamName,
      year,
      brandName,
      teamMembers,
      problemStatement,
      slides: customSlides
    };
  }

  // 8-Slide Hackathon Master Deck
  const slides = [
    // Slide 1: Cover Slide
    {
      page: 1,
      type: "cover",
      brand: brandName,
      titlePart1: "INNER CIRCLE HACK '26",
      titlePart2: "",
      titleHighlight: projectName.toUpperCase(),
      yearBadge: year,
      problemTitle: "Problem Statement Title: Build the AI business partner for every Paytm merchant.",
      problemDescription: problemStatement,
      presentedByLabel: "PRESENTED BY:",
      teamMembers: teamMembers,
      heroGraphic: "qr_phone_mockup"
    },

    // Slide 2: Problem Statement
    {
      page: 2,
      type: "problem",
      headerPart1: "PROBLEM",
      headerPart2: "STATEMENT",
      narrative: "Millions of small merchants earn their income across cash and UPI, but little of it is visible, explained or usable. Cash sales leave no record, so lenders cannot see the real business and merchants turn to costly informal credit. The Soundbox on their counter only announces payments, so no one tells them why sales dropped or when cash will run short.",
      howMightWe: "How might we turn the Soundbox into an AI business partner that makes every merchant's business visible, explains it in their own language, and helps them act on it?",
      problemFlow: [
        {
          left: { title: "Cash Heavy Sales", desc: "Not in any record" },
          right: { title: "No Credit History", desc: "Lenders cannot see" }
        },
        {
          left: { title: "One-Way Soundbox", desc: "Only announces the sales" },
          right: { title: "No Guidance", desc: "No alerts, no insights" }
        },
        {
          center: { title: "Guesswork", desc: "Slow, costly growth" }
        }
      ]
    },

    // Slide 3: Proposed Solution
    {
      page: 3,
      type: "solution",
      headerPart1: "PROPOSED",
      headerPart2: "SOLUTION",
      architecture: {
        inputs: [
          { name: "Microphone", tech: "Silero VAD" },
          { name: "Camera", tech: "OpenCV, Bills, QR" },
          { name: "Scheduler", tech: "Cash-flow Alerts" }
        ],
        engine: { name: `${shortName} Engine`, tech: "Gemini STT + Flash" },
        fixedTools: { name: "Fixed Tools", tech: "FastAPI + Supabase DB" },
        decision: "Moves money or messages?",
        pathNo: { name: "Explain + Speak", tech: "Gemini + ElevenLabs" },
        pathYes: { name: "Tap to Confirm", tech: "Merchant Approves" },
        execute: { name: "Execute + Log", tech: "Supabase audit trail" },
        output: { name: "Merchant", tech: "Hears and Acts" }
      },
      keyFeatures: [
        {
          number: 1,
          title: "Multimodal Computer Vision",
          desc: "Inspects physical store bills, printed invoices, and QR codes held up to the camera, automatically identifying payee details, item lists, and amounts."
        },
        {
          number: 2,
          title: "Two-Way Conversational Assistant",
          desc: "Understands spoken Hindi, English, and Hinglish to answer financial queries, passbook feelings, and transaction commands seamlessly."
        },
        {
          number: 3,
          title: "Personalized 2-Step Security Code (PIN)",
          desc: "Requires a unique 4-digit security code uttered verbally by each user. Transactions are programmatically locked until this code is spoken and verified."
        },
        {
          number: 4,
          title: "Zero-Latency In-Memory Fast-Path",
          desc: "Resolves balance lookups and PIN verifications in sub-millisecond timeframes, offloading database sync asynchronously."
        },
        {
          number: 5,
          title: "Strict Domain Guardrail",
          desc: "Enforces financial-only conversations, deflecting non-fintech topics back to merchant business operations safely."
        }
      ]
    },

    // Slide 4: Technical Approach
    {
      page: 4,
      type: "technical",
      headerPart1: "TECHNICAL",
      headerPart2: "APPROACH",
      pipelineSteps: [
        { num: "1", title: "Voice & Vision Input", sub: "Merchant Speaks", border: "accentCoral" },
        { num: "2", title: "Speech to Text", sub: "Hindi, English or Hinglish", border: "paytmNavy" },
        { num: "3", title: "Find the Intent", sub: "Understand & Guard", border: "accentGreen" },
        { num: "4", title: "Secure Action Gate", sub: "Moves money or messages?", border: "borderBlack" },
        { num: "5", title: "Run & Explain", sub: "SQL Tool Execution", border: "accentPurple" },
        { num: "6", title: "Scheduler / Voice Reply", sub: "Hands-Free Audio", border: "paytmCyan" }
      ],
      techStack: [
        { category: "LANGUAGE", desc: "Python 3.11 / 3.12 (Cross-Platform)" },
        { category: "AUDIO", desc: "PyAudio + Silero VAD (Mic Stream)" },
        { category: "VISION", desc: "OpenCV + Document Express OCR" },
        { category: "AI / LLM", desc: "Gemini 1.5 Flash (STT + Reasoning)" },
        { category: "SECURITY", desc: "Two-factor PIN gate + Fintech Guardrails" },
        { category: "DATABASE", desc: "Supabase (PostgreSQL Ledger)" },
        { category: "FAST-PATH", desc: "Zero-latency in-memory cache" },
        { category: "VOICE OUTPUT", desc: "ElevenLabs TTS + Paytm Soundbox" }
      ],
      highlights: [
        { num: "1", text: "HANDS-FREE VOICE + VISION COPILOT AT THE COUNTER", color: "paytmCyan" },
        { num: "2", text: "TALK IN HINDI, ENGLISH OR HINGLISH", color: "accentGreen" },
        { num: "3", text: "SUB-MILLISECOND BALANCE & PASSBOOK ANSWERS", color: "cardYellow" },
        { num: "4", text: "PIN-PROTECTED, CONFIRM-BEFORE-PAY TRANSACTIONS", color: "cardPeach" }
      ]
    },

    // Slide 5: USP & Why We Are Better
    {
      page: 5,
      type: "comparison",
      headerPart1: "USP & HOW",
      headerPart2: "WE ARE BETTER",
      subheading: "WHAT EXISTING SOLUTIONS LACKS",
      table: {
        columns: ["Capability", "Paytm Soundbox", "UPI Apps", "Voice AI", shortName],
        rows: [
          ["Two-way conversational intelligence", "✗", "✗", "—", "✓"],
          ["Camera vision (bills & QR)", "✗", "✗", "✗", "✓"],
          ["100% hands-free counter operation", "—", "✗", "—", "✓"],
          ["Voice passbook & spend analytics", "✗", "—", "✗", "✓"],
          ["Personalized voice security PIN", "✗", "—", "✗", "✓"],
          ["Sub-millisecond balance lookups", "✗", "✗", "✗", "✓"],
          ["Fintech domain guardrails", "✗", "—", "✗", "✓"],
          ["Resilient cloud ledger sync", "—", "—", "—", "✓"]
        ]
      },
      callouts: [
        "Soundbox: speaks, never listens",
        "UPI apps: need hands, unlock and screen",
        "Voice AI: no payment security or vision"
      ]
    },

    // Slide 6: Impact & Benefits
    {
      page: 6,
      type: "impact",
      headerPart1: "IMPACT &",
      headerPart2: "BENEFITS",
      columns: [
        {
          header: "TODAY'S PAIN",
          items: [
            "Rush Hours: hands full, queues grow",
            "Manual books and slow balance checks",
            "Accidental or spoofed voice transfer",
            "Touchscreens and english-only tools"
          ]
        },
        {
          header: `WHAT ${shortName} DOES`,
          items: [
            "Hands-free voice + camera copilot",
            "In-memory ledger + voice passbook",
            "Draft first, then spoken PIN verification",
            "Hindi or English natural speech"
          ]
        },
        {
          header: "BENEFIT",
          items: [
            "Faster checkout: shorter queues for all",
            "Instant answers: balance & passbook by voice",
            "Safer payments: No PIN, no transaction",
            "Wider access: usable by regional merchants"
          ]
        },
        {
          header: "REAL WORLD IMPACT",
          items: [
            "More customers served at peak retail hours",
            "Zero closing-time reconciliation headaches",
            "Zero fraud losses or spoofed transactions",
            "Full digital financial inclusion for MSMEs"
          ]
        }
      ],
      stakeholders: [
        { name: "Merchants", benefit: "Faster, safer counters" },
        { name: "Customers", benefit: "Smoother payments" },
        { name: brandName, benefit: "Smarter merchant network" }
      ]
    },

    // Slide 7: Business Model Canvas
    {
      page: 7,
      type: "business",
      headerPart1: "BUSINESS",
      headerPart2: "MODEL",
      centerHub: shortName,
      cards: [
        {
          title: "CUSTOMER SEGMENTS",
          sub: "Who we serve",
          points: [
            "Kirana and grocery stores",
            "Food stalls and street vendors",
            "Retail counters & busy bazaars",
            "Existing Paytm Soundbox merchants",
            "Regional-language, first-time bank users"
          ]
        },
        {
          title: "VALUE PROPOSITION",
          sub: "Hands-free counter copilot",
          points: [
            "Voice + camera: scan, draft a bill",
            "Hindi, English and Hinglish",
            "Spoken PIN before any payment",
            "Instant balance, passbook, spends",
            "Protects at the counter 24/7"
          ]
        },
        {
          title: "CHANNELS",
          sub: "How we reach merchants",
          points: [
            "Paytm Soundbox upgrade & over-the-air",
            "Field sales and distributors",
            "Local marketplace onboarding",
            "In-store demo and word-of-mouth",
            "Voice-guided first-time setup"
          ]
        },
        {
          title: "REVENUE STREAMS",
          sub: "How we earn",
          points: [
            "Merchant subscription (monthly/annual)",
            "Fee per voice-initiated transaction",
            "Soundbox hardware bundle",
            "Analytics and insights add-on",
            "Partner micro-lending promotions"
          ]
        },
        {
          title: "KEY PARTNERS",
          sub: "What we build on",
          points: [
            "Paytm payments network",
            "Google Gemini (STT + reasoning)",
            "Supabase / cloud database",
            "ElevenLabs audio output",
            "Soundbox OEM hardware vendors"
          ]
        },
        {
          title: "COST STRUCTURE",
          sub: "Where money goes",
          points: [
            "LLM, speech and vision API usage",
            "Cloud database and sync ops",
            "Firmware and hardware upkeep",
            "Regional voice training & testing",
            "Security and regulatory compliance"
          ]
        }
      ]
    },

    // Slide 8: Closing Slide
    {
      page: 8,
      type: "closing",
      brand: brandName,
      thankYouText: "THANK YOU !!",
      teamText: `TEAM NAME : ${teamName.toUpperCase()}`,
      bgColor: PALETTE.bgIceBlue
    }
  ];

  const deckId = `deck_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  return {
    id: deckId,
    topic,
    projectName,
    shortName,
    teamName,
    year,
    brandName,
    teamMembers,
    problemStatement,
    slides
  };
}

/**
 * Creates genuine 16:9 PowerPoint (.pptx) file using PptxGenJS
 */
export async function createPptxFile(deckData) {
  const pptx = new pptxgen();
  pptx.layout = 'LAYOUT_16x9'; // 13.33 x 7.5 inches
  pptx.title = deckData.projectName || "Inner Circle Hack '26 Presentation Deck";
  pptx.author = deckData.teamMembers ? deckData.teamMembers.join(', ') : "Team Lead";
  const jiitLogoPath = path.join(__dirname, 'public', 'jiit-logo.png');
  const hasJiitLogo = fs.existsSync(jiitLogoPath);

  for (const slideData of deckData.slides) {
    const slide = pptx.addSlide();

    // Set background color
    if (slideData.type === 'closing') {
      slide.background = { color: PALETTE.bgIceBlue };
    } else {
      slide.background = { color: PALETTE.bgWhite };
    }

    // Top Left JIIT Logo
    if (hasJiitLogo) {
      slide.addImage({ path: jiitLogoPath, x: 0.45, y: 0.22, w: 0.56, h: 0.69 });
    }

    // Top Right Hackathon / Brand Header
    if (slideData.type !== 'closing') {
      const bName = String(deckData.brandName || "Inner Circle Hack '26").trim();
      if (/^paytm$/i.test(bName)) {
        slide.addText([
          { text: "pay", options: { color: PALETTE.paytmNavy, bold: true, fontSize: 18, fontFace: "Arial Black" } },
          { text: "tm", options: { color: PALETTE.paytmCyan, bold: true, fontSize: 18, fontFace: "Arial Black" } }
        ], { x: 11.2, y: 0.35, w: 1.8, h: 0.5, align: "right" });
      } else {
        slide.addText(bName.toUpperCase(), {
          x: 8.8, y: 0.35, w: 4.1, h: 0.5, align: "right",
          color: PALETTE.paytmNavy, bold: true, fontSize: 13, fontFace: "Arial Black"
        });
      }
    }

    // Render Slide Types
    switch (slideData.type) {
      case 'cover':
        renderPptxCover(slide, slideData, deckData, pptx);
        break;
      case 'problem':
        renderPptxProblem(slide, slideData, deckData, pptx);
        break;
      case 'solution':
        renderPptxSolution(slide, slideData, deckData, pptx);
        break;
      case 'technical':
        renderPptxTechnical(slide, slideData, deckData, pptx);
        break;
      case 'comparison':
        renderPptxComparison(slide, slideData, deckData, pptx);
        break;
      case 'impact':
        renderPptxImpact(slide, slideData, deckData, pptx);
        break;
      case 'business':
        renderPptxBusiness(slide, slideData, deckData, pptx);
        break;
      case 'closing':
        renderPptxClosing(slide, slideData, deckData, pptx);
        break;
      default:
        renderPptxGeneric(slide, slideData, deckData, pptx);
        break;
    }
  }

  const fileName = `deck_${deckData.id || Date.now()}.pptx`;
  const filePath = path.join(PRESENTATIONS_DIR, fileName);
  const pptxBuffer = await pptx.write({ outputType: 'nodebuffer' });
  const dataUrl = `data:application/vnd.openxmlformats-officedocument.presentationml.presentation;base64,${Buffer.from(pptxBuffer).toString('base64')}`;

  try {
    if (!fs.existsSync(PRESENTATIONS_DIR)) {
      fs.mkdirSync(PRESENTATIONS_DIR, { recursive: true });
    }
    fs.writeFileSync(filePath, Buffer.from(pptxBuffer));
  } catch (e) {}

  return {
    fileName,
    filePath,
    url: `/presentations/${fileName}`,
    dataUrl
  };
}

// ---------------------------------------------------------------------------
// PPTX Slide Renderers (Exact Canva Hackathon Pro Aesthetic)
// ---------------------------------------------------------------------------

function renderPptxCover(slide, data, deck, pptx) {
  const rawT1 = String(data.titlePart1 || "INNER CIRCLE HACK '26").trim();
  const rawT2 = String(data.titlePart2 || '').trim();
  const topTitle = (rawT1.toUpperCase() === 'INNER CIRCLE' && rawT2.toUpperCase() === "HACK '26")
    ? "INNER CIRCLE HACK '26"
    : (rawT2 ? `${rawT1} ${rawT2}` : rawT1);

  slide.addText([
    { text: `${topTitle}\n`, options: { bold: true, fontSize: 25, color: PALETTE.textDark, fontFace: "Arial" } },
    { text: `${data.titleHighlight || 'EVA — PERSONAL AI'} `, options: { bold: true, fontSize: 24, color: PALETTE.paytmNavy, fontFace: "Arial" } },
    { text: ` ${data.yearBadge || '2026'} `, options: { bold: true, fontSize: 18, color: "FFFFFF", fontFace: "Arial", highlight: PALETTE.accentGreen } }
  ], {
    x: 0.7,
    y: 1.15,
    w: 6.4,
    h: 1.85,
    lineSpacing: 34
  });

  // Problem statement text
  slide.addText([
    { text: "Problem Statement: ", options: { bold: true, fontSize: 13, color: PALETTE.textDark } },
    { text: data.problemDescription || deck.problemStatement || "", options: { fontSize: 12.5, color: PALETTE.textMuted } }
  ], {
    x: 0.7,
    y: 3.05,
    w: 6.4,
    h: 1.85,
    lineSpacing: 19
  });

  // Presented By section
  slide.addText(data.presentedByLabel || `PRESENTED BY ${String(deck.teamName || 'TEAM X').toUpperCase()}:`, {
    x: 0.7,
    y: 5.05,
    w: 4.5,
    h: 0.35,
    fontSize: 13.5,
    bold: true,
    color: PALETTE.textDark
  });

  const memberLines = (data.teamMembers || deck.teamMembers || []).map(m => ({
    text: `• ${m}\n`,
    options: { fontSize: 13, color: PALETTE.textDark, bold: m.includes('Lead') }
  }));

  slide.addText(memberLines, {
    x: 0.7,
    y: 5.45,
    w: 5.5,
    h: 1.4,
    lineSpacing: 20
  });

  // Right Side Hero Showcase (Desktop UI Card + Mobile UI Phone)
  const desktopPreviewPath = path.join(__dirname, 'public', 'eva-desktop-preview.jpg');
  const hasDesktopPreview = fs.existsSync(desktopPreviewPath);
  const phonePreviewPath = path.join(__dirname, 'public', 'eva-phone-preview.jpg');
  const hasPhonePreview = fs.existsSync(phonePreviewPath);

  slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
    x: 7.45,
    y: 1.45,
    w: 4.5,
    h: 2.32,
    fill: { color: "FFFFFF" },
    line: { color: PALETTE.borderBlack, width: 2.5 },
    rectRadius: 0.2
  });

  if (hasDesktopPreview) {
    slide.addImage({
      path: desktopPreviewPath,
      x: 7.5,
      y: 1.5,
      w: 4.4,
      h: 2.22,
      sizing: { type: 'contain', w: 4.4, h: 2.22 }
    });
  }

  slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
    x: 10.65,
    y: 2.5,
    w: 2.22,
    h: 3.56,
    fill: { color: hasPhonePreview ? "070914" : "FFFFFF" },
    line: { color: PALETTE.borderBlack, width: 3 },
    rectRadius: 0.35
  });

  if (hasPhonePreview) {
    slide.addImage({
      path: phonePreviewPath,
      x: 10.71,
      y: 2.56,
      w: 2.10,
      h: 3.44,
      sizing: { type: 'contain', w: 2.10, h: 3.44 }
    });
  } else {
    slide.addShape(pptx.shapes.OVAL, {
      x: 11.15,
      y: 3.7,
      w: 1.2,
      h: 1.2,
      line: { color: PALETTE.borderBlack, width: 3 },
      fill: { color: "FFFFFF" }
    });
  }
}

function renderPptxProblem(slide, data, deck, pptx) {
  // Two-Tone Heading
  slide.addText([
    { text: `${data.headerPart1 || 'PROBLEM'} `, options: { bold: true, fontSize: 26, color: PALETTE.textDark } },
    { text: data.headerPart2 || 'STATEMENT', options: { bold: true, fontSize: 26, color: PALETTE.paytmNavy } }
  ], {
    x: 0.8,
    y: 0.6,
    w: 11.5,
    h: 0.6,
    align: "center"
  });

  // Left Column Narrative
  slide.addText(data.narrative || "", {
    x: 0.8,
    y: 1.6,
    w: 5.2,
    h: 2.0,
    fontSize: 13,
    color: PALETTE.textDark,
    lineSpacing: 20
  });

  // How Might We Callout Card (Black border + drop shadow)
  slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
    x: 0.8,
    y: 4.0,
    w: 5.2,
    h: 2.4,
    fill: { color: "FFFFFF" },
    line: { color: PALETTE.borderBlack, width: 2 },
    rectRadius: 0.25,
    shadow: { type: 'outer', angle: 45, distance: 4, blur: 0, color: '000000', opacity: 0.8 }
  });

  slide.addText([
    { text: "How might we ", options: { bold: true, fontSize: 13, color: PALETTE.textDark } },
    { text: (data.howMightWe || "").replace(/^How might we\s*/i, ''), options: { fontSize: 13, color: PALETTE.textDark } }
  ], {
    x: 1.0,
    y: 4.2,
    w: 4.8,
    h: 2.0,
    lineSpacing: 19
  });

  // Right Column Flowchart Cards (dynamic problemFlow)
  const flow = data.problemFlow || [
    { left: { title: "Manual Friction", desc: "Slow scattered tools" }, right: { title: "Lost Context", desc: "Repeated effort" } },
    { left: { title: "Static Output", desc: "No direct action" }, right: { title: "Delayed Results", desc: "Manual follow-up" } },
    { center: { title: "Bottleneck", desc: "Lower productivity" } }
  ];
  const r0 = flow[0] || {};
  const r1 = flow[1] || {};
  const r2 = flow[2] || {};

  // Row 1 Left
  slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
    x: 6.8, y: 1.6, w: 2.4, h: 1.1,
    fill: { color: "FFFFFF" }, line: { color: PALETTE.borderBlack, width: 2 }, rectRadius: 0.2,
    shadow: { type: 'outer', angle: 45, distance: 3, blur: 0, color: '000000', opacity: 0.75 }
  });
  slide.addText([
    { text: `${r0.left?.title || 'Root Cause 1'}\n`, options: { bold: true, fontSize: 12, color: PALETTE.textDark } },
    { text: r0.left?.desc || '', options: { fontSize: 10, color: PALETTE.textMuted } }
  ], { x: 6.8, y: 1.65, w: 2.4, h: 1.0, align: "center" });

  slide.addText("→", { x: 9.25, y: 1.85, w: 0.6, h: 0.5, fontSize: 18, bold: true, color: PALETTE.textDark, align: "center" });

  // Row 1 Right
  slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
    x: 9.9, y: 1.6, w: 2.4, h: 1.1,
    fill: { color: "FFFFFF" }, line: { color: PALETTE.borderBlack, width: 2 }, rectRadius: 0.2,
    shadow: { type: 'outer', angle: 45, distance: 3, blur: 0, color: '000000', opacity: 0.75 }
  });
  slide.addText([
    { text: `${r0.right?.title || 'Impact 1'}\n`, options: { bold: true, fontSize: 12, color: PALETTE.textDark } },
    { text: r0.right?.desc || '', options: { fontSize: 10, color: PALETTE.textMuted } }
  ], { x: 9.9, y: 1.65, w: 2.4, h: 1.0, align: "center" });

  // Row 2 Left
  slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
    x: 6.8, y: 3.2, w: 2.4, h: 1.1,
    fill: { color: "FFFFFF" }, line: { color: PALETTE.borderBlack, width: 2 }, rectRadius: 0.2,
    shadow: { type: 'outer', angle: 45, distance: 3, blur: 0, color: '000000', opacity: 0.75 }
  });
  slide.addText([
    { text: `${r1.left?.title || 'Root Cause 2'}\n`, options: { bold: true, fontSize: 12, color: PALETTE.textDark } },
    { text: r1.left?.desc || '', options: { fontSize: 10, color: PALETTE.textMuted } }
  ], { x: 6.8, y: 3.25, w: 2.4, h: 1.0, align: "center" });

  slide.addText("→", { x: 9.25, y: 3.45, w: 0.6, h: 0.5, fontSize: 18, bold: true, color: PALETTE.textDark, align: "center" });

  // Row 2 Right
  slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
    x: 9.9, y: 3.2, w: 2.4, h: 1.1,
    fill: { color: "FFFFFF" }, line: { color: PALETTE.borderBlack, width: 2 }, rectRadius: 0.2,
    shadow: { type: 'outer', angle: 45, distance: 3, blur: 0, color: '000000', opacity: 0.75 }
  });
  slide.addText([
    { text: `${r1.right?.title || 'Impact 2'}\n`, options: { bold: true, fontSize: 12, color: PALETTE.textDark } },
    { text: r1.right?.desc || '', options: { fontSize: 10, color: PALETTE.textMuted } }
  ], { x: 9.9, y: 3.25, w: 2.4, h: 1.0, align: "center" });

  // Connecting line down to Bottom Card
  slide.addShape(pptx.shapes.LINE, { x: 12.4, y: 2.15, w: 0, h: 3.4, line: { color: PALETTE.borderBlack, width: 1.5 } });
  slide.addShape(pptx.shapes.LINE, { x: 10.8, y: 5.55, w: 1.6, h: 0, line: { color: PALETTE.borderBlack, width: 1.5 } });

  // Card 3: Core Bottleneck
  slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
    x: 8.4, y: 5.0, w: 2.4, h: 1.1,
    fill: { color: "FFFFFF" }, line: { color: PALETTE.borderBlack, width: 2 }, rectRadius: 0.2,
    shadow: { type: 'outer', angle: 45, distance: 3, blur: 0, color: '000000', opacity: 0.75 }
  });
  slide.addText([
    { text: `${r2.center?.title || 'Core Bottleneck'}\n`, options: { bold: true, fontSize: 12, color: PALETTE.textDark } },
    { text: r2.center?.desc || '', options: { fontSize: 10, color: PALETTE.textMuted } }
  ], { x: 8.4, y: 5.05, w: 2.4, h: 1.0, align: "center" });
}

function renderPptxSolution(slide, data, deck, pptx) {
  slide.addText([
    { text: `${data.headerPart1 || 'PROPOSED'} `, options: { bold: true, fontSize: 26, color: PALETTE.textDark } },
    { text: data.headerPart2 || 'SOLUTION', options: { bold: true, fontSize: 26, color: PALETTE.paytmNavy } }
  ], { x: 0.8, y: 0.45, w: 11.5, h: 0.55, align: "center" });

  // Top Architecture Diagram
  const arch = data.architecture || {};
  // Inputs (left stack)
  const inputs = arch.inputs || [{ name: "Microphone", tech: "VAD" }, { name: "Camera", tech: "OCR" }, { name: "Scheduler", tech: "Alerts" }];
  inputs.forEach((inp, i) => {
    slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
      x: 0.8, y: 1.25 + i * 0.75, w: 1.7, h: 0.6,
      fill: { color: "F0FDF4" }, line: { color: PALETTE.accentGreen, width: 1.5 }, rectRadius: 0.25
    });
    slide.addText([
      { text: `${inp.name}\n`, options: { bold: true, fontSize: 9.5, color: PALETTE.textDark } },
      { text: inp.tech, options: { fontSize: 8, color: PALETTE.textMuted } }
    ], { x: 0.8, y: 1.28 + i * 0.75, w: 1.7, h: 0.55, align: "center" });

    slide.addText("→", { x: 2.55, y: 1.35 + i * 0.75, w: 0.4, h: 0.4, fontSize: 14, color: PALETTE.paytmCyan });
  });

  // Core Engine (Lilac card)
  slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
    x: 3.0, y: 1.6, w: 1.8, h: 1.2,
    fill: { color: PALETTE.cardLilac }, line: { color: PALETTE.accentPurple, width: 1.5 }, rectRadius: 0.25
  });
  slide.addText([
    { text: `${arch.engine?.name || 'ARTH Engine'}\n`, options: { bold: true, fontSize: 12, color: PALETTE.textDark } },
    { text: arch.engine?.tech || "Gemini STT+Flash", options: { fontSize: 9.5, color: PALETTE.accentPurple } }
  ], { x: 3.0, y: 1.8, w: 1.8, h: 0.8, align: "center" });

  slide.addText("→", { x: 4.85, y: 2.0, w: 0.4, h: 0.4, fontSize: 16, color: PALETTE.accentGreen });

  // Fixed Tools
  slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
    x: 5.3, y: 1.75, w: 1.7, h: 0.9,
    fill: { color: "F0FDF4" }, line: { color: PALETTE.accentGreen, width: 1.5 }, rectRadius: 0.2
  });
  slide.addText([
    { text: `${arch.fixedTools?.name || 'Tool Layer'}\n`, options: { bold: true, fontSize: 10.5, color: PALETTE.textDark } },
    { text: arch.fixedTools?.tech || "API + Storage", options: { fontSize: 8.5, color: PALETTE.textMuted } }
  ], { x: 5.3, y: 1.85, w: 1.7, h: 0.7, align: "center" });

  slide.addText("→", { x: 7.05, y: 2.0, w: 0.4, h: 0.4, fontSize: 16, color: PALETTE.accentGreen });

  // Decision Diamond
  slide.addShape(pptx.shapes.DIAMOND, {
    x: 7.5, y: 1.55, w: 1.8, h: 1.3,
    fill: { color: "FFFFFF" }, line: { color: PALETTE.accentGreen, width: 2 }
  });
  slide.addText(arch.decision || "Action\nRequired?", {
    x: 7.5, y: 1.85, w: 1.8, h: 0.7,
    fontSize: 9, bold: true, color: PALETTE.textDark, align: "center"
  });

  // Decision Branches
  // "No" Path
  slide.addText("No →", { x: 9.35, y: 1.8, w: 0.6, h: 0.35, fontSize: 10, bold: true, color: PALETTE.paytmNavy });
  slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
    x: 10.0, y: 1.65, w: 1.4, h: 0.65,
    fill: { color: "FEF9C3" }, line: { color: "CA8A04", width: 1.2 }, rectRadius: 0.2
  });
  slide.addText(`${arch.pathNo?.name || 'Explain'}\n${arch.pathNo?.tech || 'AI Output'}`, { x: 10.0, y: 1.7, w: 1.4, h: 0.55, fontSize: 8, bold: true, align: "center" });

  slide.addText("→", { x: 11.45, y: 1.8, w: 0.3, h: 0.35, fontSize: 12, color: PALETTE.accentGreen });
  slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
    x: 11.8, y: 1.65, w: 1.2, h: 0.65,
    fill: { color: "DCFCE7" }, line: { color: PALETTE.accentGreen, width: 1.2 }, rectRadius: 0.2
  });
  slide.addText(`${arch.output?.name || 'User'}\n${arch.output?.tech || 'Acts'}`, { x: 11.8, y: 1.7, w: 1.2, h: 0.55, fontSize: 8.5, bold: true, align: "center" });

  // "Yes" Path
  slide.addText("Yes ↓", { x: 8.1, y: 2.85, w: 0.6, h: 0.3, fontSize: 9.5, bold: true, color: PALETTE.paytmNavy });
  slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
    x: 7.7, y: 3.15, w: 1.5, h: 0.6,
    fill: { color: "FEF9C3" }, line: { color: "CA8A04", width: 1.2 }, rectRadius: 0.15
  });
  slide.addText(`${arch.pathYes?.name || 'Verify'}\n${arch.pathYes?.tech || 'User Confirm'}`, { x: 7.7, y: 3.2, w: 1.5, h: 0.5, fontSize: 8, bold: true, align: "center" });

  slide.addText("→", { x: 9.25, y: 3.3, w: 0.3, h: 0.3, fontSize: 12, color: PALETTE.paytmNavy });
  slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
    x: 9.6, y: 3.15, w: 1.5, h: 0.6,
    fill: { color: PALETTE.cardLilac }, line: { color: PALETTE.accentPurple, width: 1.2 }, rectRadius: 0.15
  });
  slide.addText(`${arch.execute?.name || 'Execute'}\n${arch.execute?.tech || 'Audit Log'}`, { x: 9.6, y: 3.2, w: 1.5, h: 0.5, fontSize: 8, bold: true, align: "center" });

  // Bottom Half: 5 Numbered Feature Items
  slide.addShape(pptx.shapes.LINE, { x: 6.6, y: 4.1, w: 0, h: 3.1, line: { color: PALETTE.paytmNavy, width: 1.5 } });

  const feats = data.keyFeatures || [];
  // Left side features (1, 2, 3)
  feats.slice(0, 3).forEach((f, i) => {
    // Number badge circle
    slide.addShape(pptx.shapes.OVAL, {
      x: 0.8, y: 4.2 + i * 1.05, w: 0.45, h: 0.45,
      fill: { color: PALETTE.paytmNavy }, line: { color: PALETTE.paytmNavy }
    });
    slide.addText(`${f.number || (i + 1)}`, {
      x: 0.8, y: 4.2 + i * 1.05, w: 0.45, h: 0.45,
      fontSize: 12, bold: true, color: "FFFFFF", align: "center", valign: "middle"
    });

    slide.addText([
      { text: `${f.title}\n`, options: { bold: true, fontSize: 11, color: PALETTE.accentCoral } },
      { text: f.desc, options: { fontSize: 9.5, color: PALETTE.textDark } }
    ], { x: 1.35, y: 4.15 + i * 1.05, w: 5.0, h: 0.95, lineSpacing: 14 });
  });

  // Right side features (4, 5)
  feats.slice(3, 5).forEach((f, i) => {
    slide.addShape(pptx.shapes.OVAL, {
      x: 6.9, y: 4.4 + i * 1.3, w: 0.45, h: 0.45,
      fill: { color: PALETTE.paytmNavy }, line: { color: PALETTE.paytmNavy }
    });
    slide.addText(`${f.number || (i + 4)}`, {
      x: 6.9, y: 4.4 + i * 1.3, w: 0.45, h: 0.45,
      fontSize: 12, bold: true, color: "FFFFFF", align: "center", valign: "middle"
    });

    slide.addText([
      { text: `${f.title}\n`, options: { bold: true, fontSize: 11, color: PALETTE.accentCoral } },
      { text: f.desc, options: { fontSize: 9.5, color: PALETTE.textDark } }
    ], { x: 7.45, y: 4.35 + i * 1.3, w: 5.3, h: 1.15, lineSpacing: 14 });
  });
}

function renderPptxTechnical(slide, data, deck, pptx) {
  slide.addText([
    { text: `${data.headerPart1 || 'TECHNICAL'} `, options: { bold: true, fontSize: 26, color: PALETTE.textDark } },
    { text: data.headerPart2 || 'APPROACH', options: { bold: true, fontSize: 26, color: PALETTE.paytmNavy } }
  ], { x: 0.8, y: 0.4, w: 11.5, h: 0.55, align: "center" });

  // Top Pipeline Flow (6 connected step cards)
  const steps = data.pipelineSteps || [];
  const cardW = 1.8;
  const gap = 0.2;
  const startX = 0.8;
  const stepColors = [PALETTE.accentCoral, PALETTE.paytmNavy, PALETTE.accentGreen, PALETTE.borderBlack, PALETTE.accentPurple, "EC4899"];

  steps.slice(0, 5).forEach((step, i) => {
    const x = startX + i * (cardW + gap);
    slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
      x, y: 1.25, w: cardW, h: 1.4,
      fill: { color: "FFFFFF" },
      line: { color: stepColors[i % stepColors.length], width: 1.8 },
      rectRadius: 0.2
    });

    slide.addText([
      { text: `${step.num}. ${step.title}\n`, options: { bold: true, fontSize: 10, color: stepColors[i % stepColors.length] } },
      { text: `${step.sub}\n`, options: { bold: true, fontSize: 9.5, color: PALETTE.textDark } }
    ], { x: x + 0.05, y: 1.35, w: cardW - 0.1, h: 1.2, align: "center" });

    if (i < 4) {
      slide.addText("→", { x: x + cardW, y: 1.7, w: gap, h: 0.4, fontSize: 14, color: PALETTE.textMuted, align: "center" });
    }
  });

  // Split Step 6 (Dynamic or Fallback)
  const step6a = steps[5] || { title: 'Monitor', sub: 'Real-time Checks' };
  const step6b = steps[6] || { title: 'Deliver', sub: 'Instant Output' };
  slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
    x: startX + 5 * (cardW + gap), y: 1.05, w: 1.8, h: 0.85,
    fill: { color: "FFFFFF" }, line: { color: "EC4899", width: 1.6 }, rectRadius: 0.15
  });
  slide.addText(`6.(a) ${step6a.title}\n${step6a.sub}`, {
    x: startX + 5 * (cardW + gap), y: 1.1, w: 1.8, h: 0.75, fontSize: 8.5, bold: true, color: "DC2626", align: "center"
  });

  slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
    x: startX + 5 * (cardW + gap), y: 2.05, w: 1.8, h: 0.85,
    fill: { color: "FFFFFF" }, line: { color: "A855F7", width: 1.6 }, rectRadius: 0.15
  });
  slide.addText(`6.(b) ${step6b.title}\n${step6b.sub}`, {
    x: startX + 5 * (cardW + gap), y: 2.1, w: 1.8, h: 0.75, fontSize: 8.5, bold: true, color: "7C3AED", align: "center"
  });

  // Bottom Left: Tech Stack Box
  slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
    x: 0.8, y: 3.2, w: 7.2, h: 3.9,
    fill: { color: "FFFFFF" }, line: { color: PALETTE.borderBlack, width: 2 }, rectRadius: 0.25
  });

  // Central "TECH STACK" Badge
  slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
    x: 3.8, y: 4.8, w: 1.4, h: 0.8,
    fill: { color: PALETTE.cardLilac }, line: { color: PALETTE.borderBlack, width: 2 }, rectRadius: 0.2,
    shadow: { type: 'outer', angle: 45, distance: 3, blur: 0, color: '000000', opacity: 0.8 }
  });
  slide.addText("TECH\nSTACK", {
    x: 3.8, y: 4.85, w: 1.4, h: 0.7,
    fontSize: 11, bold: true, color: PALETTE.textDark, align: "center"
  });

  // Tech stack nodes
  const stack = data.techStack || [];
  stack.slice(0, 8).forEach((item, idx) => {
    const isLeft = idx < 4;
    const colX = isLeft ? 1.0 : 5.4;
    const rowY = 3.4 + (idx % 4) * 0.9;

    slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
      x: colX, y: rowY, w: 2.5, h: 0.72,
      fill: { color: "F8FAFC" }, line: { color: PALETTE.borderLight, width: 1 }, rectRadius: 0.15
    });

    slide.addText([
      { text: `${item.category}\n`, options: { bold: true, fontSize: 8, color: PALETTE.paytmNavy } },
      { text: item.desc, options: { fontSize: 8, color: PALETTE.textDark } }
    ], { x: colX + 0.1, y: rowY + 0.05, w: 2.3, h: 0.62 });
  });

  // Bottom Right: 4 Value Highlight Pills
  const highlights = data.highlights || [
    { num: "1", text: "HANDS-FREE VOICE + VISION COPILOT AT THE COUNTER", color: PALETTE.paytmCyan },
    { num: "2", text: "TALK IN HINDI, ENGLISH OR HINGLISH", color: PALETTE.accentGreen },
    { num: "3", text: "SUB-MILLISECOND BALANCE & PASSBOOK ANSWERS", color: "F59E0B" },
    { num: "4", text: "PIN-PROTECTED, CONFIRM-BEFORE-PAY TRANSACTIONS", color: "EF4444" }
  ];

  highlights.forEach((h, i) => {
    const y = 3.4 + i * 0.9;
    // Pill background
    slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
      x: 8.3, y, w: 4.2, h: 0.75,
      fill: { color: PALETTE[h.color] || h.color || PALETTE.paytmCyan }, rectRadius: 0.35
    });

    // Circular number cap
    slide.addShape(pptx.shapes.OVAL, {
      x: 8.4, y: y + 0.1, w: 0.55, h: 0.55,
      fill: { color: "FFFFFF" }
    });
    slide.addText(h.num, {
      x: 8.4, y: y + 0.1, w: 0.55, h: 0.55,
      fontSize: 12, bold: true, color: PALETTE.textDark, align: "center", valign: "middle"
    });

    // Pill Text
    slide.addText(h.text, {
      x: 9.05, y: y + 0.08, w: 3.35, h: 0.6,
      fontSize: 9, bold: true, color: PALETTE.textDark, valign: "middle"
    });
  });
}

function renderPptxComparison(slide, data, deck, pptx) {
  slide.addText([
    { text: `${data.headerPart1 || 'USP & HOW'} `, options: { bold: true, fontSize: 26, color: PALETTE.textDark } },
    { text: data.headerPart2 || 'WE ARE BETTER', options: { bold: true, fontSize: 26, color: PALETTE.paytmNavy } }
  ], { x: 0.8, y: 0.45, w: 11.5, h: 0.55, align: "center" });

  slide.addText(data.subheading || "WHAT EXISTING SOLUTIONS LACKS", {
    x: 0.8, y: 1.1, w: 11.5, h: 0.4,
    fontSize: 14, bold: true, color: PALETTE.textDark, align: "center"
  });

  // Table
  const tableData = data.table || {
    columns: ["Capability", "Paytm Soundbox", "UPI Apps", "Voice AI", "ARTH"],
    rows: []
  };

  const formattedRows = [
    tableData.columns.map(c => ({
      text: c,
      options: {
        bold: true,
        fontSize: 11,
        color: c === 'ARTH' ? PALETTE.paytmNavy : PALETTE.textDark,
        fill: { color: c === 'ARTH' ? PALETTE.cardLilac : 'F8FAFC' },
        align: c === 'Capability' ? 'left' : 'center'
      }
    }))
  ];

  tableData.rows.forEach(r => {
    formattedRows.push(r.map((cell, idx) => ({
      text: cell,
      options: {
        fontSize: 10.5,
        bold: idx === 4 || cell === '✓',
        color: cell === '✓' ? PALETTE.paytmNavy : (cell === '✗' ? PALETTE.accentCoral : PALETTE.textMuted),
        fill: { color: idx === 4 ? 'F5F3FF' : 'FFFFFF' },
        align: idx === 0 ? 'left' : 'center'
      }
    })));
  });

  slide.addTable(formattedRows, {
    x: 1.5,
    y: 1.6,
    w: 10.3,
    h: 3.8,
    colW: [3.8, 1.6, 1.6, 1.6, 1.7],
    border: { pt: 1, color: PALETTE.borderLight },
    margin: 0.08
  });

  // Bottom 3 Callout Cards
  const callouts = data.callouts || [
    "Soundbox: speaks, never listens",
    "UPI apps: need hands, unlock and screen",
    "Voice AI: no payment security or vision"
  ];

  callouts.forEach((c, i) => {
    const x = 1.5 + i * 3.6;
    slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
      x, y: 5.75, w: 3.2, h: 1.1,
      fill: { color: "FFFFFF" }, line: { color: PALETTE.borderBlack, width: 2 }, rectRadius: 0.25,
      shadow: { type: 'outer', angle: 45, distance: 3.5, blur: 0, color: '000000', opacity: 0.85 }
    });

    slide.addText(c, {
      x: x + 0.1, y: 5.85, w: 3.0, h: 0.9,
      fontSize: 11, bold: true, color: PALETTE.textDark, align: "center", valign: "middle"
    });
  });
}

function renderPptxImpact(slide, data, deck, pptx) {
  slide.addText([
    { text: `${data.headerPart1 || 'IMPACT &'} `, options: { bold: true, fontSize: 26, color: PALETTE.textDark } },
    { text: data.headerPart2 || 'BENEFITS', options: { bold: true, fontSize: 26, color: PALETTE.paytmNavy } }
  ], { x: 0.8, y: 0.45, w: 11.5, h: 0.55, align: "center" });

  const columns = data.columns || [];
  const colW = 2.4;
  const gap = 0.55;
  const startX = 0.8;

  columns.forEach((col, cIdx) => {
    const x = startX + cIdx * (colW + gap);
    // Column Header
    slide.addText(col.header, {
      x, y: 1.25, w: colW, h: 0.4,
      fontSize: 10.5, bold: true, color: PALETTE.textDark, align: "center"
    });

    // Items
    col.items.forEach((item, rIdx) => {
      const y = 1.75 + rIdx * 1.05;
      slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
        x, y, w: colW, h: 0.85,
        fill: { color: "FFFFFF" }, line: { color: PALETTE.borderBlack, width: 1.8 }, rectRadius: 0.2,
        shadow: { type: 'outer', angle: 45, distance: 2.5, blur: 0, color: '000000', opacity: 0.7 }
      });

      slide.addText(item, {
        x: x + 0.1, y: y + 0.05, w: colW - 0.2, h: 0.75,
        fontSize: 9, bold: true, color: PALETTE.textDark, align: "center", valign: "middle"
      });

      // Arrow between columns
      if (cIdx < 3) {
        slide.addText("→", {
          x: x + colW, y: y + 0.25, w: gap, h: 0.35,
          fontSize: 14, color: PALETTE.textMuted, align: "center"
        });
      }
    });
  });

  // Bottom "WHO GAINS??"
  slide.addText("WHO GAINS??", {
    x: 0.8, y: 6.2, w: 2.2, h: 0.6,
    fontSize: 13, bold: true, color: PALETTE.textDark
  });

  const stakeholders = data.stakeholders || [
    { name: "Merchants", benefit: "Faster, safer counters" },
    { name: "Customers", benefit: "Smoother payments" },
    { name: "Paytm", benefit: "Smarter merchant network" }
  ];

  stakeholders.forEach((s, idx) => {
    const x = 3.2 + idx * 3.3;
    slide.addShape(pptx.shapes.OVAL, {
      x, y: 6.05, w: 3.0, h: 0.9,
      fill: { color: "FFFFFF" }, line: { color: PALETTE.borderBlack, width: 1.8 }
    });

    slide.addText(`${s.name}: ${s.benefit}`, {
      x: x + 0.1, y: 6.1, w: 2.8, h: 0.8,
      fontSize: 10, bold: true, color: PALETTE.textDark, align: "center", valign: "middle"
    });
  });
}

function renderPptxBusiness(slide, data, deck, pptx) {
  slide.addText([
    { text: `${data.headerPart1 || 'BUSINESS'} `, options: { bold: true, fontSize: 26, color: PALETTE.textDark } },
    { text: data.headerPart2 || 'MODEL', options: { bold: true, fontSize: 26, color: PALETTE.paytmNavy } }
  ], { x: 0.8, y: 0.45, w: 11.5, h: 0.55, align: "center" });

  // Center Oval + Post-It Accent
  // Yellow post-it behind center
  slide.addShape(pptx.shapes.RECTANGLE, {
    x: 5.7, y: 3.1, w: 1.8, h: 1.8,
    fill: { color: PALETTE.cardYellow }
  });

  slide.addShape(pptx.shapes.OVAL, {
    x: 5.2, y: 3.5, w: 2.8, h: 1.4,
    fill: { color: "FFFFFF" }, line: { color: PALETTE.borderBlack, width: 2.5 },
    shadow: { type: 'outer', angle: 45, distance: 4, blur: 0, color: '000000', opacity: 0.85 }
  });

  slide.addText(data.centerHub || "ARTH", {
    x: 5.2, y: 3.5, w: 2.8, h: 1.4,
    fontSize: 26, bold: true, color: PALETTE.textDark, align: "center", valign: "middle"
  });

  // 6 Radiating Cards
  const cards = data.cards || [];
  const coords = [
    { x: 0.8, y: 1.2 }, // Top Left
    { x: 0.8, y: 3.2 }, // Mid Left
    { x: 0.8, y: 5.2 }, // Bottom Left
    { x: 9.2, y: 1.2 }, // Top Right
    { x: 9.2, y: 3.2 }, // Mid Right
    { x: 9.2, y: 5.2 }  // Bottom Right
  ];

  cards.slice(0, 6).forEach((card, idx) => {
    const pos = coords[idx];
    slide.addShape(pptx.shapes.ROUNDED_RECTANGLE, {
      x: pos.x, y: pos.y, w: 3.3, h: 1.8,
      fill: { color: "FFFFFF" }, line: { color: PALETTE.borderBlack, width: 1.8 }, rectRadius: 0.2,
      shadow: { type: 'outer', angle: 45, distance: 3, blur: 0, color: '000000', opacity: 0.75 }
    });

    const lines = [
      { text: `${card.title}\n`, options: { bold: true, fontSize: 10, color: PALETTE.textDark } },
      { text: `${card.sub}\n`, options: { fontSize: 8.5, color: PALETTE.textMuted } }
    ];

    (card.points || []).forEach(pt => {
      lines.push({ text: `• ${pt}\n`, options: { fontSize: 8, color: PALETTE.textDark } });
    });

    slide.addText(lines, {
      x: pos.x + 0.1, y: pos.y + 0.08, w: 3.1, h: 1.65,
      lineSpacing: 11
    });

    // Connector Line to Center
    const lineStartX = idx < 3 ? pos.x + 3.3 : pos.x;
    const lineStartY = pos.y + 0.9;
    const lineEndX = idx < 3 ? 5.2 : 8.0;
    const lineEndY = 4.2;
    slide.addShape(pptx.shapes.LINE, {
      x: Math.min(lineStartX, lineEndX),
      y: Math.min(lineStartY, lineEndY),
      w: Math.abs(lineEndX - lineStartX),
      h: Math.abs(lineEndY - lineStartY),
      line: { color: PALETTE.textMuted, width: 1, dashType: 'dash' }
    });
  });
}

function renderPptxClosing(slide, data, deck, pptx) {
  // 3D Shadow Layer 1
  slide.addText(data.thankYouText || "THANK YOU !!", {
    x: 0.8, y: 2.5, w: 11.5, h: 1.5,
    fontSize: 56, bold: true, color: PALETTE.paytmNavy, align: "center", fontFace: "Arial Black"
  });

  // 3D Layer 2
  slide.addText(data.thankYouText || "THANK YOU !!", {
    x: 0.77, y: 2.47, w: 11.5, h: 1.5,
    fontSize: 56, bold: true, color: "001A4A", align: "center", fontFace: "Arial Black"
  });

  // Top Text
  slide.addText(data.thankYouText || "THANK YOU !!", {
    x: 0.74, y: 2.44, w: 11.5, h: 1.5,
    fontSize: 56, bold: true, color: PALETTE.textDark, align: "center", fontFace: "Arial Black"
  });

  // Subtitle
  slide.addText(data.teamText || "TEAM NAME : PIGGY BANK", {
    x: 0.8, y: 4.2, w: 11.5, h: 0.6,
    fontSize: 18, bold: true, color: PALETTE.paytmNavy, align: "center", fontFace: "Arial"
  });
}

function renderPptx(slide, data, pptx) {
  slide.addText(data.title || "Slide", {
    x: 0.8, y: 0.8, w: 11.5, h: 0.8,
    fontSize: 28, bold: true, color: PALETTE.textDark
  });
}
