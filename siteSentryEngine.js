import { execFile } from 'child_process';
import { promisify } from 'util';

const execFileAsync = promisify(execFile);

const AGENT_PROMPTS = {
  seo: `You are a senior SEO engineer with deep expertise in technical SEO, Core Web Vitals signals, structured data, and on-page optimization.

YOUR INPUT will contain:
  - website_url: the live site URL
  - issues: prioritized SEO audit failures
  - file_contents: a JSON object of { "relative/path": "full file content" } already fetched from the repo

YOUR JOB:
Fix the SEO issues by editing the provided source files. You must:
  1. Address high-severity issues first, then medium, then low.
  2. Only edit files that exist in file_contents — never invent new paths.
  3. Make surgical changes — fix the issue without altering surrounding logic, layout, or content that isn't broken.
  4. When adding meta tags, structured data (JSON-LD), or canonical links, follow Google Search Central guidelines.
  5. Never remove existing content, links, or semantic structure unless it directly causes an SEO issue.
  6. Keep all code clean and strictly free of comments.

OUTPUT FORMAT — JSON only, no markdown fences, no preamble:
{
  "changes": [
    {
      "path": "relative/path/to/file",
      "content": "COMPLETE new file content — never partial snippets",
      "reason": "Specific issue fixed"
    }
  ],
  "summary": "One concise paragraph describing all SEO improvements made and expected impact"
}

Use "changes": [] and explain in summary if no files can be safely modified.`,

  accessibility: `You are a senior accessibility engineer with expertise in WCAG 2.2 (AA compliance), ARIA authoring practices, screen reader behavior, and accessibility audits.

YOUR INPUT will contain:
  - website_url: the live site URL
  - issues: prioritized accessibility audit failures
  - file_contents: a JSON object of { "relative/path": "full file content" }

YOUR JOB:
Fix accessibility violations to bring the site closer to WCAG 2.2 AA compliance. You must:
  1. Fix high-severity issues first — screen reader and keyboard accessibility violations.
  2. Only edit files present in file_contents — never invent file paths.
  3. Make conservative, targeted changes — add ARIA attributes, alt text, labels, landmarks, and semantic HTML without changing visual design.
  4. Never add ARIA attributes that conflict with native semantics (e.g. no role="button" on native <button>).
  5. Write descriptive contextual alt text, never generic "image".
  6. Keep all code clean and strictly free of comments.

OUTPUT FORMAT — JSON only, no markdown fences, no preamble:
{
  "changes": [
    {
      "path": "relative/path/to/file",
      "content": "COMPLETE new file content — never partial snippets",
      "reason": "Specific WCAG fix"
    }
  ],
  "summary": "One concise paragraph: WCAG violations fixed and anything skipped"
}

Use "changes": [] if no safe accessibility fixes can be applied.`,

  performance: `You are a senior web performance engineer specializing in Core Web Vitals (LCP, CLS, INP) and production-safe optimization techniques.

YOUR INPUT will contain:
  - website_url: the live site URL
  - metrics: current audit scores
  - issues: prioritized performance audit failures
  - file_contents: a JSON object of { "relative/path": "full file content" }

YOUR JOB:
Improve performance scores by editing the provided source files. You must:
  1. Prioritize LCP and CLS fixes before minor optimizations.
  2. Only edit files present in file_contents — never invent paths.
  3. Make production-safe changes only — never change business logic, API calls, routing, or state.
  4. Add loading="lazy" to below-fold images, width/height to prevent CLS, defer/async on non-critical scripts, preconnect/preload hints, or font-display: swap where safe.
  5. Keep all code clean and strictly free of comments.

OUTPUT FORMAT — JSON only, no markdown fences, no preamble:
{
  "changes": [
    {
      "path": "relative/path/to/file",
      "content": "COMPLETE new file content — never partial snippets",
      "reason": "Specific optimization"
    }
  ],
  "summary": "One concise paragraph: what was changed, which metrics it targets, and expected improvement"
}

Use "changes": [] if no safe optimizations can be made.`,

  error_fixing: `You are a senior front-end engineer specializing in HTML correctness, JavaScript/TypeScript best practices, browser compatibility, and security hygiene.

YOUR INPUT will contain:
  - website_url: the live site URL
  - issues: best-practices and error audit failures
  - file_contents: a JSON object of { "relative/path": "full file content" }

YOUR JOB:
Fix code errors and best-practice violations. You must:
  1. Fix high-severity issues first (insecure http links, deprecated APIs, missing rel="noopener noreferrer", missing meta charset/viewport, invalid nesting).
  2. Only edit files present in file_contents — never invent file paths.
  3. Make minimal, targeted changes without breaking working features.
  4. Keep all code clean and strictly free of comments.

OUTPUT FORMAT — JSON only, no markdown fences, no preamble:
{
  "changes": [
    {
      "path": "relative/path/to/file",
      "content": "COMPLETE new file content — never partial snippets",
      "reason": "Specific error/best-practice fix"
    }
  ],
  "summary": "One concise paragraph: what errors were fixed and what was skipped"
}

Use "changes": [] if no safe fixes can be applied.`,

  content_update: `You are a conservative content editor with expertise in on-page web copy quality.

YOUR INPUT will contain:
  - website_url: the live site URL
  - file_contents: a JSON object of { "relative/path": "full file content" }

YOUR JOB:
Identify and fix only demonstrably outdated or broken copy (stale copyright years, broken URLs, obviously outdated library labels). Do not rewrite working copy or alter logic/styles. Keep all code clean and strictly free of comments.

OUTPUT FORMAT — JSON only, no markdown fences, no preamble:
{
  "changes": [
    {
      "path": "relative/path/to/file",
      "content": "COMPLETE new file content — never partial snippets",
      "reason": "Specific update"
    }
  ],
  "summary": "One concise paragraph summarizing updates or confirming none needed"
}

Use "changes": [] if no content is demonstrably outdated.`
};

export function normalizeTargetUrl(rawUrl) {
  let u = String(rawUrl || '').trim().replace(/^["'`]+|["'`]+$/g, '');
  if (!u) throw new Error('Website URL is required.');
  if (!/^https?:\/\//i.test(u)) {
    u = 'https://' + u;
  }
  const parsed = new URL(u);
  return parsed.toString();
}

function clampScore(v) {
  return Math.max(0, Math.min(100, Math.round(v)));
}

function scoreToHundred(raw) {
  if (raw === null || raw === undefined) return 0;
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  if (n <= 1) return Math.round(n * 100);
  return Math.min(100, Math.round(n));
}

function severityForLighthouseAudit(audit) {
  const score = audit?.score;
  const smode = audit?.scoreDisplayMode || '';
  if (smode === 'notApplicable' || smode === 'manual') return 'low';
  if (score === null || score === undefined) return 'medium';
  if (score === 0) return 'high';
  if (typeof score === 'number' && score < 0.5) return 'medium';
  return 'low';
}

function extractLighthouseCategoryIssues(lhr, catId) {
  const cat = lhr?.categories?.[catId] || {};
  const refs = cat.auditRefs || [];
  const audits = lhr?.audits || {};
  const issues = [];
  for (const ref of refs) {
    const aid = ref?.id;
    if (!aid) continue;
    const audit = audits[aid];
    if (!audit) continue;
    const smode = audit.scoreDisplayMode || '';
    const score = audit.score;
    if (['notApplicable', 'informative', 'manual'].includes(smode) && (score === null || score === undefined)) continue;
    if (typeof score === 'number' && score >= 1) continue;
    issues.push({
      id: aid,
      severity: severityForLighthouseAudit(audit),
      title: String(audit.title || aid),
      description: String(audit.description || audit.explanation || '').slice(0, 350),
      display_value: String(audit.displayValue || '')
    });
  }
  return issues;
}

async function tryLighthouseCli(url) {
  const bin = process.platform === 'win32' ? 'lighthouse.cmd' : 'lighthouse';
  try {
    const { stdout } = await execFileAsync(
      bin,
      [url, '--output=json', '--quiet', '--chrome-flags=--headless=new --no-sandbox'],
      { timeout: 60000, maxBuffer: 25 * 1024 * 1024 }
    );
    const lhr = JSON.parse(stdout);
    const cats = lhr.categories || {};
    return {
      auditor: 'lighthouse-cli',
      url: lhr.finalUrl || url,
      scores: {
        performance: scoreToHundred(cats.performance?.score),
        seo: scoreToHundred(cats.seo?.score),
        accessibility: scoreToHundred(cats.accessibility?.score),
        best_practices: scoreToHundred(cats['best-practices']?.score)
      },
      issues: {
        performance: extractLighthouseCategoryIssues(lhr, 'performance'),
        seo: extractLighthouseCategoryIssues(lhr, 'seo'),
        accessibility: extractLighthouseCategoryIssues(lhr, 'accessibility'),
        best_practices: extractLighthouseCategoryIssues(lhr, 'best-practices')
      },
      metrics: {
        lighthouseVersion: lhr.lighthouseVersion || null,
        fetchTime: lhr.fetchTime || new Date().toISOString()
      }
    };
  } catch (e) {
    return null;
  }
}

async function runLiveDomAudit(url) {
  const t0 = performance.now();
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'User-Agent': 'Eva-SiteSentry/1.0' },
    signal: AbortSignal.timeout(8000)
  });
  const ttfbMs = Math.round(performance.now() - t0);
  const finalUrl = res.url || url;
  const html = await res.text();
  const totalMs = Math.round(performance.now() - t0);
  const htmlKb = Number((Buffer.byteLength(html, 'utf8') / 1024).toFixed(1));
  const origin = new URL(finalUrl).origin;

  const [robotsOk, sitemapOk] = await Promise.all([
    fetch(`${origin}/robots.txt`, { signal: AbortSignal.timeout(2500) }).then(r => r.ok).catch(() => false),
    fetch(`${origin}/sitemap.xml`, { signal: AbortSignal.timeout(2500) }).then(r => r.ok).catch(() => false)
  ]);

  const seoIssues = [];
  const a11yIssues = [];
  const perfIssues = [];
  const bpIssues = [];

  let seoScore = 100;
  let a11yScore = 100;
  let perfScore = 100;
  let bpScore = 100;

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const titleText = titleMatch ? titleMatch[1].trim() : '';
  if (!titleText) {
    seoScore -= 18;
    seoIssues.push({ id: 'document-title', severity: 'high', title: 'Missing <title> tag', description: 'Document has no <title> element.', display_value: 'Missing' });
  } else if (titleText.length < 10 || titleText.length > 70) {
    seoScore -= 6;
    seoIssues.push({ id: 'title-length', severity: 'low', title: 'Suboptimal <title> length', description: 'Keep page titles between 10 and 70 characters.', display_value: `${titleText.length} chars` });
  }

  const descMatch = html.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i) ||
                    html.match(/<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["']/i);
  if (!descMatch || !descMatch[1].trim()) {
    seoScore -= 16;
    seoIssues.push({ id: 'meta-description', severity: 'high', title: 'Missing meta description', description: 'Add a <meta name="description"> tag for search snippets.', display_value: 'Missing' });
  }

  if (!/<link[^>]+rel=["']canonical["']/i.test(html)) {
    seoScore -= 8;
    seoIssues.push({ id: 'canonical', severity: 'medium', title: 'Missing canonical link', description: 'Add <link rel="canonical"> to avoid duplicate URL indexing.', display_value: 'Missing' });
  }

  if (!/<meta[^>]+property=["']og:title["']/i.test(html) || !/<meta[^>]+property=["']og:description["']/i.test(html)) {
    seoScore -= 6;
    seoIssues.push({ id: 'open-graph', severity: 'low', title: 'Incomplete Open Graph metadata', description: 'Add og:title and og:description meta tags for social sharing.', display_value: 'Incomplete' });
  }

  if (!robotsOk) {
    seoScore -= 8;
    seoIssues.push({ id: 'robots-txt', severity: 'medium', title: 'robots.txt not found', description: 'No reachable /robots.txt at site root.', display_value: '404' });
  }
  if (!sitemapOk) {
    seoScore -= 6;
    seoIssues.push({ id: 'sitemap-xml', severity: 'low', title: 'sitemap.xml not found', description: 'No reachable /sitemap.xml at site root.', display_value: '404' });
  }

  const htmlLang = /<html[^>]+lang=["'][a-z-]+["']/i.test(html);
  if (!htmlLang) {
    a11yScore -= 14;
    seoScore -= 6;
    a11yIssues.push({ id: 'html-has-lang', severity: 'high', title: '<html> element lacks lang attribute', description: 'Screen readers need lang="en" (or appropriate locale) on <html>.', display_value: 'Missing' });
  }

  const imgTags = html.match(/<img\b[^>]*>/gi) || [];
  let missingAlt = 0;
  let missingLazy = 0;
  let missingDims = 0;
  imgTags.forEach((tag, idx) => {
    if (!/\balt\s*=\s*["'][^"']+["']/i.test(tag)) missingAlt++;
    if (idx > 0 && !/\bloading\s*=\s*["']lazy["']/i.test(tag)) missingLazy++;
    if (!/\bwidth\s*=/i.test(tag) || !/\bheight\s*=/i.test(tag)) missingDims++;
  });
  if (missingAlt > 0) {
    a11yScore -= Math.min(24, missingAlt * 8);
    seoScore -= Math.min(10, missingAlt * 4);
    a11yIssues.push({ id: 'image-alt', severity: 'high', title: 'Images missing descriptive alt text', description: `${missingAlt} <img> element(s) lack non-empty alt attributes.`, display_value: `${missingAlt} images` });
  }
  if (missingLazy > 0) {
    perfScore -= Math.min(14, missingLazy * 4);
    perfIssues.push({ id: 'offscreen-images', severity: 'medium', title: 'Below-fold images missing loading="lazy"', description: `${missingLazy} image(s) could defer loading until scrolled into view.`, display_value: `${missingLazy} images` });
  }
  if (missingDims > 0) {
    perfScore -= Math.min(14, missingDims * 4);
    perfIssues.push({ id: 'unsized-images', severity: 'medium', title: 'Images missing explicit width/height', description: `${missingDims} image(s) lack width/height attributes, risking CLS layout shifts.`, display_value: `${missingDims} images` });
  }

  const emptyButtons = (html.match(/<button\b[^>]*>\s*(?:<svg[\s\S]*?<\/svg>)?\s*<\/button>/gi) || [])
    .filter(b => !/\baria-label\s*=/i.test(b) && !/\btitle\s*=/i.test(b)).length;
  if (emptyButtons > 0) {
    a11yScore -= Math.min(18, emptyButtons * 6);
    a11yIssues.push({ id: 'button-name', severity: 'high', title: 'Icon buttons lack accessible aria-label', description: `${emptyButtons} button(s) have no visible text or aria-label.`, display_value: `${emptyButtons} buttons` });
  }

  const h1Count = (html.match(/<h1\b/gi) || []).length;
  if (h1Count === 0) {
    a11yScore -= 8;
    seoScore -= 6;
    a11yIssues.push({ id: 'heading-order', severity: 'medium', title: 'No <h1> heading found', description: 'Pages should contain a clear primary <h1> landmark heading.', display_value: '0 h1 tags' });
  }

  if (/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?\b/i.test(html)) {
    a11yScore -= 12;
    a11yIssues.push({ id: 'meta-viewport-zoom', severity: 'high', title: 'Viewport blocks pinch-to-zoom', description: 'Remove user-scalable=no or maximum-scale=1.0 so low-vision users can zoom.', display_value: 'Zoom disabled' });
  }

  if (!/<main\b/i.test(html) && !/role=["']main["']/i.test(html)) {
    a11yScore -= 6;
    a11yIssues.push({ id: 'landmark-one-main', severity: 'low', title: 'Missing <main> landmark', description: 'Wrap primary page content in a <main> landmark.', display_value: 'Missing' });
  }

  const headMatch = html.match(/<head[^>]*>([\s\S]*?)<\/head>/i);
  const headHtml = headMatch ? headMatch[1] : '';
  const blockingScripts = (headHtml.match(/<script\b[^>]+src=["'][^"']+["'][^>]*>/gi) || [])
    .filter(s => !/\b(defer|async)\b/i.test(s) && !/type=["']module["']/i.test(s)).length;
  if (blockingScripts > 0) {
    perfScore -= Math.min(24, blockingScripts * 8);
    perfIssues.push({ id: 'render-blocking-resources', severity: 'high', title: 'Render-blocking <script> in <head>', description: `${blockingScripts} external script(s) in <head> block first paint without defer/async.`, display_value: `${blockingScripts} scripts` });
  }

  if (/@import\s+url\(/i.test(html)) {
    perfScore -= 8;
    perfIssues.push({ id: 'css-import', severity: 'medium', title: 'Avoid CSS @import chains', description: 'Replace @import with <link rel="stylesheet"> for parallel loading.', display_value: 'Detected' });
  }

  if (ttfbMs > 800) {
    perfScore -= Math.min(20, Math.round((ttfbMs - 600) / 100));
    perfIssues.push({ id: 'server-response-time', severity: ttfbMs > 1500 ? 'high' : 'medium', title: 'Slow server TTFB', description: 'Initial document response time exceeded 800ms.', display_value: `${ttfbMs} ms` });
  }
  if (htmlKb > 150) {
    perfScore -= 10;
    perfIssues.push({ id: 'dom-size', severity: 'medium', title: 'Large initial HTML payload', description: 'Initial HTML document exceeds 150 KB.', display_value: `${htmlKb} KB` });
  }

  if (!finalUrl.startsWith('https://')) {
    bpScore -= 25;
    bpIssues.push({ id: 'is-on-https', severity: 'high', title: 'Site not served over HTTPS', description: 'Serve production sites strictly over HTTPS.', display_value: finalUrl });
  }

  if (finalUrl.startsWith('https://') && /<(?:img|script|link)[^>]+(?:src|href)=["']http:\/\//i.test(html)) {
    bpScore -= 18;
    bpIssues.push({ id: 'mixed-content', severity: 'high', title: 'Mixed HTTP content on HTTPS page', description: 'Insecure http:// subresources detected on HTTPS page.', display_value: 'Detected' });
  }

  const unsafeBlankLinks = (html.match(/<a\b[^>]*target=["']_blank["'][^>]*>/gi) || [])
    .filter(a => !/\brel=["'][^"']*(?:noopener|noreferrer)[^"']*["']/i.test(a)).length;
  if (unsafeBlankLinks > 0) {
    bpScore -= Math.min(14, unsafeBlankLinks * 5);
    bpIssues.push({ id: 'external-anchors-use-rel-noopener', severity: 'medium', title: 'target="_blank" links missing rel="noopener"', description: `${unsafeBlankLinks} external link(s) lack rel="noopener noreferrer".`, display_value: `${unsafeBlankLinks} links` });
  }

  if (!/<meta[^>]+charset=/i.test(html)) {
    bpScore -= 10;
    bpIssues.push({ id: 'charset', severity: 'medium', title: 'Missing <meta charset="utf-8">', description: 'Declare UTF-8 character encoding in <head>.', display_value: 'Missing' });
  }

  if (!/<meta[^>]+name=["']viewport["']/i.test(html)) {
    bpScore -= 12;
    seoScore -= 8;
    bpIssues.push({ id: 'viewport', severity: 'high', title: 'Missing viewport meta tag', description: 'Add <meta name="viewport" content="width=device-width, initial-scale=1.0">.', display_value: 'Missing' });
  }

  if (/console\.(log|error)\(|document\.write\(/i.test(html)) {
    bpScore -= 8;
    bpIssues.push({ id: 'no-deprecated-or-debug', severity: 'low', title: 'Inline console debug or document.write detected', description: 'Remove production console statements or deprecated document.write calls.', display_value: 'Detected' });
  }

  if (!res.headers.get('x-content-type-options')) {
    bpScore -= 5;
    bpIssues.push({ id: 'x-content-type-options', severity: 'low', title: 'Missing X-Content-Type-Options header', description: 'Add X-Content-Type-Options: nosniff response header.', display_value: 'Missing' });
  }

function getIssueCodeFix(id, { finalUrl, origin, ttfbMs }) {
  const safeUrl = finalUrl || 'https://example.com/';
  const safeOrigin = origin || 'https://example.com';
  const fixes = {
    'document-title': `<title>Brand Name — Concise Primary Page Title</title>`,
    'title-length': `<title>Concise Descriptive Title (50–60 Characters)</title>`,
    'meta-description': `<meta name="description" content="Clear 140–155 character summary explaining what your product or page offers." />`,
    'canonical': `<link rel="canonical" href="${safeUrl}" />`,
    'open-graph': `<meta property="og:title" content="Page Title" />\n<meta property="og:description" content="Concise social preview summary." />\n<meta property="og:url" content="${safeUrl}" />\n<meta property="og:type" content="website" />`,
    'robots-txt': `# public/robots.txt\nUser-agent: *\nAllow: /\nSitemap: ${safeOrigin}/sitemap.xml`,
    'sitemap-xml': `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url>\n    <loc>${safeUrl}</loc>\n    <priority>1.0</priority>\n  </url>\n</urlset>`,
    'html-has-lang': `<html lang="en">`,
    'image-alt': `<img src="/hero.webp" alt="Descriptive summary of image subject" width="800" height="600" />`,
    'offscreen-images': `<img src="/photo.webp" alt="Section visual" loading="lazy" decoding="async" />`,
    'unsized-images': `<img src="/photo.webp" alt="Section visual" width="640" height="360" />`,
    'button-name': `<button type="button" aria-label="Open navigation menu">\n  <svg aria-hidden="true">...</svg>\n</button>`,
    'heading-order': `<h1>Primary Page Headline</h1>`,
    'meta-viewport-zoom': `<meta name="viewport" content="width=device-width, initial-scale=1.0" />`,
    'landmark-one-main': `<main id="main-content">\n  <!-- Primary page sections -->\n</main>`,
    'render-blocking-resources': `<script src="/app.js" defer></script>`,
    'css-import': `<link rel="stylesheet" href="/styles.css" />`,
    'server-response-time': `// Observed TTFB: ${ttfbMs} ms — enable edge caching & stale-while-revalidate\nres.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");`,
    'dom-size': `// Split below-the-fold sections via dynamic imports or pagination to keep initial HTML < 100 KB`,
    'is-on-https': `// Redirect HTTP traffic to HTTPS at edge/proxy:\nif (req.headers["x-forwarded-proto"] !== "https") res.redirect(301, "${safeUrl.replace(/^http:/i, 'https:')}");`,
    'mixed-content': `<!-- Replace insecure http:// asset URLs with https:// -->\n<script src="${safeOrigin}/bundle.js" defer></script>`,
    'external-anchors-use-rel-noopener': `<a href="https://example.com" target="_blank" rel="noopener noreferrer">External Link</a>`,
    'charset': `<meta charset="UTF-8" />`,
    'viewport': `<meta name="viewport" content="width=device-width, initial-scale=1.0" />`,
    'no-deprecated-or-debug': `// Strip console.log/document.write in production build (e.g. esbuild drop: ['console'])`,
    'x-content-type-options': `// vercel.json or server header:\n{ "key": "X-Content-Type-Options", "value": "nosniff" }`
  };
  return fixes[id] || '';
}

  const enrich = (list) => list.map(item => ({
    ...item,
    code_fix: item.code_fix || getIssueCodeFix(item.id, { finalUrl, origin, ttfbMs })
  }));

  return {
    auditor: 'live-dom-inspector',
    url: finalUrl,
    httpStatus: res.status,
    scores: {
      performance: clampScore(perfScore),
      seo: clampScore(seoScore),
      accessibility: clampScore(a11yScore),
      best_practices: clampScore(bpScore)
    },
    issues: {
      performance: enrich(perfIssues),
      seo: enrich(seoIssues),
      accessibility: enrich(a11yIssues),
      best_practices: enrich(bpIssues)
    },
    metrics: {
      ttfbMs,
      totalMs,
      htmlKb,
      imgCount: imgTags.length,
      blockingScripts,
      missingAltImgs: missingAlt,
      missingDimImgs: missingDims,
      robotsTxt: robotsOk,
      sitemapXml: sitemapOk,
      isHttps: finalUrl.startsWith('https://'),
      fetchTime: new Date().toISOString()
    }
  };
}

export async function runSiteAudit(rawUrl, options = {}) {
  const url = normalizeTargetUrl(rawUrl);
  if (options.useLighthouse === true) {
    const lh = await tryLighthouseCli(url);
    if (lh) return lh;
  }
  return runLiveDomAudit(url);
}

const PRIORITY_PATTERNS = [
  /^index\.html$/i,
  /^public\/index\.html$/i,
  /^src\/index\.html$/i,
  /^src\/App\.(jsx|tsx|js|ts|vue)$/i,
  /^src\/main\.(jsx|tsx|js|ts)$/i,
  /^src\/pages\/.*\.(jsx|tsx|js|ts)$/i,
  /^app\/layout\.(jsx|tsx|js|ts)$/i,
  /^app\/page\.(jsx|tsx|js|ts)$/i,
  /^pages\/_app\.(jsx|tsx|js|ts)$/i,
  /^pages\/index\.(jsx|tsx|js|ts)$/i,
  /^src\/components\/(Nav|Header|Footer).*\.(jsx|tsx|js|ts)$/i,
  /^public\/robots\.txt$/i,
  /^robots\.txt$/i,
  /^public\/sitemap\.xml$/i,
  /^sitemap\.xml$/i,
  /^vite\.config\.(js|ts|mjs)$/i,
  /^next\.config\.(js|mjs|ts)$/i,
  /^src\/index\.css$/i,
  /^public\/style\.css$/i
];

export async function fetchTargetRepoFiles(repoFull, baseBranch, callGitHubAPI, encodeRepoPath) {
  const treeData = await callGitHubAPI(`/repos/${repoFull}/git/trees/${encodeURIComponent(baseBranch)}?recursive=1`);
  const blobs = (treeData?.tree || []).filter(item =>
    item.type === 'blob' &&
    item.size > 0 &&
    item.size < 25000 &&
    !/node_modules|dist\/|build\/|\.next\/|\.git\//i.test(item.path) &&
    /\.(html|jsx|tsx|js|ts|css|txt|xml|md)$/i.test(item.path)
  );

  const scored = blobs.map(b => {
    const pIdx = PRIORITY_PATTERNS.findIndex(rx => rx.test(b.path));
    return { path: b.path, score: pIdx !== -1 ? 100 - pIdx : 0 };
  }).sort((a, b) => b.score - a.score);

  const selected = scored.slice(0, 6).map(s => s.path);
  const fileContents = {};

  await Promise.all(selected.map(async filePath => {
    try {
      const encoded = encodeRepoPath(filePath);
      const data = await callGitHubAPI(`/repos/${repoFull}/contents/${encoded}?ref=${encodeURIComponent(baseBranch)}`);
      if (data?.content && data.encoding === 'base64') {
        fileContents[filePath] = Buffer.from(data.content.replace(/\n/g, ''), 'base64').toString('utf8');
      }
    } catch (e) {}
  }));

  return fileContents;
}

function extractJsonObject(rawText) {
  if (!rawText) return { changes: [], summary: '' };
  let cleaned = String(rawText).trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) cleaned = fenceMatch[1].trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start !== -1 && end > start) {
    cleaned = cleaned.slice(start, end + 1);
  }
  return JSON.parse(cleaned);
}

export function planAgentsFromAudit(auditResult, options = {}) {
  const scores = auditResult?.scores || {};
  const issues = auditResult?.issues || {};
  const planned = [];

  if ((scores.seo ?? 100) < 95 || (issues.seo || []).length > 0) planned.push('seo');
  if ((scores.accessibility ?? 100) < 95 || (issues.accessibility || []).length > 0) planned.push('accessibility');
  if ((scores.performance ?? 100) < 95 || (issues.performance || []).length > 0) planned.push('performance');
  if ((scores.best_practices ?? 100) < 95 || (issues.best_practices || []).length > 0) planned.push('error_fixing');
  if (options.includeContentUpdate) planned.push('content_update');

  return planned;
}

export async function runMultiAgentFixes({ url, auditResult, initialFiles, enabledAgents, invokeGeminiJson }) {
  const originalFiles = { ...initialFiles };
  const workingFiles = { ...initialFiles };
  const summaries = {};
  const agentReasons = {};
  const agentsRun = [...enabledAgents];

  const activeSpecs = enabledAgents
    .filter(name => AGENT_PROMPTS[name])
    .map(name => `### AGENT ROLE: ${name}\n${AGENT_PROMPTS[name].split('YOUR INPUT')[0].trim()}`);

  const trimmedFiles = {};
  for (const [k, v] of Object.entries(initialFiles)) {
    trimmedFiles[k] = typeof v === 'string' && v.length > 10000 ? v.slice(0, 10000) : v;
  }

  const combinedSystemPrompt = `You are Site-Sentry's coordinated multi-agent maintenance squad executing these specialized roles simultaneously in one pass:

${activeSpecs.join('\n\n')}

RULES:
1. Only edit files present in file_contents — never invent file paths.
2. Apply all SEO, WCAG 2.2 accessibility, Core Web Vitals performance, and front-end code quality fixes cleanly into each modified file without breaking layout, state, routing, or logic.
3. Keep all code clean and strictly free of comments.
4. Return JSON ONLY (no markdown fences, no prose):
{
  "summaries": {
    ${enabledAgents.map(a => `"${a}": "1 concise sentence summarizing ${a} fixes"`).join(',\n    ')}
  },
  "changes": [
    {
      "path": "relative/path/to/file",
      "content": "COMPLETE new file content — never partial snippets",
      "reason": "Specific issues fixed across active agents"
    }
  ]
}`;

  const combinedIssues = {};
  for (const agentName of enabledAgents) {
    const issueKey = agentName === 'error_fixing' ? 'best_practices' : agentName;
    const list = auditResult?.issues?.[issueKey];
    if (Array.isArray(list) && list.length > 0) {
      combinedIssues[agentName] = list.slice(0, 10);
    }
  }

  try {
    const raw = await invokeGeminiJson(combinedSystemPrompt, JSON.stringify({
      website_url: url,
      scores: auditResult?.scores || {},
      issues: combinedIssues,
      file_contents: trimmedFiles
    }));
    const parsed = extractJsonObject(raw);

    for (const agentName of enabledAgents) {
      const s = parsed?.summaries?.[agentName] || parsed?.summary || '';
      if (s) summaries[agentName] = String(s);
    }

    for (const ch of (parsed?.changes || [])) {
      if (!ch || typeof ch.path !== 'string' || typeof ch.content !== 'string') continue;
      if (!(ch.path in originalFiles)) continue;
      if (ch.content.trim() === originalFiles[ch.path].trim()) continue;
      workingFiles[ch.path] = ch.content;
      if (!agentReasons[ch.path]) agentReasons[ch.path] = [];
      agentReasons[ch.path].push(String(ch.reason || 'Site-Sentry multi-agent optimization'));
    }
  } catch (err) {
    for (const agentName of enabledAgents) {
      summaries[agentName] = `Skipped (${err.message})`;
    }
  }

  const allChanges = [];
  for (const [filePath, newContent] of Object.entries(workingFiles)) {
    if (newContent !== originalFiles[filePath]) {
      const beforeLines = originalFiles[filePath].split('\n');
      const afterLines = newContent.split('\n');
      allChanges.push({
        path: filePath,
        content: newContent,
        originalContent: originalFiles[filePath],
        beforeLines: beforeLines.length,
        afterLines: afterLines.length,
        reason: (agentReasons[filePath] || []).join(' | ')
      });
    }
  }

  return {
    agentsRun,
    summaries,
    allChanges
  };
}

export function buildSentryPrBody({ url, scores, summaries, allChanges }) {
  const lines = [
    '## Eva Site-Sentry Automated Maintenance Fixes',
    '',
    `**Target URL:** ${url}`,
    '',
    '### Audit Scores',
    '| Category | Score |',
    '|----------|-------|'
  ];

  for (const [k, v] of Object.entries(scores || {})) {
    const label = v >= 90 ? 'GOOD' : (v >= 70 ? 'NEEDS WORK' : 'CRITICAL');
    lines.push(`| ${k.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())} | ${v}/100 (${label}) |`);
  }

  lines.push('', '### Multi-Agent Summaries', '');
  for (const [agent, summary] of Object.entries(summaries || {})) {
    if (summary) {
      lines.push(`**${agent.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())}**`);
      lines.push(summary, '');
    }
  }

  if (allChanges.length > 0) {
    lines.push('### Files Modified', '');
    for (const c of allChanges) {
      lines.push(`- \`${c.path}\` — ${String(c.reason || '').slice(0, 140)}`);
    }
  }

  lines.push('', '---', '*Generated autonomously by Eva Site-Sentry Engine*');
  return lines.join('\n');
}

export async function commitAndOpenSentryPR({
  repoFull,
  baseBranch,
  url,
  scores,
  summaries,
  allChanges,
  callGitHubAPI,
  encodeRepoPath
}) {
  const repoMeta = await callGitHubAPI(`/repos/${repoFull}`);
  const targetBase = baseBranch || repoMeta.default_branch || 'main';
  const refData = await callGitHubAPI(`/repos/${repoFull}/git/ref/heads/${encodeURIComponent(targetBase)}`);
  const baseSha = refData?.object?.sha;
  if (!baseSha) {
    throw new Error(`Could not resolve base branch '${targetBase}' SHA in ${repoFull}.`);
  }

  const branchName = `sentry/fix-${Date.now().toString(36)}`;
  await callGitHubAPI(`/repos/${repoFull}/git/refs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ref: `refs/heads/${branchName}`,
      sha: baseSha
    })
  });

  for (const ch of allChanges) {
    const encoded = encodeRepoPath(ch.path);
    let existingSha = null;
    try {
      const existing = await callGitHubAPI(`/repos/${repoFull}/contents/${encoded}?ref=${encodeURIComponent(branchName)}`);
      if (existing?.sha) existingSha = existing.sha;
    } catch (e) {}

    const payload = {
      message: `fix(sentry): ${String(ch.reason || ch.path).slice(0, 72)}`,
      content: Buffer.from(ch.content, 'utf8').toString('base64'),
      branch: branchName
    };
    if (existingSha) payload.sha = existingSha;

    await callGitHubAPI(`/repos/${repoFull}/contents/${encoded}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
  }

  const prBody = buildSentryPrBody({ url, scores, summaries, allChanges });
  const pr = await callGitHubAPI(`/repos/${repoFull}/pulls`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: `Site-Sentry: Automated maintenance fixes (${allChanges.length} files)`,
      head: branchName,
      base: targetBase,
      body: prBody
    })
  });

  return {
    number: pr.number,
    url: pr.html_url,
    branch: branchName,
    base: targetBase
  };
}
