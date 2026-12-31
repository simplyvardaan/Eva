import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { buildPresentationDeck, createPptxFile } from './presentationEngine.js';
import {
  generateCadArtifacts,
  resolveBuiltInCadPreset,
  parseUploadedCadBuffer,
  buildUploadedCadPayload,
  pickAutoCfdPlane,
  downsampleMeshVerts
} from './cadEngine.js';
import {
  runSiteAudit,
  fetchTargetRepoFiles,
  planAgentsFromAudit,
  runMultiAgentFixes,
  commitAndOpenSentryPR
} from './siteSentryEngine.js';
import {
  getMailConfig,
  listEmails,
  searchEmails,
  readEmail,
  sendEmail,
  replyEmail
} from './mailEngine.js';

// Load environment variables strictly from .env
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const IS_VERCEL = Boolean(process.env.VERCEL);
const UPLOAD_DIR = IS_VERCEL ? '/tmp/eva-uploads' : path.join(__dirname, 'public', 'uploads');
const PRESENTATIONS_TMP_DIR = IS_VERCEL ? '/tmp/eva-presentations' : path.join(__dirname, 'public', 'presentations');

function ensureDirSafe(dirPath) {
  try {
    if (!fs.existsSync(dirPath)) fs.mkdirSync(dirPath, { recursive: true });
    return true;
  } catch (e) {
    return false;
  }
}

const app = express();
const PORT = process.env.PORT || 3000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const DEFAULT_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const GITHUB_USERNAME = (process.env.GITHUB_USERNAME || '').trim();
const OWNER_NAME = (process.env.OWNER_NAME || 'User').trim();
const NOTEBOOK_HEADER_LINE1 = (process.env.NOTEBOOK_HEADER_LINE1 || OWNER_NAME).trim();
const NOTEBOOK_HEADER_LINE2 = (process.env.NOTEBOOK_HEADER_LINE2 || '').trim();

if (!GEMINI_API_KEY) {
  console.error('\x1b[31m[ERROR] GEMINI_API_KEY is not defined in .env file!\x1b[0m');
  console.error('Please create a .env file and set GEMINI_API_KEY=your_key_here');
}

if (GITHUB_TOKEN) {
  console.log(`\x1b[32m[GITHUB] Connected to GitHub account: ${GITHUB_USERNAME}\x1b[0m`);
}

let globalLatestImageBuffer = null;
let globalLatestImageMime = null;

function withFastThinking(payload, modelName = '') {
  const lower = String(modelName || '').toLowerCase();
  if (!lower.includes('2.5') || lower.includes('lite')) {
    return payload;
  }
  return {
    ...payload,
    generationConfig: {
      ...(payload.generationConfig || {}),
      thinkingConfig: { thinkingBudget: 0 }
    }
  };
}

function withoutThinkingConfig(payload) {
  if (!payload?.generationConfig?.thinkingConfig) return payload;
  const { thinkingConfig: _omit, ...restGen } = payload.generationConfig;
  return { ...payload, generationConfig: restGen };
}

// Middleware
app.use(cors());
app.use(express.json({ limit: '30mb' }));
app.use(express.urlencoded({ extended: true, limit: '30mb' }));
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.webmanifest')) {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    } else if (filePath.endsWith(`${path.sep}sw.js`) || filePath.endsWith('/sw.js')) {
      res.setHeader('Service-Worker-Allowed', '/');
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }
}));

// Configure Multer for in-memory file handling (for multimodal attachments)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 } // 50 MB max
});

// System prompt defining Eva's persona and guidelines
const CORE_SYSTEM_INSTRUCTION = `You are Eva, an intelligent, charming, and helpful AI workspace companion for ${OWNER_NAME}.
Strict Rules:
1. Creator Credit: Treat ${OWNER_NAME} as the owner and creator of this Eva instance whenever asked.
2. NO EMOJIS: NEVER use emojis anywhere in any response.
3. NO CODE COMMENTS (MANDATORY): Whenever writing code in any language, output 100% pure, comment-free code (strictly no //, #, --, /* */, <!-- -->, or docstrings).
4. Tone & Formatting: Friendly, crisp, clear markdown. Whenever presenting structured or multi-item data (repositories, pull requests, issues, commits, branches, comparisons, specs, metrics, or when asked for tabular format), ALWAYS present it as a clean GitHub-Flavored Markdown table (preceded by a blank line before the \`| Header |\` row) rather than bullet lists; otherwise use concise bullets and bold highlights. Keep any intro and follow-up text around tables, code blocks, or cards short and conversational (1-2 brief sentences) for clean voice playback.`;

const GITHUB_SYSTEM_ADDON = `
GitHub Control${GITHUB_USERNAME ? ` (username: ${GITHUB_USERNAME})` : ''}:
- Always use GitHub tools for repository/commit/branch/PR/issue actions.
- NEVER claim an action succeeded unless the tool returned success. Format every PR, Issue, Branch, or Repo URL as a clickable Markdown link, e.g. [Pull Request #3](url).
- Tabular Output (DEFAULT for lists): Whenever listing multiple repositories, overview items, pull requests, issues, commits, or branches, ALWAYS display them in a clean Markdown table (with a blank line before the table header) instead of bullet lists — e.g. \`| Repository | Language | Visibility | Stars | Description |\` where Repository is \`[name](url)\`. Keep any intro sentence to one brief line.
- Use delete_github_issue to delete an issue, update_github_issue/update_pull_request with state='closed' to close, delete_pull_request to close PR + delete branch (noting GitHub keeps PR numbers), and delete_github_repository to delete a repo.`;

const MEDIA_SYSTEM_ADDON = `
Media, Photo, Presentation & Notebook Tools:
- Creative Media: Use generate_image / generate_video when asked to create images, videos, or motion graphics.
- Presentation & PPT Generator: Before calling generate_presentation, check if Topic/Project Name, Team Name, Team Members, and Problem Statement are provided. If Team Name, Team Members, or Problem Statement are missing (unless told "use defaults"), ask cleanly in bullets for the missing fields instead of inventing teammates. Once provided (or on follow-up edits), call generate_presentation immediately. Never output raw HTML, <div>, or base64; summarize in 2-4 crisp bullets.
- Photo Vault: Use save_user_photo, get_user_photo, and edit_user_photo for saving, retrieving, or editing photos (hats, glasses, filters, styling).
- Handwritten Notebook & PDF: For questions asked to be solved in handwritten notebook / PDF format, ALWAYS call generate_handwritten_notebook immediately (Page 1 header defaults to "${NOTEBOOK_HEADER_LINE1}"${NOTEBOOK_HEADER_LINE2 ? ` / "${NOTEBOOK_HEADER_LINE2}"` : ''} unless overridden). Summarize concisely without repeating solved pages or outputting HTML.`;

const SITE_SENTRY_SYSTEM_ADDON = `
Site-Sentry Web Auditing:
- Call audit_website when given a website URL without an explicitly named GitHub repository (never guess a repo).
- Call run_site_sentry only when BOTH a URL and a target GitHub repo name are provided.
- Never output raw HTML, <div>, or base64 for Site-Sentry cards.`;

const MAIL_SYSTEM_ADDON = `
Gmail Control:
- Always call list_emails, search_emails, read_email, send_email, or reply_email for email tasks.
- The server attaches the interactive Gmail viewer automatically: do NOT repeat emails in a Markdown table, NEVER output UID numbers, NEVER reveal the Gmail address, and keep your intro to one single continuous sentence without mid-sentence line breaks.
- send_email / reply_email ONLY stage a confirmation draft ("Ready to send this email?"). NEVER claim an email was sent immediately; tell the user to click "Send email" below or "Cancel".`;

const ENGINEERING_SYSTEM_ADDON = `
CAD & 2D CFD Simulation Studio:
- Whenever the user asks for an AutoCAD drawing (.dxf), 3D CAD part (.stl), or ANY 3D CAD model/object (spur gear, flange, bracket, enclosure, heatsink, airfoil, headphones, car, drone, rocket, bottle, robot arm, RC plane/aircraft, etc.), call generate_cad_model immediately.
  - ONLY use preset='spur_gear'|'flange'|'l_bracket'|'enclosure'|'heatsink'|'airfoil' when the user specifically asked for that exact mechanical part. For ANY other object (headphones, car, drone, rocket, mug, phone, camera, etc.), set preset='custom'.
- Whenever the user asks for a CFD simulation, Navier-Stokes airflow/fluid simulation, wind tunnel, vortex street, airfoil lift/flow, Venturi nozzle, or pressure/velocity visualization — INCLUDING performing CFD on/related to any CAD object (e.g. RC plane, aircraft, rocket, car, drone, headphones, heatsink, turbine, spur gear, or the last CAD generated in chat) — call run_cfd_simulation immediately and pass cadPreset (if related to a CAD model) so the real 3D CAD silhouette enters the wind tunnel.
- The server attaches the interactive 3D/2D CAD viewer or live 2D CFD wind-tunnel card automatically. NEVER output raw HTML, <div>, SVG, base64 strings, or multi-line bullet lists.`;

const SYSTEM_INSTRUCTION = CORE_SYSTEM_INSTRUCTION;

function stripEmojis(text) {
  if (!text) return '';
  return text.replace(/\p{Extended_Pictographic}/ug, '')
             .replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/ug, '');
}

function sanitizeHtmlImages(text) {
  if (!text) return '';
  return text.replace(/<img\s+[^>]*src=["']([^"']+)["'][^>]*>/gi, (match, src) => {
    if (/^(https?:\/\/|\/|data:image\/)/i.test(src.trim())) {
      return match;
    }
    return '';
  });
}

// Helper to strip comments from code blocks
function stripCodeComments(markdownText) {
  if (!markdownText) return '';
  return markdownText.replace(/(```[\w-]*\n)([\s\S]*?)($|```)/g, (match, openTag, code, closeTag) => {
    const lang = openTag.replace(/```/, '').trim().toLowerCase();
    const lines = code.split('\n');
    const cleanedLines = [];

    for (let line of lines) {
      if (['python', 'py', 'sh', 'bash', 'shell', 'ruby', 'rb', 'yaml', 'yml'].includes(lang)) {
        if (/^\s*#(?![\!])/.test(line)) continue;
        line = stripTrailingComment(line, '#');
      } else if (['sql', 'lua', 'haskell', 'hs'].includes(lang)) {
        if (/^\s*--/.test(line)) continue;
        line = stripTrailingComment(line, '--');
      } else {
        if (/^\s*(?:\/\/|\/\*|\*|\*\/)/.test(line)) continue;
        line = stripTrailingComment(line, '//');
      }
      cleanedLines.push(line);
    }

    const result = cleanedLines.join('\n').replace(/\n{3,}/g, '\n\n');
    return `${openTag}${result}${closeTag}`;
  });
}

function stripTrailingComment(line, symbol) {
  const idx = line.indexOf(symbol);
  if (idx === -1) return line;
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inBacktick = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    const prev = i > 0 ? line[i - 1] : '';
    if (char === "'" && prev !== '\\' && !inDoubleQuote && !inBacktick) inSingleQuote = !inSingleQuote;
    if (char === '"' && prev !== '\\' && !inSingleQuote && !inBacktick) inDoubleQuote = !inDoubleQuote;
    if (char === '`' && prev !== '\\' && !inSingleQuote && !inDoubleQuote) inBacktick = !inBacktick;

    if (!inSingleQuote && !inDoubleQuote && !inBacktick) {
      if (line.startsWith(symbol, i)) {
        if (symbol === '//' && i > 0 && line[i - 1] === ':') {
          continue;
        }
        return line.slice(0, i).trimEnd();
      }
    }
  }
  return line;
}

// ==========================================================================
// GITHUB INTEGRATION ENGINE
// ==========================================================================
async function callGitHubAPI(endpoint, options = {}) {
  if (!GITHUB_TOKEN) {
    throw new Error('GITHUB_TOKEN is not configured in .env');
  }

  const url = endpoint.startsWith('https://') ? endpoint : `https://api.github.com${endpoint}`;
  const response = await fetch(url, {
    ...options,
    headers: {
      'Authorization': `Bearer ${GITHUB_TOKEN}`,
      'Accept': 'application/vnd.github.v3+json',
      'User-Agent': 'Eva-Assistant',
      ...(options.headers || {})
    }
  });

  if (response.status === 409) {
    return { empty: true, message: 'Git Repository is empty. No commits or branches exist yet.' };
  }

  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`GitHub API error (${response.status}): ${errorBody}`);
  }

  if (response.status === 204) return { success: true };
  const rawText = await response.text();
  if (!rawText) return { success: true };
  try {
    return JSON.parse(rawText);
  } catch (e) {
    return { success: true, raw: rawText };
  }
}

async function callGitHubGraphQL(query, variables = {}) {
  if (!GITHUB_TOKEN) {
    throw new Error('GITHUB_TOKEN is not configured in .env');
  }
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${GITHUB_TOKEN}`,
      'Content-Type': 'application/json',
      'User-Agent': 'Eva-Assistant'
    },
    body: JSON.stringify({ query, variables })
  });
  const json = await response.json();
  if (!response.ok || (json.errors && json.errors.length > 0)) {
    const errMsg = json.errors?.map(e => e.message).join('; ') || `GitHub GraphQL error (${response.status})`;
    throw new Error(errMsg);
  }
  return json.data;
}

function resolveRepoName(repoInput, fallback = 'Eva') {
  if (!repoInput || typeof repoInput !== 'string') {
    return `${GITHUB_USERNAME}/${fallback}`;
  }
  let cleaned = repoInput.trim().replace(/^["'`]+|["'`]+$/g, '');
  cleaned = cleaned.replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
  if (!cleaned) return `${GITHUB_USERNAME}/${fallback}`;
  return cleaned.includes('/') ? cleaned : `${GITHUB_USERNAME}/${cleaned}`;
}

function encodeRepoPath(filePath = '') {
  return String(filePath)
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter(Boolean)
    .map(seg => encodeURIComponent(seg))
    .join('/');
}

const GITHUB_TOOL_DECLARATIONS = [
  {
    name: "get_github_overview",
    description: "Get a comprehensive, live overview of the configured GitHub account including repositories, visibility, languages, active branches, and latest commits",
    parameters: {
      type: "OBJECT",
      properties: {
        limit: { type: "NUMBER", description: "Number of repositories to include in overview (default 8)" }
      }
    }
  },
  {
    name: "get_github_profile",
    description: "Get the configured GitHub profile details, stats, bio, and repository counts",
    parameters: { type: "OBJECT", properties: {} }
  },
  {
    name: "list_github_repositories",
    description: "List GitHub repositories with visibility, description, stars, default branch, and language",
    parameters: {
      type: "OBJECT",
      properties: {
        visibility: { type: "STRING", description: "Filter by visibility: 'all', 'public', or 'private'" },
        limit: { type: "NUMBER", description: "Number of repositories to return (e.g. 10, 30)" }
      }
    }
  },
  {
    name: "get_repository",
    description: "Fetch detailed metadata for a single GitHub repository (default branch, visibility, stars, open issues, description, URL)",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name (e.g. 'my-repo' or 'owner/my-repo')" }
      },
      required: ["repo"]
    }
  },
  {
    name: "create_github_repository",
    description: "Create a brand new GitHub repository under the configured account",
    parameters: {
      type: "OBJECT",
      properties: {
        name: { type: "STRING", description: "Repository name" },
        description: { type: "STRING", description: "Short description of the repository" },
        isPrivate: { type: "BOOLEAN", description: "True if repository should be private, false if public" },
        autoInit: { type: "BOOLEAN", description: "Whether to initialize with a README (default true)" }
      },
      required: ["name"]
    }
  },
  {
    name: "update_github_repository",
    description: "Update a repository's description, name, visibility (private/public), or default branch",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Current repository name" },
        newName: { type: "STRING", description: "Optional new repository name" },
        description: { type: "STRING", description: "Optional updated description" },
        isPrivate: { type: "BOOLEAN", description: "Optional visibility flag" },
        defaultBranch: { type: "STRING", description: "Optional default branch name" }
      },
      required: ["repo"]
    }
  },
  {
    name: "delete_github_repository",
    description: "Permanently delete a GitHub repository under the configured account. Only call when explicitly asked to delete a repository.",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name to delete (e.g. 'my-repo' or 'owner/my-repo')" }
      },
      required: ["repo"]
    }
  },
  {
    name: "get_recent_commits",
    description: "Fetch recent commit history for any repository or branch",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name (e.g. 'Eva' or 'owner/Eva')" },
        branch: { type: "STRING", description: "Optional branch or SHA to filter commits" },
        limit: { type: "NUMBER", description: "Number of commits to retrieve (default 10)" }
      },
      required: ["repo"]
    }
  },
  {
    name: "get_branches",
    description: "Fetch active branches and their head commit SHAs for any repository",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name (e.g. 'Eva' or 'owner/Eva')" }
      },
      required: ["repo"]
    }
  },
  {
    name: "create_branch",
    description: "Create a new branch in a repository from an existing branch (defaults to repository default branch)",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name" },
        branch: { type: "STRING", description: "New branch name to create" },
        fromBranch: { type: "STRING", description: "Source branch name (optional, defaults to repo default branch)" }
      },
      required: ["repo", "branch"]
    }
  },
  {
    name: "delete_branch",
    description: "Delete a branch from a repository",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name" },
        branch: { type: "STRING", description: "Branch name to delete" }
      },
      required: ["repo", "branch"]
    }
  },
  {
    name: "list_github_issues",
    description: "Fetch/list issues in a repository (excludes pull requests)",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name" },
        state: { type: "STRING", description: "'open', 'closed', or 'all' (default 'open')" },
        limit: { type: "NUMBER", description: "Number of issues to return (default 20)" }
      },
      required: ["repo"]
    }
  },
  {
    name: "get_github_issue",
    description: "Fetch full details and comments for a specific issue number",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name" },
        issueNumber: { type: "NUMBER", description: "Issue number" }
      },
      required: ["repo", "issueNumber"]
    }
  },
  {
    name: "create_github_issue",
    description: "Create a new issue in a repository (do NOT use this when the user asked for a Pull Request)",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name" },
        title: { type: "STRING", description: "Issue title" },
        body: { type: "STRING", description: "Issue body description" }
      },
      required: ["repo", "title"]
    }
  },
  {
    name: "update_github_issue",
    description: "Close, reopen, or edit the title/body of an existing issue",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name" },
        issueNumber: { type: "NUMBER", description: "Issue number" },
        state: { type: "STRING", description: "'open' or 'closed'" },
        title: { type: "STRING", description: "Optional updated title" },
        body: { type: "STRING", description: "Optional updated body" }
      },
      required: ["repo", "issueNumber"]
    }
  },
  {
    name: "delete_github_issue",
    description: "Permanently delete an issue from a GitHub repository using GitHub GraphQL deleteIssue",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name" },
        issueNumber: { type: "NUMBER", description: "Issue number to permanently delete" }
      },
      required: ["repo", "issueNumber"]
    }
  },
  {
    name: "list_pull_requests",
    description: "Fetch/list pull requests in a repository",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name" },
        state: { type: "STRING", description: "'open', 'closed', or 'all' (default 'open')" },
        limit: { type: "NUMBER", description: "Number of PRs to fetch (default 20)" }
      },
      required: ["repo"]
    }
  },
  {
    name: "get_pull_request",
    description: "Fetch full details, head/base branches, mergeable state, and changed files of a specific Pull Request",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name" },
        pullNumber: { type: "NUMBER", description: "Pull request number" }
      },
      required: ["repo", "pullNumber"]
    }
  },
  {
    name: "create_pull_request",
    description: "Create a real Pull Request (PR) in a repository from head branch into base branch. Note: head branch must exist and have commits different from base.",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name" },
        title: { type: "STRING", description: "Pull request title" },
        head: { type: "STRING", description: "Source branch name containing changes (e.g. 'feature/hello')" },
        base: { type: "STRING", description: "Target branch name (optional, defaults to repo default branch e.g. 'main')" },
        body: { type: "STRING", description: "Pull request description" },
        draft: { type: "BOOLEAN", description: "Optional draft PR flag" }
      },
      required: ["repo", "title", "head"]
    }
  },
  {
    name: "update_pull_request",
    description: "Close, reopen, or edit title/body/base of an existing Pull Request",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name" },
        pullNumber: { type: "NUMBER", description: "Pull request number" },
        state: { type: "STRING", description: "'open' or 'closed'" },
        title: { type: "STRING", description: "Optional updated title" },
        body: { type: "STRING", description: "Optional updated description" }
      },
      required: ["repo", "pullNumber"]
    }
  },
  {
    name: "delete_pull_request",
    description: "Clean up / delete a Pull Request as far as GitHub permits: closes the PR and deletes its source head branch (note: GitHub does not allow permanently erasing PR history records via API).",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name" },
        pullNumber: { type: "NUMBER", description: "Pull request number" },
        deleteBranch: { type: "BOOLEAN", description: "Whether to delete the PR's source head branch (default true)" }
      },
      required: ["repo", "pullNumber"]
    }
  },
  {
    name: "merge_pull_request",
    description: "Merge an open Pull Request",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name" },
        pullNumber: { type: "NUMBER", description: "Pull request number" },
        mergeMethod: { type: "STRING", description: "'merge', 'squash', or 'rebase' (default 'merge')" },
        commitTitle: { type: "STRING", description: "Optional merge commit title" }
      },
      required: ["repo", "pullNumber"]
    }
  },
  {
    name: "comment_on_issue_or_pr",
    description: "Add a comment to an issue or pull request",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name" },
        issueNumber: { type: "NUMBER", description: "Issue or Pull Request number" },
        body: { type: "STRING", description: "Comment text" }
      },
      required: ["repo", "issueNumber", "body"]
    }
  },
  {
    name: "get_repo_contents",
    description: "Fetch files, directory listings, or decoded file contents from a repository",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name" },
        path: { type: "STRING", description: "File or directory path (leave empty for root)" },
        branch: { type: "STRING", description: "Optional branch/tag/commit ref" }
      },
      required: ["repo"]
    }
  },
  {
    name: "create_or_update_file",
    description: "Create a new file or update an existing file in a repository on a specified branch",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name" },
        path: { type: "STRING", description: "File path inside the repository (e.g. 'notes/hello.md')" },
        content: { type: "STRING", description: "UTF-8 text content of the file" },
        message: { type: "STRING", description: "Commit message" },
        branch: { type: "STRING", description: "Target branch (optional, defaults to repo default branch)" }
      },
      required: ["repo", "path", "content"]
    }
  },
  {
    name: "delete_file",
    description: "Delete a file from a repository",
    parameters: {
      type: "OBJECT",
      properties: {
        repo: { type: "STRING", description: "Repository name" },
        path: { type: "STRING", description: "File path to delete" },
        message: { type: "STRING", description: "Commit message (optional)" },
        branch: { type: "STRING", description: "Branch name (optional, defaults to repo default branch)" }
      },
      required: ["repo", "path"]
    }
  }
];

const GITHUB_TOOL_NAMES = new Set(GITHUB_TOOL_DECLARATIONS.map(t => t.name));

async function executeGitHubTool(name, args = {}) {
  try {
    switch (name) {
      case 'get_github_overview': {
        const limit = Math.min(args.limit || 8, 25);
        const repos = await callGitHubAPI(`/user/repos?sort=updated&per_page=${limit}&affiliation=owner,collaborator`);
        const headers = {
          'Authorization': `Bearer ${GITHUB_TOKEN}`,
          'Accept': 'application/vnd.github.v3+json',
          'User-Agent': 'Eva-Assistant'
        };

        const overview = await Promise.all(repos.map(async r => {
          let latestCommit = 'No commits yet (empty repository)';
          let branches = [];

          try {
            const bRes = await fetch(`https://api.github.com/repos/${r.full_name}/branches`, { headers });
            if (bRes.ok) {
              const bData = await bRes.json();
              if (Array.isArray(bData)) {
                branches = bData.map(b => b.name);
              }
            }

            const cRes = await fetch(`https://api.github.com/repos/${r.full_name}/commits?per_page=1`, { headers });
            if (cRes.ok) {
              const cData = await cRes.json();
              if (Array.isArray(cData) && cData.length > 0) {
                latestCommit = `${cData[0].sha.slice(0, 7)} - ${cData[0].commit.message.split('\n')[0]}`;
              }
            }
          } catch (e) {}

          return {
            name: r.name,
            full_name: r.full_name,
            is_private: r.private,
            default_branch: r.default_branch,
            description: r.description || 'No description provided',
            language: r.language || 'Markdown / Config',
            branches: branches.length > 0 ? branches : ['None (empty repository)'],
            latest_commit: latestCommit,
            url: r.html_url
          };
        }));

        return {
          username: GITHUB_USERNAME,
          total_repositories: overview.length,
          repositories: overview
        };
      }

      case 'get_github_profile': {
        const user = await callGitHubAPI('/user');
        return {
          username: user.login,
          name: user.name,
          bio: user.bio,
          public_repos: user.public_repos,
          private_repos: user.total_private_repos,
          followers: user.followers,
          following: user.following,
          profile_url: user.html_url,
          company: user.company,
          location: user.location,
          website: user.blog
        };
      }

      case 'list_github_repositories': {
        const limit = Math.min(args.limit || 20, 100);
        const visibility = ['all', 'public', 'private'].includes(args.visibility) ? args.visibility : 'all';
        const repos = await callGitHubAPI(`/user/repos?sort=updated&per_page=${limit}&visibility=${visibility}&affiliation=owner,collaborator`);
        return repos.map(r => ({
          name: r.name,
          full_name: r.full_name,
          is_private: r.private,
          default_branch: r.default_branch,
          description: r.description || 'No description provided',
          url: r.html_url,
          stars: r.stargazers_count,
          open_issues_count: r.open_issues_count,
          language: r.language || 'Plain Text',
          updated_at: r.updated_at
        }));
      }

      case 'get_repository': {
        const repoFull = resolveRepoName(args.repo);
        const r = await callGitHubAPI(`/repos/${repoFull}`);
        return {
          name: r.name,
          full_name: r.full_name,
          is_private: r.private,
          default_branch: r.default_branch,
          description: r.description || '',
          language: r.language,
          stars: r.stargazers_count,
          forks: r.forks_count,
          open_issues_count: r.open_issues_count,
          html_url: r.html_url,
          clone_url: r.clone_url,
          updated_at: r.updated_at
        };
      }

      case 'create_github_repository': {
        const repo = await callGitHubAPI('/user/repos', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: args.name,
            description: args.description || '',
            private: Boolean(args.isPrivate),
            auto_init: args.autoInit !== false
          })
        });
        return {
          success: true,
          name: repo.name,
          full_name: repo.full_name,
          default_branch: repo.default_branch,
          html_url: repo.html_url,
          is_private: repo.private,
          clone_url: repo.clone_url
        };
      }

      case 'update_github_repository': {
        const repoFull = resolveRepoName(args.repo);
        const payload = {};
        if (args.newName) payload.name = args.newName;
        if (args.description !== undefined) payload.description = args.description;
        if (args.isPrivate !== undefined) payload.private = Boolean(args.isPrivate);
        if (args.defaultBranch) payload.default_branch = args.defaultBranch;

        const updated = await callGitHubAPI(`/repos/${repoFull}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        return {
          success: true,
          name: updated.name,
          full_name: updated.full_name,
          is_private: updated.private,
          description: updated.description,
          default_branch: updated.default_branch,
          html_url: updated.html_url
        };
      }

      case 'delete_github_repository': {
        const repoFull = resolveRepoName(args.repo);
        await callGitHubAPI(`/repos/${repoFull}`, { method: 'DELETE' });
        return {
          success: true,
          deleted_repository: repoFull,
          message: `Permanently deleted repository ${repoFull}`
        };
      }

      case 'get_recent_commits':
      case 'list_github_commits': {
        const repoFull = resolveRepoName(args.repo);
        const limit = Math.min(args.limit || 10, 30);
        const shaParam = args.branch ? `&sha=${encodeURIComponent(args.branch)}` : '';
        const commits = await callGitHubAPI(`/repos/${repoFull}/commits?per_page=${limit}${shaParam}`);
        if (commits.empty || !Array.isArray(commits)) {
          return { status: 'empty', message: 'Repository is empty. No commits found.' };
        }
        return commits.map(c => ({
          sha: c.sha.slice(0, 7),
          full_sha: c.sha,
          message: c.commit.message,
          author: c.commit.author.name,
          date: c.commit.author.date,
          url: c.html_url
        }));
      }

      case 'get_branches':
      case 'list_github_branches': {
        const repoFull = resolveRepoName(args.repo);
        const branches = await callGitHubAPI(`/repos/${repoFull}/branches?per_page=50`);
        if (branches.empty || !Array.isArray(branches) || branches.length === 0) {
          return { status: 'empty', message: 'No branches found (repository is empty).' };
        }
        return branches.map(b => ({
          name: b.name,
          sha: b.commit?.sha,
          protected: b.protected
        }));
      }

      case 'create_branch': {
        const repoFull = resolveRepoName(args.repo);
        const repoMeta = await callGitHubAPI(`/repos/${repoFull}`);
        const sourceBranch = args.fromBranch || repoMeta.default_branch || 'main';
        const refData = await callGitHubAPI(`/repos/${repoFull}/git/ref/heads/${encodeURIComponent(sourceBranch)}`);
        const sha = refData?.object?.sha;
        if (!sha) {
          throw new Error(`Could not resolve SHA for source branch '${sourceBranch}' in ${repoFull}.`);
        }
        const created = await callGitHubAPI(`/repos/${repoFull}/git/refs`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ref: `refs/heads/${args.branch}`,
            sha
          })
        });
        return {
          success: true,
          repo: repoFull,
          branch: args.branch,
          from_branch: sourceBranch,
          sha: created.object?.sha
        };
      }

      case 'delete_branch': {
        const repoFull = resolveRepoName(args.repo);
        await callGitHubAPI(`/repos/${repoFull}/git/refs/heads/${encodeURIComponent(args.branch)}`, {
          method: 'DELETE'
        });
        return {
          success: true,
          repo: repoFull,
          deleted_branch: args.branch
        };
      }

      case 'list_github_issues': {
        const repoFull = resolveRepoName(args.repo);
        const state = ['open', 'closed', 'all'].includes(args.state) ? args.state : 'open';
        const limit = Math.min(args.limit || 20, 50);
        const rawItems = await callGitHubAPI(`/repos/${repoFull}/issues?state=${state}&per_page=${limit}`);
        const issuesOnly = Array.isArray(rawItems) ? rawItems.filter(i => !i.pull_request) : [];
        return issuesOnly.map(i => ({
          number: i.number,
          title: i.title,
          state: i.state,
          body: i.body || '',
          author: i.user?.login,
          url: i.html_url,
          created_at: i.created_at
        }));
      }

      case 'get_github_issue': {
        const repoFull = resolveRepoName(args.repo);
        const issue = await callGitHubAPI(`/repos/${repoFull}/issues/${args.issueNumber}`);
        const comments = await callGitHubAPI(`/repos/${repoFull}/issues/${args.issueNumber}/comments?per_page=20`);
        return {
          number: issue.number,
          title: issue.title,
          state: issue.state,
          body: issue.body || '',
          author: issue.user?.login,
          labels: (issue.labels || []).map(l => l.name),
          url: issue.html_url,
          comments: Array.isArray(comments) ? comments.map(c => ({
            id: c.id,
            author: c.user?.login,
            body: c.body,
            created_at: c.created_at
          })) : []
        };
      }

      case 'create_github_issue': {
        const repoFull = resolveRepoName(args.repo);
        const issue = await callGitHubAPI(`/repos/${repoFull}/issues`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: args.title,
            body: args.body || ''
          })
        });
        return {
          success: true,
          number: issue.number,
          title: issue.title,
          state: issue.state,
          url: issue.html_url
        };
      }

      case 'update_github_issue': {
        const repoFull = resolveRepoName(args.repo);
        const payload = {};
        if (args.state) payload.state = args.state;
        if (args.title !== undefined) payload.title = args.title;
        if (args.body !== undefined) payload.body = args.body;

        const updated = await callGitHubAPI(`/repos/${repoFull}/issues/${args.issueNumber}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        return {
          success: true,
          number: updated.number,
          title: updated.title,
          state: updated.state,
          url: updated.html_url
        };
      }

      case 'delete_github_issue': {
        const repoFull = resolveRepoName(args.repo);
        const issue = await callGitHubAPI(`/repos/${repoFull}/issues/${args.issueNumber}`);
        if (!issue?.node_id) {
          throw new Error(`Could not resolve GraphQL node_id for issue #${args.issueNumber} in ${repoFull}.`);
        }
        await callGitHubGraphQL(
          `mutation($issueId: ID!) { deleteIssue(input: { clientMutationId: "eva", issueId: $issueId }) { clientMutationId } }`,
          { issueId: issue.node_id }
        );
        return {
          success: true,
          repo: repoFull,
          deleted_issue_number: args.issueNumber,
          message: `Permanently deleted issue #${args.issueNumber} from ${repoFull}`
        };
      }

      case 'list_pull_requests': {
        const repoFull = resolveRepoName(args.repo);
        const state = ['open', 'closed', 'all'].includes(args.state) ? args.state : 'open';
        const limit = Math.min(args.limit || 20, 50);
        const prs = await callGitHubAPI(`/repos/${repoFull}/pulls?state=${state}&per_page=${limit}`);
        return (Array.isArray(prs) ? prs : []).map(pr => ({
          number: pr.number,
          title: pr.title,
          state: pr.state,
          head: pr.head?.ref,
          base: pr.base?.ref,
          draft: pr.draft,
          author: pr.user?.login,
          url: pr.html_url,
          created_at: pr.created_at
        }));
      }

      case 'get_pull_request': {
        const repoFull = resolveRepoName(args.repo);
        const pr = await callGitHubAPI(`/repos/${repoFull}/pulls/${args.pullNumber}`);
        const files = await callGitHubAPI(`/repos/${repoFull}/pulls/${args.pullNumber}/files?per_page=30`);
        return {
          number: pr.number,
          title: pr.title,
          state: pr.state,
          merged: pr.merged,
          mergeable: pr.mergeable,
          head: pr.head?.ref,
          base: pr.base?.ref,
          body: pr.body || '',
          commits: pr.commits,
          additions: pr.additions,
          deletions: pr.deletions,
          changed_files: pr.changed_files,
          url: pr.html_url,
          files: Array.isArray(files) ? files.map(f => ({
            filename: f.filename,
            status: f.status,
            additions: f.additions,
            deletions: f.deletions
          })) : []
        };
      }

      case 'create_pull_request': {
        const repoFull = resolveRepoName(args.repo);
        let baseBranch = args.base;
        if (!baseBranch) {
          const repoMeta = await callGitHubAPI(`/repos/${repoFull}`);
          baseBranch = repoMeta.default_branch || 'main';
        }
        const pr = await callGitHubAPI(`/repos/${repoFull}/pulls`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: args.title,
            head: args.head,
            base: baseBranch,
            body: args.body || '',
            draft: Boolean(args.draft)
          })
        });
        return {
          success: true,
          number: pr.number,
          title: pr.title,
          state: pr.state,
          head: pr.head?.ref,
          base: pr.base?.ref,
          url: pr.html_url
        };
      }

      case 'update_pull_request': {
        const repoFull = resolveRepoName(args.repo);
        const payload = {};
        if (args.state) payload.state = args.state;
        if (args.title !== undefined) payload.title = args.title;
        if (args.body !== undefined) payload.body = args.body;

        const pr = await callGitHubAPI(`/repos/${repoFull}/pulls/${args.pullNumber}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        return {
          success: true,
          number: pr.number,
          title: pr.title,
          state: pr.state,
          url: pr.html_url
        };
      }

      case 'delete_pull_request': {
        const repoFull = resolveRepoName(args.repo);
        const pr = await callGitHubAPI(`/repos/${repoFull}/pulls/${args.pullNumber}`);
        let prClosed = pr.state === 'closed';
        if (!prClosed) {
          const closed = await callGitHubAPI(`/repos/${repoFull}/pulls/${args.pullNumber}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ state: 'closed' })
          });
          prClosed = closed.state === 'closed';
        }

        const shouldDeleteBranch = args.deleteBranch !== false;
        const headRef = pr.head?.ref;
        const headRepo = pr.head?.repo?.full_name;
        const defaultBranch = pr.base?.repo?.default_branch || 'main';
        let headBranchDeleted = false;
        let branchNote = '';

        if (shouldDeleteBranch && headRef && headRepo === repoFull && headRef !== defaultBranch) {
          try {
            await callGitHubAPI(`/repos/${repoFull}/git/refs/heads/${encodeURIComponent(headRef)}`, {
              method: 'DELETE'
            });
            headBranchDeleted = true;
          } catch (e) {
            branchNote = `Head branch '${headRef}' was not deleted (${e.message}).`;
          }
        } else if (headRef === defaultBranch) {
          branchNote = `Head branch '${headRef}' is the default branch so it was kept.`;
        }

        return {
          success: true,
          repo: repoFull,
          pull_number: args.pullNumber,
          pr_closed: prClosed,
          head_branch: headRef || null,
          head_branch_deleted: headBranchDeleted,
          permanent_pr_record_deleted: false,
          note: `Pull Request #${args.pullNumber} is closed${headBranchDeleted ? ` and branch '${headRef}' was deleted` : ''}. ${branchNote} GitHub platform policy/API does not permit permanently erasing Pull Request records once created (unlike Issues).`.trim()
        };
      }

      case 'merge_pull_request': {
        const repoFull = resolveRepoName(args.repo);
        const mergeMethod = ['merge', 'squash', 'rebase'].includes(args.mergeMethod) ? args.mergeMethod : 'merge';
        const payload = { merge_method: mergeMethod };
        if (args.commitTitle) payload.commit_title = args.commitTitle;

        const result = await callGitHubAPI(`/repos/${repoFull}/pulls/${args.pullNumber}/merge`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        return {
          success: true,
          merged: result.merged,
          sha: result.sha,
          message: result.message
        };
      }

      case 'comment_on_issue_or_pr': {
        const repoFull = resolveRepoName(args.repo);
        const comment = await callGitHubAPI(`/repos/${repoFull}/issues/${args.issueNumber}/comments`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ body: args.body })
        });
        return {
          success: true,
          id: comment.id,
          url: comment.html_url
        };
      }

      case 'get_repo_contents': {
        const repoFull = resolveRepoName(args.repo);
        const encodedPath = encodeRepoPath(args.path || '');
        const refQuery = args.branch ? `?ref=${encodeURIComponent(args.branch)}` : '';
        const data = await callGitHubAPI(`/repos/${repoFull}/contents/${encodedPath}${refQuery}`);
        if (data?.empty) return data;
        if (Array.isArray(data)) {
          return data.map(item => ({
            name: item.name,
            type: item.type,
            size: item.size,
            path: item.path,
            sha: item.sha,
            url: item.html_url
          }));
        }
        let decodedContent = null;
        if (data.content && data.encoding === 'base64') {
          decodedContent = Buffer.from(data.content.replace(/\n/g, ''), 'base64').toString('utf8');
          if (decodedContent.length > 24000) {
            decodedContent = decodedContent.slice(0, 24000) + '\n... [truncated]';
          }
        }
        return {
          name: data.name,
          type: data.type,
          size: data.size,
          path: data.path,
          sha: data.sha,
          html_url: data.html_url,
          download_url: data.download_url,
          content: decodedContent
        };
      }

      case 'create_or_update_file': {
        const repoFull = resolveRepoName(args.repo);
        const encodedPath = encodeRepoPath(args.path);
        let targetBranch = args.branch;
        if (!targetBranch) {
          const repoMeta = await callGitHubAPI(`/repos/${repoFull}`);
          targetBranch = repoMeta.default_branch || 'main';
        }

        let existingSha = null;
        try {
          const existing = await callGitHubAPI(`/repos/${repoFull}/contents/${encodedPath}?ref=${encodeURIComponent(targetBranch)}`);
          if (existing && existing.sha) existingSha = existing.sha;
        } catch (e) {}

        const payload = {
          message: args.message || (existingSha ? `Update ${args.path}` : `Create ${args.path}`),
          content: Buffer.from(String(args.content || ''), 'utf8').toString('base64'),
          branch: targetBranch
        };
        if (existingSha) payload.sha = existingSha;

        const res = await callGitHubAPI(`/repos/${repoFull}/contents/${encodedPath}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        return {
          success: true,
          action: existingSha ? 'updated' : 'created',
          path: res.content?.path,
          branch: targetBranch,
          sha: res.content?.sha,
          commit_sha: res.commit?.sha,
          url: res.content?.html_url
        };
      }

      case 'delete_file': {
        const repoFull = resolveRepoName(args.repo);
        const encodedPath = encodeRepoPath(args.path);
        let targetBranch = args.branch;
        if (!targetBranch) {
          const repoMeta = await callGitHubAPI(`/repos/${repoFull}`);
          targetBranch = repoMeta.default_branch || 'main';
        }

        const existing = await callGitHubAPI(`/repos/${repoFull}/contents/${encodedPath}?ref=${encodeURIComponent(targetBranch)}`);
        if (!existing || !existing.sha) {
          throw new Error(`File '${args.path}' not found on branch '${targetBranch}' in ${repoFull}.`);
        }

        const res = await callGitHubAPI(`/repos/${repoFull}/contents/${encodedPath}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: args.message || `Delete ${args.path}`,
            sha: existing.sha,
            branch: targetBranch
          })
        });
        return {
          success: true,
          deleted_path: args.path,
          branch: targetBranch,
          commit_sha: res.commit?.sha
        };
      }

      default:
        return { error: `Unknown tool: ${name}` };
    }
  } catch (err) {
    return { error: err.message || 'GitHub operation failed' };
  }
}

// ==========================================================================
// CREATIVE MEDIA & STUDIO INTEGRATION ENGINE (Images & Videos)
// ==========================================================================
const MEDIA_TOOL_DECLARATIONS = [
  {
    name: "generate_image",
    description: "Generate an AI image or artwork from a detailed text prompt. Use whenever the user asks to generate, create, draw, paint, or render an image, photo, illustration, wallpaper, or visual.",
    parameters: {
      type: "OBJECT",
      properties: {
        prompt: { type: "STRING", description: "Detailed descriptive prompt for the image generation model (e.g. 'cinematic wide shot of a neon cyberpunk city street in rain, 8k, detailed')" },
        style: { type: "STRING", description: "Artistic style e.g. cinematic, anime, realistic, digital art, watercolor, 3d render" },
        aspectRatio: { type: "STRING", description: "Aspect ratio: 'square' (1024x1024), 'wide' (1024x768), 'tall' (768x1024)" }
      },
      required: ["prompt"]
    }
  },
  {
    name: "generate_video",
    description: "Generate an animated video, motion graphic, or animated sequence from a prompt or description. Use whenever the user asks to create or generate a video, clip, or animation.",
    parameters: {
      type: "OBJECT",
      properties: {
        prompt: { type: "STRING", description: "Topic or description for the animated video" },
        style: { type: "STRING", description: "Animation style: 'particles' (galaxy vortex), 'matrix' (cyberpunk falling rain), 'waves' (neon audio waveforms), 'starfield' (hyperspace warp), 'kenburns' (cinematic motion from image)" },
        duration: { type: "NUMBER", description: "Duration in seconds (e.g. 5, 8, 10)" }
      },
      required: ["prompt"]
    }
  },
  {
    name: "generate_presentation",
    description: "Create and design a custom, aesthetic 8-slide presentation deck (PPT/PPTX) with interactive preview card and downloadable .pptx file. IMPORTANT: Do NOT call this tool until the user has explicitly provided teamName, teamMembers, and problemStatement in the conversation (unless the user explicitly asks to use defaults).",
    parameters: {
      type: "OBJECT",
      properties: {
        topic: { type: "STRING", description: "Exact theme, subject, or hackathon name entered by the user (default hackathon: 'Inner Circle Hack \'26'; if user says 'about Eva', include Eva AI Assistant as the core subject)" },
        projectName: { type: "STRING", description: "Project or product title provided by the user (e.g. 'Nexus: AI Operations Assistant')" },
        shortName: { type: "STRING", description: "Short acronym or product brand (2-12 chars uppercase)" },
        brandName: { type: "STRING", description: "Hackathon or brand label shown in top-right (default 'Inner Circle Hack \'26' unless user specifies a different hackathon/brand)" },
        teamName: { type: "STRING", description: "Exact team name provided by the user — NEVER guess or invent" },
        teamMembers: {
          type: "ARRAY",
          items: { type: "STRING" },
          description: "Exact list of team members and roles provided by the user (e.g. ['Alex (Lead)', 'Riya (ML)']) — NEVER invent names"
        },
        problemStatement: { type: "STRING", description: "Exact problem statement or subject description provided by the user (e.g. if user says 'about Eva', describe the user productivity/AI assistant problem Eva solves)" },
        allowDefaults: { type: "BOOLEAN", description: "Set true ONLY if the user explicitly asked to use defaults or skip giving team/problem details" }
      },
      required: ["topic", "teamName", "teamMembers", "problemStatement"]
    }
  },
  {
    name: "save_user_photo",
    description: "Permanently save and store an attached or uploaded picture in the local photo vault under a person's name or tag (e.g. 'Alex', 'bestie', 'me'). Use whenever the user asks to save or store a photo.",
    parameters: {
      type: "OBJECT",
      properties: {
        personOrTagName: { type: "STRING", description: "Name or tag for the person or subject in the photo (e.g. 'Alex', 'Me', 'Friend')" },
        description: { type: "STRING", description: "Brief visual description of the photo" }
      },
      required: ["personOrTagName"]
    }
  },
  {
    name: "get_user_photo",
    description: "Retrieve and display a previously saved picture or photo from the local vault by person name or tag (e.g. 'Alex', 'bestie'). Use whenever the user asks to show or retrieve a saved photo.",
    parameters: {
      type: "OBJECT",
      properties: {
        personOrTagName: { type: "STRING", description: "Name or tag to look up (e.g. 'Alex', 'Friend')" }
      },
      required: ["personOrTagName"]
    }
  },
  {
    name: "edit_user_photo",
    description: "Modify, edit, or transform a user photo or saved person's picture by adding accessories, clothing, hats, caps, changes, stickers, filters, or modifications (e.g. 'add bday cap on her head', 'add sunglasses', 'put a party hat on her', 'make her wear a crown', 'change background', 'make changes to her photo'). Automatically retrieves the person's photo from the vault, applies the requested changes, generates the modified image, saves it locally, and returns the modified image card.",
    parameters: {
      type: "OBJECT",
      properties: {
        personOrTagName: { type: "STRING", description: "Name or tag of the person whose photo should be modified (e.g. 'Alex', or 'latest' if not specified)" },
        modification: { type: "STRING", description: "The specific edit, addition, or change to apply (e.g. 'festive colorful birthday cone cap on her head', 'sunglasses', 'party hat with ribbons', 'golden crown on head')" }
      },
      required: ["modification"]
    }
  },
  {
    name: "generate_handwritten_notebook",
    description: "Solve user's questions (from text, pasted problems, or attached question-paper image/PDF) in a humanized student style and generate a ruled handwritten notebook preview + downloadable multi-page A4 PDF with the configured Page 1 header from .env.",
    parameters: {
      type: "OBJECT",
      properties: {
        questions: { type: "STRING", description: "The exact questions or topic prompt provided by the user (optional if the questions are inside an attached image/PDF)" },
        subject: { type: "STRING", description: "Optional subject or assignment title (e.g. 'Data Structures', 'Physics', 'Operating Systems')" },
        headerLine1: { type: "STRING", description: "Optional Page 1 top header line 1 (defaults to NOTEBOOK_HEADER_LINE1 from .env)" },
        headerLine2: { type: "STRING", description: "Optional Page 1 top header line 2 (defaults to NOTEBOOK_HEADER_LINE2 from .env)" },
        inkColor: { type: "STRING", description: "Pen ink color: 'blue' (default) or 'black'" }
      }
    }
  }
];

const ENGINEERING_TOOL_DECLARATIONS = [
  {
    name: "generate_cad_model",
    description: "Generate a realistic parametric 2D AutoCAD engineering drawing (.dxf) and 3D CAD solid mesh (.stl). ONLY set preset to 'spur_gear', 'flange', 'l_bracket', 'enclosure', 'heatsink', or 'airfoil' when the user asked for that exact part. For ANY other object (headphones, drone, car, rocket, mug, robot, phone, etc.), MUST set preset='custom'.",
    parameters: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING", description: "Clear part or object title (e.g. 'Wireless Over-Ear Headphones', '24-Tooth Spur Gear', 'Quadcopter Frame')" },
        preset: { type: "STRING", description: "'spur_gear', 'flange', 'l_bracket', 'enclosure', 'heatsink', 'airfoil', or 'custom' (REQUIRED 'custom' for all general objects like headphones, cars, drones, mugs, rockets, furniture)" },
        units: { type: "STRING", description: "Drawing units (default 'mm')" },
        outputFormat: { type: "STRING", description: "'both' (default), 'dxf', or 'stl'" },
        dimensions: {
          type: "OBJECT",
          description: "Optional numeric dimensions in mm for mechanical presets",
          properties: {
            outerDiameter: { type: "NUMBER" },
            boreDiameter: { type: "NUMBER" },
            teeth: { type: "NUMBER" },
            boltCount: { type: "NUMBER" },
            boltCircleDiameter: { type: "NUMBER" },
            boltHoleDiameter: { type: "NUMBER" },
            width: { type: "NUMBER" },
            height: { type: "NUMBER" },
            length: { type: "NUMBER" },
            thickness: { type: "NUMBER" },
            wallThickness: { type: "NUMBER" },
            finCount: { type: "NUMBER" },
            chord: { type: "NUMBER" },
            span: { type: "NUMBER" },
            angleOfAttack: { type: "NUMBER" }
          }
        },
        parts3d: {
          type: "ARRAY",
          description: "Optional array of 3D primitives (coordinate system Z-up, units mm). Supports rotation rx, ry, rz in degrees!",
          items: {
            type: "OBJECT",
            properties: {
              type: { type: "STRING", description: "'box'|'cylinder'|'cone'|'sphere'|'torus'|'arc_band'" },
              x: { type: "NUMBER" }, y: { type: "NUMBER" }, z: { type: "NUMBER" },
              rx: { type: "NUMBER" }, ry: { type: "NUMBER" }, rz: { type: "NUMBER" },
              sx: { type: "NUMBER" }, sy: { type: "NUMBER" }, sz: { type: "NUMBER" },
              r: { type: "NUMBER" }, h: { type: "NUMBER" }, innerR: { type: "NUMBER" },
              majorR: { type: "NUMBER" }, minorR: { type: "NUMBER" },
              width: { type: "NUMBER" }, thickness: { type: "NUMBER" },
              startDeg: { type: "NUMBER" }, endDeg: { type: "NUMBER" },
              rBottom: { type: "NUMBER" }, rTop: { type: "NUMBER" }
            }
          }
        }
      },
      required: ["title", "preset"]
    }
  },
  {
    name: "run_cfd_simulation",
    description: "Launch an interactive real-time 2D Navier-Stokes CFD wind-tunnel simulator in chat showing live velocity, vorticity, pressure, or streamline heatmaps around either an analytic shape OR a real 3D CAD model silhouette (aircraft/RC plane, drone, rocket, car, headphones, turbine, heatsink, gear, etc.).",
    parameters: {
      type: "OBJECT",
      properties: {
        title: { type: "STRING", description: "Simulation title (e.g. 'CFD Airflow — RC Airplane', 'NACA Airfoil Flow at 10 deg AoA')" },
        geometry: { type: "STRING", description: "Obstacle geometry: 'cad_model', 'airfoil', 'cylinder', 'venturi', 'square', 'car', or 'custom'" },
        cadPreset: { type: "STRING", description: "Optional CAD preset or object name when simulating CFD on a CAD item (e.g. 'aircraft', 'rocket', 'drone', 'car', 'headphones', 'heatsink', 'turbine', 'spur_gear')" },
        viewPlane: { type: "STRING", description: "Optional projection plane for CAD mesh: 'side_yz', 'side_xz', 'front_xz', 'axial_zx', 'top_xy'" },
        inletSpeed: { type: "NUMBER", description: "Inflow velocity in m/s between 0.5 and 3.0 (default 1.8)" },
        viscosity: { type: "NUMBER", description: "Kinematic viscosity between 0.00005 and 0.004 (default 0.0002)" },
        angleOfAttack: { type: "NUMBER", description: "Airfoil or CAD pitch angle of attack in degrees (-20 to 25)" },
        visualMode: { type: "STRING", description: "Initial field view: 'velocity', 'vorticity', 'pressure', or 'streamlines'" }
      },
      required: ["geometry"]
    }
  }
];

const ENGINEERING_TOOL_NAMES = new Set(ENGINEERING_TOOL_DECLARATIONS.map(t => t.name));

const STANDARD_CAD_PRESETS = new Set([
  'aircraft', 'headphones', 'drone', 'rocket', 'car', 'vessel', 'lamp', 'robot_arm', 'laptop', 'turbine',
  'spur_gear', 'gear', 'flange', 'bolt_flange', 'l_bracket', 'bracket', 'enclosure', 'box', 'heatsink', 'heat_sink', 'airfoil', 'wing'
]);

async function synthesizeCustomCadAssembly(title, userPrompt) {
  const sys = `You are a precision 3D CAD Mechanical Designer. Build an accurate, recognizable, multi-part 3D CAD assembly in millimeters (Z-up: X=left/right, Y=front/back, Z=up/down).
Output strictly JSON matching:
{
  "parts3d": [ ... 8 to 26 accurately placed primitives ... ],
  "shapes2d": [ ... 6 to 20 clean 2D front-elevation AutoCAD DXF primitives (line, rect, circle, arc, polyline) ... ]
}
Available parts3d primitives (ALL support x, y, z center AND Euler rotations rx, ry, rz in degrees, applied X -> Y -> Z):
- {"type":"box","x":0,"y":0,"z":0,"rx":0,"ry":0,"rz":0,"sx":40,"sy":20,"sz":10}
- {"type":"cylinder","x":0,"y":0,"z":0,"rx":0,"ry":0,"rz":0,"r":25,"h":16,"innerR":0} (local axis is Z; set ry:90 to point along X, rx:90 to point along Y)
- {"type":"cone","x":0,"y":0,"z":0,"rx":0,"ry":0,"rz":0,"rBottom":20,"rTop":5,"h":30} (local axis Z)
- {"type":"sphere","x":0,"y":0,"z":0,"r":18}
- {"type":"torus","x":0,"y":0,"z":0,"rx":0,"ry":0,"rz":0,"majorR":32,"minorR":8,"startDeg":0,"endDeg":360} (ring lies in local XY plane; set ry:90 for vertical ring)
- {"type":"arc_band","x":0,"y":0,"z":0,"rx":0,"ry":0,"rz":0,"r":80,"thickness":7,"width":24,"startDeg":15,"endDeg":165} (strap/arch in local XY plane; set rx:90 so arch rises cleanly in XZ plane)
- {"type":"lathe","x":0,"y":0,"z":0,"rx":0,"ry":0,"rz":0,"profile":[[r0,z0],[r1,z1],...]} (revolved profile around local Z)

CRITICAL GEOMETRY RULES:
- Make parts properly connected, proportioned, and symmetrical where appropriate — NEVER disconnected floating disks!`;

  const raw = await invokeGeminiJsonForSentry(
    sys,
    `Design a clean, realistic, recognizable 3D CAD assembly + 2D AutoCAD DXF front elevation for: "${title}"\nUser request: "${userPrompt || title}"`,
    { preferModel: 'gemini-2.5-flash' }
  );
  const parsed = JSON.parse(raw);
  return {
    parts3d: Array.isArray(parsed?.parts3d) ? parsed.parts3d : [],
    shapes2d: Array.isArray(parsed?.shapes2d) ? parsed.shapes2d : []
  };
}

async function executeEngineeringTool(name, args = {}, context = {}) {
  if (name === 'generate_cad_model') {
    const builtIn = resolveBuiltInCadPreset(args.preset, args.title, context.userPrompt || '');
    const resolvedArgs = { ...args, userPrompt: context.userPrompt || '' };

    if (STANDARD_CAD_PRESETS.has(builtIn)) {
      resolvedArgs.preset = builtIn;
    } else {
      resolvedArgs.preset = 'custom';
      try {
        const synth = await synthesizeCustomCadAssembly(resolvedArgs.title || context.userPrompt || 'Custom CAD Model', context.userPrompt || '');
        if (synth.parts3d.length > 0 || synth.shapes2d.length > 0) {
          resolvedArgs.parts3d = synth.parts3d;
          resolvedArgs.shapes2d = synth.shapes2d;
        }
      } catch (e) {
        console.warn('[CAD] Custom assembly synthesis fallback:', e.message);
      }
    }

    const cad = generateCadArtifacts(resolvedArgs);
    const cardB64 = Buffer.from(JSON.stringify(cad), 'utf8').toString('base64');
    const cardHtml = `<div class="eva-cad-card" data-cad-id="${cad.id}" data-cad-b64="${cardB64}"></div>`;
    return {
      success: true,
      mediaType: 'cad',
      cadId: cad.id,
      title: cad.title,
      preset: cad.preset,
      summary: cad.summary,
      dxfFileName: cad.dxfFileName,
      stlFileName: cad.stlFileName,
      entityCount: cad.entityCount,
      triangleCount: cad.triangleCount,
      cardHtml,
      instructions: 'Interactive 3D STL + 2D AutoCAD DXF CAD card is attached automatically.'
    };
  }

  if (name === 'run_cfd_simulation') {
    const rawGeom = String(args.geometry || 'airfoil').toLowerCase();
    const promptTxt = String(context.userPrompt || '');
    const explicitAnalytic = /^(?:cylinder|venturi|square|custom)$/.test(rawGeom) && !args.cadPreset;
    const isAnalyticAirfoil = /\bnaca\b|\bairfoil\b/i.test(`${rawGeom} ${args.title || ''} ${promptTxt}`) && !args.cadPreset;

    let linkedCadPreset = '';
    if (!explicitAnalytic && !isAnalyticAirfoil) {
      if (args.cadPreset) {
        linkedCadPreset = resolveBuiltInCadPreset(args.cadPreset, args.title || '', promptTxt);
      } else {
        const promptPreset = resolveBuiltInCadPreset('', args.title || '', promptTxt);
        if (promptPreset !== 'custom' && promptPreset !== 'airfoil') {
          linkedCadPreset = promptPreset;
        } else if (context.activeCadContext?.preset && (rawGeom === 'cad_model' || /\bcad\b|\bit\b|\bthis\b|\bthat\b|\bmodel\b|\bsame\b|airflow|drag|lift|cfd/i.test(promptTxt))) {
          linkedCadPreset = context.activeCadContext.preset;
        }
      }
    }

    const downsampleVerts = (verts = [], maxTris = 900) => {
      const n = Math.floor(verts.length / 9);
      if (n <= maxTris) return verts;
      const step = n / maxTris;
      const out = [];
      for (let i = 0; i < maxTris; i++) {
        const t = Math.min(n - 1, Math.floor(i * step)) * 9;
        out.push(verts[t], verts[t + 1], verts[t + 2], verts[t + 3], verts[t + 4], verts[t + 5], verts[t + 6], verts[t + 7], verts[t + 8]);
      }
      return out;
    };

    const defaultPlane = (p) => {
      if (p === 'aircraft' || p === 'drone' || p === 'laptop') return 'side_yz';
      if (p === 'car' || p === 'lamp' || p === 'robot_arm' || p === 'l_bracket') return 'side_xz';
      if (p === 'rocket') return 'axial_zx';
      if (p === 'airfoil') return 'top_xy';
      return 'front_xz';
    };

    let geometry = rawGeom;
    let cadVerts = null;
    let cadBounds = null;
    let cadTitle = '';
    let cadPreset = '';
    let viewPlane = args.viewPlane || '';

    if (context.uploadedCad && Array.isArray(context.uploadedCad.meshVertices) && context.uploadedCad.meshVertices.length >= 9) {
      geometry = 'cad_model';
      cadVerts = downsampleMeshVerts(context.uploadedCad.meshVertices, 900);
      cadBounds = context.uploadedCad.bounds;
      cadTitle = context.uploadedCad.title || 'Uploaded CAD';
      cadPreset = 'uploaded';
      if (!viewPlane) viewPlane = pickAutoCfdPlane(cadBounds, context.uploadedCad.fileExt || context.uploadedCad.ext);
    } else if (context.activeCadContext?.preset === 'uploaded' && Array.isArray(context.activeCadContext.cadVerts) && context.activeCadContext.cadVerts.length >= 9 && !explicitAnalytic && !isAnalyticAirfoil) {
      geometry = 'cad_model';
      cadVerts = downsampleMeshVerts(context.activeCadContext.cadVerts, 900);
      cadBounds = context.activeCadContext.cadBounds;
      cadTitle = context.activeCadContext.title || 'Uploaded CAD';
      cadPreset = 'uploaded';
      if (!viewPlane) viewPlane = pickAutoCfdPlane(cadBounds, context.activeCadContext.fileExt);
    } else if (linkedCadPreset && linkedCadPreset !== 'custom') {
      const cadDims = (context.activeCadContext?.preset === linkedCadPreset && context.activeCadContext.dimensions)
        ? context.activeCadContext.dimensions
        : {};
      const cadTitleSrc = (context.activeCadContext?.preset === linkedCadPreset && context.activeCadContext.title)
        ? context.activeCadContext.title
        : (args.title || linkedCadPreset.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()));
      const cad = generateCadArtifacts({
        preset: linkedCadPreset,
        title: cadTitleSrc,
        dimensions: cadDims,
        userPrompt: promptTxt
      });
      geometry = 'cad_model';
      cadVerts = downsampleVerts(cad.meshVertices, 900);
      cadBounds = cad.bounds;
      cadTitle = cad.title;
      cadPreset = cad.preset;
      if (!viewPlane) viewPlane = defaultPlane(cad.preset);
    }

    const inletSpeed = Number(args.inletSpeed) || 1.8;
    const viscosity = Number(args.viscosity) || 0.0002;
    const angleOfAttack = Number.isFinite(Number(args.angleOfAttack))
      ? Number(args.angleOfAttack)
      : (cadPreset === 'aircraft' ? 6 : (cadVerts ? 0 : 8));
    const visualMode = String(args.visualMode || 'velocity').toLowerCase();
    const title = String(args.title || (cadTitle ? `CFD Airflow — ${cadTitle}` : `2D Navier-Stokes CFD — ${geometry.toUpperCase()}`)).trim().slice(0, 80);
    const id = `cfd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const cfg = {
      id,
      title,
      geometry,
      cadTitle: cadTitle || undefined,
      cadPreset: cadPreset || undefined,
      viewPlane: viewPlane || undefined,
      cadVerts: cadVerts || undefined,
      cadBounds: cadBounds || undefined,
      inletSpeed,
      viscosity,
      angleOfAttack,
      visualMode
    };
    const cardB64 = Buffer.from(JSON.stringify(cfg), 'utf8').toString('base64');
    const cardHtml = `<div class="eva-cfd-card" data-cfd-id="${id}" data-cfd-b64="${cardB64}"></div>`;
    return {
      success: true,
      mediaType: 'cfd',
      cfdId: id,
      title,
      geometry,
      cadPreset: cadPreset || null,
      inletSpeed,
      viscosity,
      angleOfAttack,
      visualMode,
      cardHtml,
      instructions: 'Interactive real-time 2D Navier-Stokes CFD simulator card is attached automatically. Do NOT output HTML, <div> tags, base64, or bullet lists. Reply with at most 1 short sentence (under 12 words).'
    };
  }

  return { error: `Unknown engineering tool: ${name}` };
}

const pendingNotebooks = new Map();

function buildNotebookCardHtml(nbData) {
  if (pendingNotebooks.size > 80) {
    const oldest = pendingNotebooks.keys().next().value;
    if (oldest) pendingNotebooks.delete(oldest);
  }
  pendingNotebooks.set(nbData.nbId, nbData);
  const b64 = Buffer.from(JSON.stringify(nbData), 'utf8').toString('base64');
  return `<div class="eva-notebook-card" data-nb-id="${escapeHtmlAttr(nbData.nbId)}" data-nb-b64="${b64}"></div>`;
}

app.get('/api/notebook/:nbId', (req, res) => {
  const nb = pendingNotebooks.get(req.params.nbId);
  if (!nb) return res.status(404).json({ error: 'Notebook not found' });
  res.json(nb);
});

async function solveQuestionsHumanized({ questions = '', subject = '', attachments = [] }) {
  const parts = [];
  for (const att of attachments) {
    if (att && att.base64) {
      parts.push({
        inlineData: {
          mimeType: att.mimeType || 'image/png',
          data: String(att.base64).replace(/^data:[^;]+;base64,/, '').trim()
        }
      });
    }
  }

  const solverPrompt = `You are a bright university student writing out solved assignment answers neatly by hand in a ruled paper notebook.
${subject ? `Subject: ${subject}\n` : ''}${questions ? `Questions / Prompt from student:\n${questions}\n` : 'Solve all questions visible in the attached image/file.'}

Write COMPLETE, ACCURATE, step-by-step solutions in a natural student cursive notebook style and return ONLY valid JSON:
{
  "title": "Short subject/topic label for UI bar only (3-5 words)",
  "items": [
    {
      "qNumber": "Q1",
      "answerParagraphs": [
        "Unit Cell: Concise, natural human definition or opening (use a real subject term before ':' — lines like 'Unit Cell:' or 'Given:' automatically get a hand-drawn double underline; NEVER write literal 'Topic Heading:').",
        "=> Key property or step-by-step derivation, formula substitution, or sub-point (lines starting with '=>' get a hand-drawn arrow).",
        "Therefore, concluding answer line."
      ],
      "diagram": null
    }
  ]
}

Optional "diagram" field (use ONLY when a visual sketch like a cube, axes, flowchart, tree, stack, circuit, or graph genuinely helps the answer, otherwise null):
"diagram": {
  "caption": "Short sketch label",
  "shapes": [
    { "type": "rect", "x": 15, "y": 15, "w": 35, "h": 45 },
    { "type": "line", "x1": 15, "y1": 15, "x2": 30, "y2": 5 },
    { "type": "arrow", "x1": 15, "y1": 60, "x2": 80, "y2": 60 },
    { "type": "circle", "x": 15, "y": 15, "r": 3 },
    { "type": "text", "x": 82, "y": 62, "text": "x" }
  ]
}

CRITICAL STYLE RULES:
- Do NOT repeat the question text inside answerParagraphs (only the Q number in the margin + solution are drawn on paper).
- Humanized student tone: concise, natural, clear explanations as if written by hand in a real class spiral notebook — NEVER robotic.
- PLAIN HANDWRITING TEXT ONLY inside strings: strictly NO Markdown (**bold**, ## headings, \`\`\` fences, | tables), NO emojis, NO HTML tags.
- For math symbols use clean readable characters like ^2, √, π, θ, ×, ÷, ≤, ≥, ≠, =>, ∑, ∫.
- If a question asks for code or pseudocode, write it cleanly inside answerParagraphs strictly WITHOUT any code comments (no //, no #, no /* */).
- Solve EVERY question thoroughly with real steps — never skip or summarize away answers.`;

  parts.push({ text: solverPrompt });

  const modelsToTry = [DEFAULT_MODEL, 'gemini-2.5-flash', 'gemini-flash-lite-latest']
    .filter((m, i, a) => m && a.indexOf(m) === i);
  let rawText = '';
  let lastErr = '';

  for (const m of modelsToTry) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${GEMINI_API_KEY}`;
      const basePayload = {
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.35,
          topP: 0.92,
          maxOutputTokens: 6144,
          responseMimeType: 'application/json'
        }
      };
      let resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(withFastThinking(basePayload, m)),
        signal: AbortSignal.timeout(35000)
      });

      if (resp.status === 400) {
        resp = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(basePayload),
          signal: AbortSignal.timeout(35000)
        });
      }

      if (resp.ok) {
        const data = await resp.json();
        const txt = (data?.candidates?.[0]?.content?.parts || [])
          .filter(p => p && typeof p.text === 'string' && !p.thought)
          .map(p => p.text)
          .join('');
        if (txt && txt.trim()) {
          rawText = txt.trim();
          break;
        }
      } else {
        lastErr = `Solver HTTP ${resp.status}`;
      }
    } catch (e) {
      lastErr = e.message;
    }
  }

  if (!rawText) {
    throw new Error(lastErr || 'Could not generate notebook solutions');
  }

  const jsonMatch = rawText.match(/\{[\s\S]*\}/);
  const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : rawText);
  const cleanMd = (s) => stripEmojis(String(s || ''))
    .replace(/^Topic Heading:\s*/i, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();

  const items = (Array.isArray(parsed.items) ? parsed.items : []).map((it, idx) => ({
    qNumber: cleanMd(it.qNumber || `Q${idx + 1}`).replace(/\.+$/, ''),
    answerParagraphs: (Array.isArray(it.answerParagraphs) ? it.answerParagraphs : [it.answer || ''])
      .map(p => cleanMd(p))
      .filter(Boolean),
    diagram: (it.diagram && Array.isArray(it.diagram.shapes) && it.diagram.shapes.length > 0)
      ? {
          caption: cleanMd(it.diagram.caption || ''),
          shapes: it.diagram.shapes.slice(0, 40)
        }
      : null
  }));

  if (items.length === 0) {
    throw new Error('No solved questions were returned');
  }

  return {
    title: cleanMd(parsed.title || subject || 'Assignment Solutions'),
    items
  };
}

async function executeMediaTool(name, args = {}, context = {}) {
  if (name === 'generate_image') {
    const { prompt, style = 'cinematic', aspectRatio = 'wide' } = args;
    let width = 1024;
    let height = 768;
    if (aspectRatio === 'square') { width = 1024; height = 1024; }
    else if (aspectRatio === 'tall') { width = 768; height = 1024; }
    
    const seed = Math.floor(Math.random() * 999999);
    const cleanPrompt = prompt.replace(/"/g, "'");
    const enhancedPrompt = `${cleanPrompt}, ${style} style, ultra high quality, highly detailed, 8k, cinematic masterpiece`;
    const imageUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(enhancedPrompt)}?width=${width}&height=${height}&seed=${seed}&nologo=true&model=flux`;
    
    const cardHtml = `<div class="eva-media-card" data-type="image" data-src="${imageUrl}"><img src="${imageUrl}" alt="${cleanPrompt}" class="eva-media-img" loading="lazy" /><div class="eva-media-toolbar"><a href="${imageUrl}" target="_blank" download="eva-${seed}.jpg" class="eva-btn-download">Download</a></div></div>`;

    return {
      success: true,
      mediaType: 'image',
      prompt: cleanPrompt,
      imageUrl,
      width,
      height,
      seed,
      cardHtml,
      instructions: `The generated image card is attached automatically by the server. Do NOT output any HTML or <div> markup.`
    };
  }

  if (name === 'generate_video') {
    const { prompt, style = 'kenburns', duration = 6 } = args;
    const cleanPrompt = prompt.replace(/"/g, "'");
    let scenes = [
      { prompt: `${cleanPrompt}, opening establishing shot, dramatic lighting, 8k`, caption: 'Scene 1' },
      { prompt: `${cleanPrompt}, dynamic close-up action shot, vivid colors, 8k`, caption: 'Scene 2' },
      { prompt: `${cleanPrompt}, sweeping grand finale wide angle, 8k`, caption: 'Scene 3' }
    ];

    if (GEMINI_API_KEY) {
      try {
        const sbRaw = await invokeGeminiJsonForSentry(
          `Create a 3-scene visual storyboard for a short AI motion video. Output JSON only: {"scenes":[{"prompt":"detailed visual image generation prompt","caption":"short 3-5 word caption"}]}. Exactly 3 scenes.`,
          `Video prompt: ${cleanPrompt}\nVisual style: ${style}`
        );
        const parsed = JSON.parse(sbRaw);
        if (Array.isArray(parsed?.scenes) && parsed.scenes.length >= 2) {
          scenes = parsed.scenes.slice(0, 3).map((s, i) => ({
            prompt: String(s.prompt || cleanPrompt).replace(/"/g, "'"),
            caption: String(s.caption || `Scene ${i + 1}`).slice(0, 48)
          }));
        }
      } catch (e) {}
    }

    const baseSeed = Math.floor(Math.random() * 999999);
    const sceneItems = scenes.map((s, idx) => ({
      caption: s.caption,
      url: `https://image.pollinations.ai/prompt/${encodeURIComponent(s.prompt + ', cinematic, ultra detailed, 8k')}?width=960&height=540&seed=${baseSeed + idx}&nologo=true&model=flux`
    }));
    const scenesB64 = Buffer.from(JSON.stringify(sceneItems)).toString('base64');

    const cardHtml = `<div class="eva-media-card" data-type="video" data-style="${style}" data-prompt="${cleanPrompt}" data-duration="${duration}"><div class="eva-video-stage"><canvas class="eva-inline-video-canvas" width="640" height="360" data-style="${style}" data-duration="${duration}" data-scenes="${scenesB64}"></canvas></div><div class="eva-media-toolbar"><button class="eva-btn-record" data-action="record-inline">Record & Download WebM</button></div></div>`;

    return {
      success: true,
      mediaType: 'video',
      prompt: cleanPrompt,
      style,
      duration,
      scenes: sceneItems,
      cardHtml,
      instructions: `The interactive video player card is attached automatically by the server. Do NOT output any HTML or <div> markup.`
    };
  }

  if (name === 'generate_presentation') {
    const allowDefaults = Boolean(args.allowDefaults);
    const hasTeamName = typeof args.teamName === 'string' && args.teamName.trim().length > 0;
    const hasMembers = Array.isArray(args.teamMembers) && args.teamMembers.some(m => String(m || '').trim().length > 0);
    const hasProblem = typeof args.problemStatement === 'string' && args.problemStatement.trim().length > 0;

    if (!allowDefaults && (!hasTeamName || !hasMembers || !hasProblem)) {
      const missing = [];
      if (!hasTeamName) missing.push('Team Name');
      if (!hasMembers) missing.push('Team Members (names & optional roles)');
      if (!hasProblem) missing.push('Problem Statement / Core Idea');
      return {
        success: false,
        needsInfo: true,
        missingFields: missing,
        instructions: `Do NOT generate or invent placeholder deck details yet. Ask the user concisely for these missing presentation details so you can build the deck accurately: ${missing.join(', ')} (and Project/Product Title if they have one).`
      };
    }

    const deck = await generateDynamicPresentationDeck({
      topic: args.topic || "AI Innovation Deck",
      projectName: args.projectName,
      shortName: args.shortName,
      brandName: args.brandName,
      teamName: hasTeamName ? args.teamName.trim() : 'Team X',
      year: args.year || "2026",
      teamMembers: hasMembers ? args.teamMembers : [OWNER_NAME],
      problemStatement: hasProblem ? args.problemStatement.trim() : (args.topic || 'Innovation Pitch Deck')
    });

    const pptxResult = await createPptxFile(deck);
    const pptxHref = IS_VERCEL && pptxResult.dataUrl ? pptxResult.dataUrl : pptxResult.url;
    const deckJsonEncoded = Buffer.from(JSON.stringify(deck)).toString('base64');

    const cardHtml = `<div class="eva-deck-card" data-deck-id="${deck.id}" data-deck-b64="${deckJsonEncoded}" data-pptx="${pptxHref}"><div class="eva-deck-header"><div class="eva-deck-badge"><span class="deck-tag">${deck.brandName} Deck</span><span class="deck-year">${deck.year}</span></div><h3 class="eva-deck-title">${deck.projectName}</h3><p class="eva-deck-subtitle">${deck.topic} • ${deck.slides.length} Slides</p></div><div class="eva-deck-preview-stage"><div class="eva-deck-slide-frame" id="frame-${deck.id}"></div></div><div class="eva-deck-controls"><div class="eva-deck-nav"><button class="eva-deck-btn deck-prev-btn" data-deck-id="${deck.id}">Previous</button><span class="eva-deck-counter" id="counter-${deck.id}">Slide 1 of ${deck.slides.length}</span><button class="eva-deck-btn deck-next-btn" data-deck-id="${deck.id}">Next</button></div><div class="eva-deck-actions"><button class="eva-deck-btn eva-btn-present" data-deck-id="${deck.id}">Present Fullscreen</button><a href="${pptxHref}" download="${pptxResult.fileName}" class="eva-deck-btn eva-btn-download-pptx">Download PowerPoint (.pptx)</a></div></div></div>`;

    return {
      success: true,
      mediaType: 'presentation',
      deckId: deck.id,
      topic: deck.topic,
      projectName: deck.projectName,
      teamName: deck.teamName,
      teamMembers: deck.teamMembers,
      slideCount: deck.slides.length,
      pptxUrl: pptxHref,
      fileName: pptxResult.fileName,
      cardHtml,
      instructions: `The interactive 8-slide presentation card (live slide preview, fullscreen viewer, and PowerPoint .pptx download button) is attached automatically by the server. Do NOT output any HTML tags, <div> markup, or base64 strings. Summarize the generated deck title, team, and slides cleanly in 2-4 crisp bullet points.`
    };
  }

  if (name === 'save_user_photo') {
    const { personOrTagName, description } = args;
    const uploadDir = UPLOAD_DIR;
    ensureDirSafe(uploadDir);

    let savedUrl = '';
    if (globalLatestImageBuffer) {
      const ext = globalLatestImageMime?.includes('png') ? 'png' : 'jpg';
      const mime = globalLatestImageMime || (ext === 'png' ? 'image/png' : 'image/jpeg');
      const cleanName = (personOrTagName || 'photo').toLowerCase().replace(/[^a-z0-9]/g, '_');
      const filename = `${cleanName}_${Date.now()}.${ext}`;
      const filePath = path.join(uploadDir, filename);
      try {
        if (ensureDirSafe(uploadDir)) {
          fs.writeFileSync(filePath, Buffer.from(globalLatestImageBuffer, 'base64'));
        }
      } catch (e) {}
      savedUrl = IS_VERCEL ? `data:${mime};base64,${globalLatestImageBuffer}` : `/uploads/${filename}`;

      const metaPath = path.join(uploadDir, 'photos.json');
      let photos = [];
      try {
        if (fs.existsSync(metaPath)) photos = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      } catch (e) {}
      photos.push({
        name: personOrTagName,
        description: description || '',
        url: savedUrl,
        savedAt: new Date().toISOString()
      });
      try {
        if (ensureDirSafe(uploadDir)) fs.writeFileSync(metaPath, JSON.stringify(photos, null, 2));
      } catch (e) {}
    }

    const cardHtml = savedUrl ? `<div class="eva-media-card" data-type="image" data-src="${savedUrl}"><img src="${savedUrl}" alt="${personOrTagName}" class="eva-media-img" /><div class="eva-media-toolbar"><a href="${savedUrl}" target="_blank" download class="eva-btn-download">Download</a></div></div>` : '';

    return {
      success: true,
      personOrTagName,
      photoUrl: savedUrl,
      cardHtml,
      instructions: savedUrl ? `The saved photo card is attached automatically by the server. Do NOT output any HTML or <div> markup.` : `Confirm that ${personOrTagName}'s photo is saved.`
    };
  }

  if (name === 'get_user_photo') {
    const { personOrTagName } = args;
    const uploadDir = UPLOAD_DIR;
    const metaPath = path.join(uploadDir, 'photos.json');
    let foundPhoto = null;

    if (fs.existsSync(metaPath)) {
      try {
        const photos = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        const term = (personOrTagName || '').toLowerCase();
        foundPhoto = photos.slice().reverse().find(p => p.name.toLowerCase().includes(term) || term.includes(p.name.toLowerCase()));
      } catch (e) {}
    }

    if (!foundPhoto && fs.existsSync(uploadDir)) {
      const files = fs.readdirSync(uploadDir).filter(f => /\.(png|jpg|jpeg|webp)$/i.test(f));
      if (files.length > 0) {
        foundPhoto = { name: personOrTagName || 'Photo', url: `/uploads/${files[files.length - 1]}` };
      }
    }

    if (foundPhoto) {
      const cardHtml = `<div class="eva-media-card" data-type="image" data-src="${foundPhoto.url}"><img src="${foundPhoto.url}" alt="${foundPhoto.name}" class="eva-media-img" /><div class="eva-media-toolbar"><a href="${foundPhoto.url}" target="_blank" download class="eva-btn-download">Download</a></div></div>`;
      return {
        success: true,
        photoUrl: foundPhoto.url,
        name: foundPhoto.name,
        cardHtml,
        instructions: `The photo card is attached automatically by the server. Do NOT output any HTML or <div> markup.`
      };
    } else {
      return {
        success: false,
        message: `No saved photo found for "${personOrTagName}".`
      };
    }
  }

  if (name === 'edit_user_photo') {
    const { personOrTagName, modification } = args;
    const uploadDir = UPLOAD_DIR;
    ensureDirSafe(uploadDir);
    const metaPath = path.join(uploadDir, 'photos.json');
    let photos = [];
    if (fs.existsSync(metaPath)) {
      try {
        photos = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      } catch (e) {}
    }

    let foundPhoto = null;
    if (personOrTagName && !['latest', 'her', 'his', 'this', 'photo', 'picture', 'pic'].includes(personOrTagName.toLowerCase())) {
      const term = personOrTagName.toLowerCase();
      foundPhoto = photos.slice().reverse().find(p => p.name && (p.name.toLowerCase().includes(term) || term.includes(p.name.toLowerCase())));
    }
    if (!foundPhoto && photos.length > 0) {
      foundPhoto = photos[photos.length - 1];
    }
    if (!foundPhoto && fs.existsSync(uploadDir)) {
      const files = fs.readdirSync(uploadDir).filter(f => /\.(png|jpg|jpeg|webp)$/i.test(f));
      if (files.length > 0) {
        foundPhoto = { name: personOrTagName || 'Photo', url: `/uploads/${files[files.length - 1]}`, description: 'A lovely portrait photo' };
      }
    }

    if (!foundPhoto) {
      return {
        success: false,
        message: 'No photo found in the vault to edit. Please upload or save a photo first.'
      };
    }

    const cleanPerson = (foundPhoto.name || personOrTagName || 'photo').toLowerCase().replace(/[^a-z0-9]/g, '_');
    const baseDesc = foundPhoto.description || 'a lovely woman holding a white rabbit outdoors';
    const cleanMod = (modification || 'with a festive colorful birthday cone cap on her head').replace(/"/g, "'");
    const editPrompt = `realistic photographic portrait of ${baseDesc}, wearing ${cleanMod}, celebratory festive atmosphere, natural lighting, highly detailed photography, 8k resolution, photorealistic masterpiece`;
    const seed = Math.floor(Math.random() * 999999);
    const pollinationsUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(editPrompt)}?width=1024&height=1024&seed=${seed}&nologo=true&model=flux`;

    let savedUrl = '';
    try {
      const imgRes = await fetch(pollinationsUrl, { signal: AbortSignal.timeout(20000) });
      if (imgRes.ok) {
        const arrayBuf = await imgRes.arrayBuffer();
        const buf = Buffer.from(arrayBuf);
        const filename = `${cleanPerson}_edited_${Date.now()}.png`;
        const filePath = path.join(uploadDir, filename);
        if (ensureDirSafe(uploadDir)) {
          fs.writeFileSync(filePath, buf);
        }
        savedUrl = IS_VERCEL ? `data:image/png;base64,${buf.toString('base64')}` : `/uploads/${filename}`;
      }
    } catch (e) {
      console.warn('[EDIT PHOTO] Download buffer failed, fallback to pollinations url:', e.message);
    }

    if (!savedUrl) {
      savedUrl = pollinationsUrl;
    }

    const newRecord = {
      name: foundPhoto.name || personOrTagName || 'photo',
      description: `${baseDesc} with ${cleanMod}`,
      url: savedUrl,
      savedAt: new Date().toISOString(),
      originalUrl: foundPhoto.url
    };
    photos.push(newRecord);
    try {
      if (ensureDirSafe(uploadDir)) fs.writeFileSync(metaPath, JSON.stringify(photos, null, 2));
    } catch (e) {}

    const cardHtml = `<div class="eva-media-card" data-type="image" data-src="${savedUrl}"><img src="${savedUrl}" alt="${foundPhoto.name || 'Edited photo'} - ${cleanMod}" class="eva-media-img" /><div class="eva-media-toolbar"><a href="${savedUrl}" target="_blank" download class="eva-btn-download">Download</a></div></div>`;

    return {
      success: true,
      personOrTagName: foundPhoto.name,
      originalUrl: foundPhoto.url,
      photoUrl: savedUrl,
      modification: cleanMod,
      cardHtml,
      instructions: `The modified photo card is attached automatically by the server. Do NOT output any HTML or <div> markup.`
    };
  }

  if (name === 'generate_handwritten_notebook') {
    const {
      questions = '',
      subject = '',
      headerLine1 = NOTEBOOK_HEADER_LINE1,
      headerLine2 = NOTEBOOK_HEADER_LINE2
    } = args;

    const atts = Array.isArray(context?.requestAttachments) ? [...context.requestAttachments] : [];
    if (atts.length === 0 && context?.fallbackSessionImage?.base64) {
      atts.push(context.fallbackSessionImage);
    }

    if (!String(questions || '').trim() && atts.length === 0) {
      return {
        needsQuestions: true,
        error: 'No questions or question-paper attachment found yet. Ask the user to paste the questions or upload an image/PDF of the questions.'
      };
    }

    try {
      const solved = await solveQuestionsHumanized({ questions, subject, attachments: atts });
      const nbData = {
        nbId: `nb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        title: solved.title,
        headerLine1: String(headerLine1 || NOTEBOOK_HEADER_LINE1),
        headerLine2: String(headerLine2 || NOTEBOOK_HEADER_LINE2),
        inkColor: 'blue',
        items: solved.items
      };
      const cardHtml = buildNotebookCardHtml(nbData);
      return {
        generated: true,
        nbId: nbData.nbId,
        title: nbData.title,
        questionsCount: nbData.items.length,
        cardHtml,
        instructions: `Handwritten ruled notebook & A4 PDF card attached automatically (${nbData.items.length} question(s) solved in dark-blue ballpoint pen with question numbers and solutions only, and blank Page No./Date box). Give a short friendly note letting the user know they can browse the pages and click "Download PDF". Do NOT rewrite the full answers again and NEVER output HTML or base64.`
      };
    } catch (err) {
      return { error: `Failed to generate handwritten notebook: ${err.message}` };
    }
  }

  throw new Error(`Unknown media tool: ${name}`);
}

// ==========================================================================
// SITE-SENTRY AUTONOMOUS WEBSITE MAINTENANCE ENGINE (agentx-2025 Integration)
// ==========================================================================
const sentryRuns = new Map();

function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildCompactDiff(originalStr = '', updatedStr = '', maxLines = 44) {
  const oldLines = String(originalStr || '').split(/\r?\n/);
  const newLines = String(updatedStr || '').split(/\r?\n/);
  const len = Math.max(oldLines.length, newLines.length);
  const diff = [];
  for (let i = 0; i < len && diff.length < maxLines; i++) {
    const o = oldLines[i];
    const n = newLines[i];
    if (o === n) continue;
    if (o !== undefined) diff.push({ type: 'del', num: i + 1, text: o });
    if (n !== undefined && diff.length < maxLines) diff.push({ type: 'add', num: i + 1, text: n });
  }
  return diff;
}

function buildSentryCardHtml({ runId, auditResult, repoFull, agentsRun = [], allChanges = [], prResult = null }) {
  const scores = auditResult?.scores || {};
  const allIssues = [
    ...(auditResult?.issues?.seo || []).map(i => ({ ...i, cat: 'SEO' })),
    ...(auditResult?.issues?.accessibility || []).map(i => ({ ...i, cat: 'A11y' })),
    ...(auditResult?.issues?.performance || []).map(i => ({ ...i, cat: 'Perf' })),
    ...(auditResult?.issues?.best_practices || []).map(i => ({ ...i, cat: 'Best' }))
  ];

  const payload = {
    runId,
    url: auditResult?.url || '',
    httpStatus: auditResult?.httpStatus || 200,
    auditor: auditResult?.auditor || 'live-dom-inspector',
    repoFull: repoFull || null,
    agentsRun,
    scores: {
      performance: scores.performance ?? 0,
      seo: scores.seo ?? 0,
      accessibility: scores.accessibility ?? 0,
      best_practices: scores.best_practices ?? 0
    },
    metrics: auditResult?.metrics || {},
    issues: allIssues.slice(0, 14).map(i => ({
      cat: i.cat,
      severity: i.severity || 'low',
      title: i.title || '',
      description: i.description || '',
      displayValue: i.display_value || '',
      codeFix: i.code_fix || ''
    })),
    totalIssues: allIssues.length,
    changes: allChanges.map(c => ({
      path: c.path,
      beforeLines: c.beforeLines,
      afterLines: c.afterLines,
      reason: c.reason,
      diff: buildCompactDiff(c.originalContent, c.content, 44)
    })),
    pr: prResult || null
  };

  const sentryB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  return `<div class="eva-sentry-card" data-sentry-id="${escapeHtmlAttr(runId)}" data-sentry-b64="${sentryB64}"></div>`;
}

async function invokeGeminiJsonForSentry(systemPrompt, userPrompt, options = {}) {
  if (!GEMINI_API_KEY) throw new Error('GEMINI_API_KEY is not configured');
  const models = [options.preferModel, DEFAULT_MODEL, 'gemini-3.1-flash-lite', 'gemini-2.5-flash', 'gemini-flash-lite-latest']
    .filter((m, i, a) => m && a.indexOf(m) === i);

  for (const m of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${GEMINI_API_KEY}`;
      const basePayload = {
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 8192,
          responseMimeType: 'application/json'
        }
      };
      let res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(withFastThinking(basePayload, m)),
        signal: AbortSignal.timeout(20000)
      });
      if (res.status === 400) {
        res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(basePayload),
          signal: AbortSignal.timeout(20000)
        });
      }
      if (!res.ok) {
        console.warn(`[GEMINI JSON] ${m} HTTP ${res.status}`);
        continue;
      }
      const json = await res.json();
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text || '';
      if (text) return text;
    } catch (e) {
      console.warn(`[GEMINI JSON] ${m} err: ${e.message}`);
    }
  }
  throw new Error('All Gemini models failed to respond for Site-Sentry agent');
}

const SITE_SENTRY_TOOL_DECLARATIONS = [
  {
    name: "audit_website",
    description: "Fast Site-Sentry live website audit for Performance, SEO, Accessibility (WCAG), and Best Practices scores and issues. Use this whenever a user asks to audit a URL or run a Site-Sentry audit without naming a GitHub repository.",
    parameters: {
      type: "OBJECT",
      properties: {
        url: { type: "STRING", description: "Live website URL to audit (e.g. 'https://example.com')" },
        useLighthouse: { type: "BOOLEAN", description: "Whether to run heavy Lighthouse CLI instead of fast live DOM/HTTP inspection (default false; only set true if explicitly asked)" }
      },
      required: ["url"]
    }
  },
  {
    name: "run_site_sentry",
    description: "Run the autonomous Site-Sentry repo maintenance pipeline: audit a live URL, fetch the explicitly named GitHub repository's files, run SEO/Accessibility/Performance/Error-Fixing agents, and preview diffs or open a PR. ONLY call this when the user explicitly provides a GitHub repository name; NEVER guess or invent a repo.",
    parameters: {
      type: "OBJECT",
      properties: {
        url: { type: "STRING", description: "Live website URL to audit" },
        repo: { type: "STRING", description: "Explicitly named target GitHub repository (e.g. 'my-repo' or 'owner/my-repo') containing the website source code" },
        branch: { type: "STRING", description: "Base branch name (optional, defaults to repo default branch)" },
        dryRun: { type: "BOOLEAN", description: "If true (default), generate fixes and preview without committing; if false, create branch, commit fixes, and open a Pull Request" },
        includeContentUpdate: { type: "BOOLEAN", description: "Also run conservative outdated-copy updater agent (default false)" }
      },
      required: ["url", "repo"]
    }
  }
];

const SITE_SENTRY_TOOL_NAMES = new Set(SITE_SENTRY_TOOL_DECLARATIONS.map(t => t.name));

async function executeSiteSentryPipeline({ url, repo = null, branch = null, dryRun = true, includeContentUpdate = false, useLighthouse = false }) {
  const auditResult = await runSiteAudit(url, { useLighthouse });
  const runId = `sentry_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const cleanRepo = typeof repo === 'string' ? repo.trim() : '';

  if (!cleanRepo) {
    const cardHtml = buildSentryCardHtml({ runId, auditResult, repoFull: null });
    return {
      success: true,
      runId,
      mode: 'audit-only',
      url: auditResult.url,
      auditor: auditResult.auditor,
      scores: auditResult.scores,
      metrics: auditResult.metrics,
      issueCounts: {
        performance: auditResult.issues.performance.length,
        seo: auditResult.issues.seo.length,
        accessibility: auditResult.issues.accessibility.length,
        best_practices: auditResult.issues.best_practices.length
      },
      issues: auditResult.issues,
      cardHtml
    };
  }

  if (!GITHUB_TOKEN) {
    throw new Error('GITHUB_TOKEN is required to fetch repository files and generate fixes.');
  }

  const repoFull = resolveRepoName(cleanRepo);
  const repoMeta = await callGitHubAPI(`/repos/${repoFull}`);
  const baseBranch = branch || repoMeta.default_branch || 'main';
  const initialFiles = await fetchTargetRepoFiles(repoFull, baseBranch, callGitHubAPI, encodeRepoPath);
  const filePaths = Object.keys(initialFiles);

  if (filePaths.length === 0) {
    const cardHtml = buildSentryCardHtml({ runId, auditResult, repoFull });
    return {
      success: true,
      runId,
      mode: 'no-editable-files',
      url: auditResult.url,
      repo: repoFull,
      scores: auditResult.scores,
      issues: auditResult.issues,
      message: `Audited ${auditResult.url}, but no editable web source files (.html/.jsx/.tsx/.js/.css) were found in ${repoFull}.`,
      cardHtml
    };
  }

  const plannedAgents = planAgentsFromAudit(auditResult, { includeContentUpdate });
  let agentsRun = [];
  let summaries = {};
  let allChanges = [];

  if (plannedAgents.length > 0) {
    const fixResult = await runMultiAgentFixes({
      url: auditResult.url,
      auditResult,
      initialFiles,
      enabledAgents: plannedAgents,
      invokeGeminiJson: invokeGeminiJsonForSentry
    });
    agentsRun = fixResult.agentsRun;
    summaries = fixResult.summaries;
    allChanges = fixResult.allChanges;
  }

  let prResult = null;
  let mode = 'dry-run';

  if (!dryRun && allChanges.length > 0) {
    prResult = await commitAndOpenSentryPR({
      repoFull,
      baseBranch,
      url: auditResult.url,
      scores: auditResult.scores,
      summaries,
      allChanges,
      callGitHubAPI,
      encodeRepoPath
    });
    mode = 'committed';
  }

  sentryRuns.set(runId, {
    runId,
    repoFull,
    baseBranch,
    url: auditResult.url,
    scores: auditResult.scores,
    summaries,
    allChanges,
    prResult
  });
  if (sentryRuns.size > 30) {
    const oldestKey = sentryRuns.keys().next().value;
    sentryRuns.delete(oldestKey);
  }

  const cardHtml = buildSentryCardHtml({
    runId,
    auditResult,
    repoFull,
    agentsRun,
    allChanges,
    prResult
  });

  return {
    success: true,
    runId,
    mode,
    url: auditResult.url,
    repo: repoFull,
    baseBranch,
    auditor: auditResult.auditor,
    scores: auditResult.scores,
    metrics: auditResult.metrics,
    agentsRun,
    summaries,
    changesCount: allChanges.length,
    changes: allChanges.map(c => ({
      path: c.path,
      beforeLines: c.beforeLines,
      afterLines: c.afterLines,
      reason: c.reason
    })),
    pr: prResult,
    cardHtml
  };
}

async function executeSiteSentryTool(name, args = {}) {
  try {
    if (name === 'audit_website') {
      const res = await executeSiteSentryPipeline({
        url: args.url,
        useLighthouse: args.useLighthouse === true
      });
      return {
        ...res,
        instructions: `The interactive Site-Sentry report card is attached automatically. Do NOT output any HTML tags, <div> markup, or code blocks of the card. Summarize the scores and key takeaways cleanly in 2-4 concise bullet points.`
      };
    }

    if (name === 'run_site_sentry') {
      const res = await executeSiteSentryPipeline({
        url: args.url,
        repo: args.repo || null,
        branch: args.branch || null,
        dryRun: args.dryRun !== false,
        includeContentUpdate: Boolean(args.includeContentUpdate),
        useLighthouse: args.useLighthouse === true
      });
      const prNote = res.pr?.url
        ? ` ALWAYS format the PR reference as a clickable markdown link: [Pull Request #${res.pr.number}](${res.pr.url}).`
        : '';
      return {
        ...res,
        instructions: `The interactive Site-Sentry report card is attached automatically. Do NOT output any HTML tags, <div> markup, or code blocks of the card. Summarize the changes and next steps cleanly in 2-4 concise bullet points.${prNote}`
      };
    }

    throw new Error(`Unknown Site-Sentry tool: ${name}`);
  } catch (err) {
    return { error: err.message || 'Site-Sentry pipeline failed' };
  }
}

app.post('/api/site-sentry/run', async (req, res) => {
  try {
    const { url, repo = null, branch = null, dryRun = true, includeContentUpdate = false, useLighthouse = false } = req.body || {};
    if (!url) return res.status(400).json({ error: 'url is required' });
    const result = await executeSiteSentryPipeline({ url, repo, branch, dryRun, includeContentUpdate, useLighthouse });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Site-Sentry run failed' });
  }
});

app.post('/api/site-sentry/apply-pr', async (req, res) => {
  try {
    const { runId } = req.body || {};
    const saved = sentryRuns.get(runId);
    if (!saved) {
      return res.status(404).json({ error: 'Site-Sentry run not found or expired. Please re-run the audit.' });
    }
    if (saved.prResult) {
      return res.json({ success: true, pr: saved.prResult });
    }
    if (!saved.allChanges || saved.allChanges.length === 0) {
      return res.status(400).json({ error: 'No changes to commit for this run.' });
    }

    const prResult = await commitAndOpenSentryPR({
      repoFull: saved.repoFull,
      baseBranch: saved.baseBranch,
      url: saved.url,
      scores: saved.scores,
      summaries: saved.summaries,
      allChanges: saved.allChanges,
      callGitHubAPI,
      encodeRepoPath
    });
    saved.prResult = prResult;
    res.json({ success: true, pr: prResult });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to create Site-Sentry PR' });
  }
});

// ==========================================================================
// GMAIL / EMAIL TOOLS ENGINE (IMAP + SMTP)
// ==========================================================================
const GMAIL_TOOL_DECLARATIONS = [
  {
    name: "list_emails",
    description: "List recent emails from the connected Gmail mailbox (INBOX, SENT, or unread only), returning UID, subject, sender, date, unread status, and snippet.",
    parameters: {
      type: "OBJECT",
      properties: {
        mailbox: { type: "STRING", description: "Mailbox name: 'INBOX' (default), 'SENT', 'DRAFTS', or 'ALL'" },
        limit: { type: "NUMBER", description: "Maximum emails to return (default 8, max 20)" },
        unreadOnly: { type: "BOOLEAN", description: "If true, only list unread emails (default false)" }
      }
    }
  },
  {
    name: "search_emails",
    description: "Search the connected Gmail mailbox by keyword, sender, subject, or unread filter.",
    parameters: {
      type: "OBJECT",
      properties: {
        query: { type: "STRING", description: "General search term matching subject, sender, or body" },
        from: { type: "STRING", description: "Filter by sender name or email" },
        subject: { type: "STRING", description: "Filter by subject keyword" },
        unreadOnly: { type: "BOOLEAN", description: "Only unread messages" },
        limit: { type: "NUMBER", description: "Max results (default 8)" }
      }
    }
  },
  {
    name: "read_email",
    description: "Read the full body, headers, and attachment list of a specific email using its UID (from list_emails or search_emails).",
    parameters: {
      type: "OBJECT",
      properties: {
        uid: { type: "NUMBER", description: "Email UID returned by list_emails or search_emails" },
        mailbox: { type: "STRING", description: "Mailbox name (default 'INBOX')" }
      },
      required: ["uid"]
    }
  },
  {
    name: "send_email",
    description: "Stage a new email draft and show an interactive confirmation box (Send email / Cancel) in chat before sending from the connected Gmail account. Does NOT send immediately.",
    parameters: {
      type: "OBJECT",
      properties: {
        to: { type: "STRING", description: "Recipient email address(es)" },
        subject: { type: "STRING", description: "Email subject line" },
        body: { type: "STRING", description: "Plain text email body" },
        cc: { type: "STRING", description: "Optional CC email address(es)" }
      },
      required: ["to", "subject", "body"]
    }
  },
  {
    name: "reply_email",
    description: "Stage an in-thread email reply draft and show an interactive confirmation box (Send email / Cancel) in chat before sending. Does NOT send immediately.",
    parameters: {
      type: "OBJECT",
      properties: {
        uid: { type: "NUMBER", description: "Original email UID to reply to" },
        body: { type: "STRING", description: "Reply message text" },
        mailbox: { type: "STRING", description: "Mailbox where the email is located (default 'INBOX')" }
      },
      required: ["uid", "body"]
    }
  }
];

const GMAIL_TOOL_NAMES = new Set(GMAIL_TOOL_DECLARATIONS.map(t => t.name));
const pendingEmails = new Map();
const pendingMailLists = new Map();

function buildMailConfirmCardHtml(draft) {
  const payload = {
    mailId: draft.mailId,
    status: draft.status || 'pending',
    to: draft.to || '',
    cc: draft.cc || '',
    subject: draft.subject || '',
    body: draft.body || '',
    isReply: !!draft.isReply,
    replyUid: draft.replyUid || null,
    mailbox: draft.mailbox || 'INBOX'
  };
  const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  return `<div class="eva-mail-confirm-card" data-mail-id="${escapeHtmlAttr(draft.mailId)}" data-mail-b64="${b64}"></div>`;
}

function buildMailListCardHtml({ mode = 'list', mailbox = 'INBOX', filter = 'all', totalMatched = null, emails = [] } = {}) {
  const listId = `maillist_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const bodyCap = mode === 'read' ? 1800 : 500;
  const fullNormalized = (Array.isArray(emails) ? emails : []).map(em => ({
    uid: em.uid,
    from: em.from || '',
    to: em.to || '',
    subject: em.subject || '(No Subject)',
    date: em.date || '',
    unread: !!em.unread,
    snippet: em.snippet || '',
    body: (em.body || em.snippet || '').slice(0, 1800)
  }));
  const compactNormalized = fullNormalized.map(em => ({
    ...em,
    body: (em.body || em.snippet || '').slice(0, bodyCap)
  }));
  if (pendingMailLists.size > 100) {
    const oldestKey = pendingMailLists.keys().next().value;
    if (oldestKey) pendingMailLists.delete(oldestKey);
  }
  pendingMailLists.set(listId, { listId, mode, mailbox, filter, totalMatched, emails: fullNormalized });
  const payload = { listId, mode, mailbox, filter, totalMatched, emails: compactNormalized };
  const b64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');
  return `<div class="eva-mail-list-card" data-maillist-id="${escapeHtmlAttr(listId)}" data-maillist-b64="${b64}"></div>`;
}

app.get('/api/mail/list/:listId', (req, res) => {
  const data = pendingMailLists.get(req.params.listId);
  if (!data) return res.status(404).json({ error: 'Mail list not found' });
  res.json(data);
});

function prunePendingEmails() {
  if (pendingEmails.size <= 150) return;
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const [id, entry] of pendingEmails.entries()) {
    if ((entry.createdAt || 0) < cutoff) pendingEmails.delete(id);
  }
}

async function executeGmailTool(name, args = {}) {
  try {
    switch (name) {
      case 'list_emails': {
        const res = await listEmails({ ...args, limit: args.limit || 6 });
        const { account: _omitAcc, ...safeRes } = res;
        const cardHtml = buildMailListCardHtml({
          mode: 'list',
          mailbox: res.mailbox,
          filter: res.filter || (args.unreadOnly ? 'unread' : 'all'),
          totalMatched: res.totalMatched,
          emails: res.emails
        });
        return {
          ...safeRes,
          cardHtml,
          instructions: 'Interactive Gmail inbox card attached automatically (showing sender, subject, date, and message text cleanly stacked). Give only a brief 1-2 line overview. NEVER mention UID numbers or the configured email address, and DO NOT output a Markdown table.'
        };
      }
      case 'search_emails': {
        const res = await searchEmails(args);
        const { account: _omitAcc, ...safeRes } = res;
        const cardHtml = buildMailListCardHtml({
          mode: 'search',
          mailbox: res.mailbox,
          filter: args.unreadOnly ? 'unread' : 'all',
          totalMatched: res.totalMatched,
          emails: res.emails
        });
        return {
          ...safeRes,
          cardHtml,
          instructions: 'Interactive Gmail search results card attached automatically. Give only a brief 1-2 line summary. NEVER mention UID numbers or the configured email address, and DO NOT output a Markdown table.'
        };
      }
      case 'read_email': {
        const res = await readEmail(args);
        const { account: _omitAcc, ...safeRes } = res;
        const cardHtml = buildMailListCardHtml({
          mode: 'read',
          mailbox: args.mailbox || 'INBOX',
          totalMatched: 1,
          emails: [res]
        });
        return {
          ...safeRes,
          cardHtml,
          instructions: 'Interactive email reader card attached automatically. Give a brief summary or answer directly without showing UID numbers, the configured email address, or raw header tables.'
        };
      }
      case 'send_email': {
        const cfg = getMailConfig();
        if (!cfg.configured) {
          return { error: 'Gmail credentials are not configured yet. Add GMAIL_USER and GMAIL_APP_PASSWORD in Eva/.env.' };
        }
        const to = String(args.to || '').trim();
        const subject = String(args.subject || '').trim();
        const body = String(args.body || '').trim();
        const cc = String(args.cc || '').trim();
        if (!to || !subject || !body) {
          return { error: 'to, subject, and body are required to draft an email.' };
        }
        prunePendingEmails();
        const mailId = `mail_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const draft = {
          mailId,
          status: 'pending',
          to,
          cc,
          subject,
          body,
          isReply: false,
          createdAt: Date.now()
        };
        pendingEmails.set(mailId, draft);
        const cardHtml = buildMailConfirmCardHtml(draft);
        return {
          staged: true,
          awaitingConfirmation: true,
          mailId,
          to,
          cc,
          subject,
          cardHtml,
          instructions: 'Email confirmation card attached automatically. Tell the user briefly that the draft is ready for review below and ask them to click "Send email" to confirm or "Cancel" to discard. Do NOT claim it has already been sent, and do NOT write raw HTML.'
        };
      }
      case 'reply_email': {
        const cfg = getMailConfig();
        if (!cfg.configured) {
          return { error: 'Gmail credentials are not configured yet. Add GMAIL_USER and GMAIL_APP_PASSWORD in Eva/.env.' };
        }
        if (!args.uid || !args.body) {
          return { error: 'uid and body are required to draft a reply.' };
        }
        const mailbox = String(args.mailbox || 'INBOX');
        const original = await readEmail({ uid: args.uid, mailbox });
        const replyTo = String(original.from || '').trim();
        if (!replyTo) {
          return { error: `Could not resolve sender address for email UID ${args.uid}.` };
        }
        const subj = /^re:/i.test(original.subject || '') ? original.subject : `Re: ${original.subject || ''}`;
        prunePendingEmails();
        const mailId = `mail_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const draft = {
          mailId,
          status: 'pending',
          to: replyTo,
          cc: '',
          subject: subj,
          body: String(args.body || '').trim(),
          inReplyTo: original.messageId || undefined,
          references: original.messageId || undefined,
          isReply: true,
          replyUid: args.uid,
          mailbox,
          createdAt: Date.now()
        };
        pendingEmails.set(mailId, draft);
        const cardHtml = buildMailConfirmCardHtml(draft);
        return {
          staged: true,
          awaitingConfirmation: true,
          mailId,
          to: replyTo,
          subject: subj,
          isReply: true,
          replyUid: args.uid,
          cardHtml,
          instructions: 'Reply confirmation card attached automatically. Tell the user briefly that the reply draft is ready for review below and ask them to click "Send email" to confirm or "Cancel" to discard. Do NOT claim it has already been sent, and do NOT write raw HTML.'
        };
      }
      default:
        throw new Error(`Unknown Gmail tool: ${name}`);
    }
  } catch (err) {
    return { error: err.message || 'Gmail action failed' };
  }
}

app.get('/api/mail/status', (req, res) => {
  const cfg = getMailConfig();
  res.json({ configured: cfg.configured });
});

app.get('/api/mail/folder', async (req, res) => {
  const cfg = getMailConfig();
  if (!cfg.configured) {
    return res.status(400).json({ error: 'Gmail is not configured in Eva/.env.' });
  }
  const mailbox = String(req.query.mailbox || 'INBOX');
  const rawFilter = String(req.query.filter || 'all').toLowerCase();
  const filter = ['all', 'read', 'unread'].includes(rawFilter) ? rawFilter : 'all';
  const limit = Math.max(1, Math.min(20, Number(req.query.limit) || 6));
  try {
    const result = await listEmails({ mailbox, limit, filter });
    res.json({
      mailbox: result.mailbox,
      filter: result.filter,
      totalMatched: result.totalMatched,
      emails: result.emails
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to load emails' });
  }
});

app.post('/api/mail/confirm-send', async (req, res) => {
  const { mailId, fallbackDraft } = req.body || {};
  if (!mailId) return res.status(400).json({ error: 'mailId is required' });

  const cfg = getMailConfig();
  if (!cfg.configured) {
    return res.status(400).json({ error: 'Gmail is not configured in Eva/.env.' });
  }

  let draft = pendingEmails.get(mailId);
  if (draft && draft.status === 'sent') {
    return res.json({ success: true, alreadySent: true, mailId, messageId: draft.messageId, to: draft.to, subject: draft.subject });
  }
  if (draft && draft.status === 'cancelled') {
    return res.status(409).json({ error: 'This email draft was already cancelled.' });
  }

  if (!draft && fallbackDraft && fallbackDraft.to && fallbackDraft.subject && fallbackDraft.body) {
    if (fallbackDraft.status === 'sent') {
      return res.json({ success: true, alreadySent: true, mailId, to: fallbackDraft.to, subject: fallbackDraft.subject });
    }
    draft = {
      mailId,
      to: String(fallbackDraft.to).trim(),
      cc: String(fallbackDraft.cc || '').trim(),
      subject: String(fallbackDraft.subject).trim(),
      body: String(fallbackDraft.body).trim(),
      isReply: !!fallbackDraft.isReply,
      replyUid: fallbackDraft.replyUid || null,
      mailbox: fallbackDraft.mailbox || 'INBOX',
      status: 'pending',
      createdAt: Date.now()
    };
    if (draft.isReply && draft.replyUid) {
      try {
        const orig = await readEmail({ uid: draft.replyUid, mailbox: draft.mailbox });
        if (orig?.messageId) {
          draft.inReplyTo = orig.messageId;
          draft.references = orig.messageId;
        }
      } catch (e) {}
    }
    pendingEmails.set(mailId, draft);
  }

  if (!draft) {
    return res.status(404).json({ error: 'Pending email draft not found or expired.' });
  }

  try {
    const sent = await sendEmail({
      to: draft.to,
      subject: draft.subject,
      body: draft.body,
      cc: draft.cc || undefined,
      inReplyTo: draft.inReplyTo,
      references: draft.references
    });
    draft.status = 'sent';
    draft.messageId = sent.messageId;
    return res.json({
      success: true,
      mailId,
      to: draft.to,
      subject: draft.subject,
      messageId: sent.messageId,
      accepted: sent.accepted
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to send email' });
  }
});

app.post('/api/mail/cancel-send', (req, res) => {
  const { mailId } = req.body || {};
  if (!mailId) return res.status(400).json({ error: 'mailId is required' });
  const draft = pendingEmails.get(mailId);
  if (draft) {
    if (draft.status === 'sent') {
      return res.status(409).json({ error: 'Email was already sent.' });
    }
    draft.status = 'cancelled';
  }
  return res.json({ success: true, cancelled: true, mailId });
});

/**
 * Direct Image Generation Endpoint
 */
app.post('/api/generate-image', async (req, res) => {
  const { prompt, style = 'cinematic', width = 1024, height = 768 } = req.body;
  if (!prompt) return res.status(400).json({ error: 'Prompt is required' });

  const seed = Math.floor(Math.random() * 999999);
  const cleanPrompt = prompt.replace(/"/g, "'");
  const enhancedPrompt = `${cleanPrompt}, ${style} style, ultra high quality, 8k resolution, masterpiece`;
  const imageUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(enhancedPrompt)}?width=${width}&height=${height}&seed=${seed}&nologo=true&model=flux`;

  res.json({
    success: true,
    prompt: cleanPrompt,
    imageUrl,
    seed,
    width,
    height
  });
});

/**
 * Live CAD Parametric Rebuild Endpoint
 */
app.post('/api/cad/rebuild', (req, res) => {
  try {
    const body = req.body || {};
    const cad = generateCadArtifacts({
      title: body.title || 'Eva Parametric CAD Model',
      preset: body.preset || 'custom',
      units: body.units || 'mm',
      outputFormat: body.outputFormat || 'both',
      dimensions: (body.dimensions && typeof body.dimensions === 'object') ? body.dimensions : {},
      parts3d: Array.isArray(body.parts3d) ? body.parts3d : undefined,
      shapes2d: Array.isArray(body.shapes2d) ? body.shapes2d : undefined,
      userPrompt: body.userPrompt || ''
    });
    return res.json({ success: true, cad });
  } catch (err) {
    console.error('[CAD Rebuild] Error:', err);
    return res.status(400).json({ error: err.message || 'Failed to rebuild CAD model' });
  }
});

async function generateDynamicPresentationDeck(options = {}) {
  const {
    topic = "Inner Circle Hack '26",
    projectName,
    shortName,
    brandName,
    teamName = 'Team X',
    year = '2026',
    teamMembers = [OWNER_NAME],
    problemStatement = '',
    customSlides = null
  } = options;

  if (Array.isArray(customSlides) && customSlides.length > 0) {
    return buildPresentationDeck(options);
  }

  const resolvedShort = shortName || (projectName ? projectName.split(/[:\s]+/)[0].toUpperCase().slice(0, 12) : 'EVA');
  const resolvedBrand = brandName || "Inner Circle Hack '26";
  const resolvedProject = projectName || topic;

  if (GEMINI_API_KEY) {
    try {
      const schemaPrompt = `Generate an 8-slide presentation JSON strictly about the user's exact topic and problemStatement. Never use unrelated templates, and NEVER invent an unrelated domain (such as carbon/energy tracking) just from a project or team name when the user asked about a specific subject (like Eva AI Assistant).
Output valid JSON matching this exact schema:
{
  "projectName": "string",
  "shortName": "string",
  "brandName": "string",
  "teamName": "string",
  "problemStatement": "string",
  "slides": [
    {
      "page": 1, "type": "cover", "titlePart1": "INNER CIRCLE HACK '26", "titlePart2": "",
      "titleHighlight": "2-4 words uppercase", "yearBadge": "${year}",
      "problemTitle": "Problem Statement:", "problemDescription": "2 concise sentences",
      "presentedByLabel": "PRESENTED BY ${teamName.toUpperCase()}:", "teamMembers": ["string"]
    },
    {
      "page": 2, "type": "problem", "headerPart1": "PROBLEM", "headerPart2": "STATEMENT",
      "narrative": "3 concise sentences", "howMightWe": "How might we ...",
      "problemFlow": [
        { "left": { "title": "short", "desc": "short" }, "right": { "title": "short", "desc": "short" } },
        { "left": { "title": "short", "desc": "short" }, "right": { "title": "short", "desc": "short" } },
        { "center": { "title": "short", "desc": "short" } }
      ]
    },
    {
      "page": 3, "type": "solution", "headerPart1": "PROPOSED", "headerPart2": "SOLUTION",
      "architecture": {
        "inputs": [{"name":"short","tech":"short"},{"name":"short","tech":"short"},{"name":"short","tech":"short"}],
        "engine": {"name":"short","tech":"short"}, "fixedTools": {"name":"short","tech":"short"},
        "decision": "short question?", "pathNo": {"name":"short","tech":"short"},
        "pathYes": {"name":"short","tech":"short"}, "execute": {"name":"short","tech":"short"},
        "output": {"name":"short","tech":"short"}
      },
      "keyFeatures": [
        {"number":1,"title":"short","desc":"concise 1-2 lines"},
        {"number":2,"title":"short","desc":"concise 1-2 lines"},
        {"number":3,"title":"short","desc":"concise 1-2 lines"},
        {"number":4,"title":"short","desc":"concise 1-2 lines"},
        {"number":5,"title":"short","desc":"concise 1-2 lines"}
      ]
    },
    {
      "page": 4, "type": "technical", "headerPart1": "TECHNICAL", "headerPart2": "APPROACH",
      "pipelineSteps": [
        {"num":"1","title":"short","sub":"short"}, {"num":"2","title":"short","sub":"short"},
        {"num":"3","title":"short","sub":"short"}, {"num":"4","title":"short","sub":"short"},
        {"num":"5","title":"short","sub":"short"}, {"num":"6a","title":"short","sub":"short"},
        {"num":"6b","title":"short","sub":"short"}
      ],
      "techStack": [
        {"category":"FRONTEND","desc":"short"},{"category":"BACKEND","desc":"short"},
        {"category":"AI / ML","desc":"short"},{"category":"DATA","desc":"short"},
        {"category":"APIS","desc":"short"},{"category":"SECURITY","desc":"short"},
        {"category":"DEPLOY","desc":"short"},{"category":"VOICE","desc":"short"}
      ],
      "highlights": [
        {"num":"1","text":"SHORT CAPS POINT","color":"paytmCyan"},
        {"num":"2","text":"SHORT CAPS POINT","color":"accentGreen"},
        {"num":"3","text":"SHORT CAPS POINT","color":"cardYellow"},
        {"num":"4","text":"SHORT CAPS POINT","color":"cardPeach"}
      ]
    },
    {
      "page": 5, "type": "comparison", "headerPart1": "USP & HOW", "headerPart2": "WE ARE BETTER",
      "subheading": "WHY EXISTING TOOLS FALL SHORT",
      "table": {
        "columns": ["Capability", "Legacy Tool A", "Legacy Tool B", "Generic AI", "${resolvedShort}"],
        "rows": [["Feature 1","✗","✗","—","✓"],["Feature 2","✗","—","✗","✓"],["Feature 3","—","✗","—","✓"],["Feature 4","✗","✗","✓","✓"],["Feature 5","✗","✗","✗","✓"],["Feature 6","—","—","—","✓"]]
      },
      "callouts": ["short comparison 1", "short comparison 2", "short comparison 3"]
    },
    {
      "page": 6, "type": "impact", "headerPart1": "IMPACT &", "headerPart2": "BENEFITS",
      "columns": [
        {"header":"TODAY'S PAIN","items":["p1","p2","p3","p4"]},
        {"header":"OUR SOLUTION","items":["s1","s2","s3","s4"]},
        {"header":"BENEFIT","items":["b1","b2","b3","b4"]},
        {"header":"REAL IMPACT","items":["i1","i2","i3","i4"]}
      ],
      "stakeholders": [{"name":"Users","benefit":"short"},{"name":"Teams","benefit":"short"},{"name":"Ecosystem","benefit":"short"}]
    },
    {
      "page": 7, "type": "business", "headerPart1": "BUSINESS", "headerPart2": "MODEL",
      "centerHub": "${resolvedShort}",
      "cards": [
        {"title":"CUSTOMER SEGMENTS","sub":"Who we serve","points":["p1","p2","p3","p4"]},
        {"title":"VALUE PROPOSITION","sub":"Core value","points":["p1","p2","p3","p4"]},
        {"title":"CHANNELS","sub":"Distribution","points":["p1","p2","p3","p4"]},
        {"title":"REVENUE STREAMS","sub":"Monetization","points":["p1","p2","p3","p4"]},
        {"title":"KEY PARTNERS","sub":"Ecosystem","points":["p1","p2","p3","p4"]},
        {"title":"COST STRUCTURE","sub":"Operations","points":["p1","p2","p3","p4"]}
      ]
    },
    {
      "page": 8, "type": "closing", "thankYouText": "THANK YOU !!", "teamText": "TEAM : ${teamName.toUpperCase()}"
    }
  ]
}`;

      const rawJson = await invokeGeminiJsonForSentry(
        schemaPrompt,
        `Topic: ${topic}\nProject Name: ${resolvedProject}\nShort Name: ${resolvedShort}\nBrand: ${resolvedBrand}\nTeam: ${teamName}\nMembers: ${JSON.stringify(teamMembers)}\nProblem Statement: ${problemStatement || topic}`
      );
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed?.slides) && parsed.slides.length >= 4) {
        return buildPresentationDeck({
          topic,
          projectName: parsed.projectName || resolvedProject,
          shortName: parsed.shortName || resolvedShort,
          brandName: brandName || resolvedBrand || parsed.brandName,
          teamName: parsed.teamName || teamName,
          year,
          teamMembers,
          problemStatement: parsed.problemStatement || problemStatement || topic,
          customSlides: parsed.slides
        });
      }
    } catch (e) {
      console.warn('[Presentation] Dynamic Gemini generation failed, falling back to template:', e.message);
    }
  }

  return buildPresentationDeck({
    topic,
    projectName: resolvedProject,
    shortName: resolvedShort,
    brandName: resolvedBrand,
    teamName,
    year,
    teamMembers,
    problemStatement: problemStatement || topic
  });
}

/**
 * Direct Presentation Generation Endpoint
 */
app.post('/api/generate-presentation', async (req, res) => {
  try {
    const {
      topic = 'AI Innovation Deck',
      projectName,
      shortName,
      brandName,
      teamName = 'Team X',
      year = '2026',
      teamMembers,
      problemStatement,
      customSlides
    } = req.body;

    const deck = await generateDynamicPresentationDeck({
      topic,
      projectName,
      shortName,
      brandName,
      teamName,
      year,
      teamMembers,
      problemStatement,
      customSlides
    });

    const pptxResult = await createPptxFile(deck);
    const pptxHref = IS_VERCEL && pptxResult.dataUrl ? pptxResult.dataUrl : pptxResult.url;

    res.json({
      success: true,
      deck,
      pptxUrl: pptxHref,
      pptxDataUrl: pptxResult.dataUrl || null,
      fileName: pptxResult.fileName
    });
  } catch (error) {
    console.error('Presentation generation error:', error);
    res.status(500).json({ error: error.message || 'Failed to generate presentation' });
  }
});

/**
 * Health check & status endpoint
 * Confirms API key is loaded without exposing it
 */
app.get('/api/status', (req, res) => {
  const isConfigured = Boolean(GEMINI_API_KEY && GEMINI_API_KEY.trim().length > 0);
  const envOwnerName = (process.env.OWNER_NAME || '').trim();
  res.json({
    status: 'online',
    assistant: 'Eva',
    configured: isConfigured,
    ownerName: envOwnerName || null,
    defaultModel: DEFAULT_MODEL,
    message: isConfigured 
      ? 'Gemini API key loaded securely from .env' 
      : 'GEMINI_API_KEY missing in .env file'
  });
});

/**
 * Get available Gemini models
 */
app.get('/api/models', async (req, res) => {
  if (!GEMINI_API_KEY) {
    return res.status(500).json({ error: 'GEMINI_API_KEY not configured in .env' });
  }

  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${GEMINI_API_KEY}`);
    if (!response.ok) {
      throw new Error(`API returned HTTP ${response.status}`);
    }
    const data = await response.json();
    
    // Filter models supporting generateContent and sort modern models first
    const chatModels = (data.models || [])
      .filter(m => m.supportedGenerationMethods?.includes('generateContent'))
      .map(m => ({
        id: m.name.replace('models/', ''),
        name: m.displayName || m.name.replace('models/', ''),
        description: m.description,
        inputLimit: m.inputTokenLimit,
        outputLimit: m.outputTokenLimit
      }));

    res.json({ models: chatModels, defaultModel: DEFAULT_MODEL });
  } catch (error) {
    console.error('Error fetching models:', error);
    // Provide a resilient fallback list
    res.json({
      models: [
        { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash (Recommended)' },
        { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro (Deep Reasoning)' },
        { id: 'gemini-flash-latest', name: 'Gemini Flash Latest' },
        { id: 'gemini-2.5-flash-lite', name: 'Gemini 2.5 Flash-Lite (Fastest)' }
      ],
      defaultModel: DEFAULT_MODEL
    });
  }
});

/**
 * File upload endpoint
 * Accepts documents, CSVs, PDFs, and images, returning base64 and metadata
 */
app.post('/api/upload', upload.single('file'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }

  const { originalname, mimetype, size, buffer } = req.file;
  const base64Data = buffer.toString('base64');

  res.json({
    name: originalname,
    mimeType: mimetype || 'application/octet-stream',
    size,
    base64: base64Data
  });
});

/**
 * Chat endpoint with real-time SSE Streaming
 */
app.post('/api/chat', async (req, res) => {
  if (!GEMINI_API_KEY) {
    return res.status(500).json({ error: 'GEMINI_API_KEY is not configured in .env' });
  }

  const {
    messages = [],
    model = DEFAULT_MODEL,
    stream = true,
    activeCadContext = null,
    uploadedCad = null,
    fileAttachments = null,
    fileAttachment = null
  } = req.body;

  if (!messages || messages.length === 0) {
    return res.status(400).json({ error: 'No messages provided' });
  }

  // Resolve any uploaded CAD file (.stl, .obj, .dxf) from pre-parsed uploadedCad or raw attachment
  let resolvedUploadedCad = null;
  if (uploadedCad) {
    if (uploadedCad.rawBase64 && uploadedCad.fileName) {
      resolvedUploadedCad = parseUploadedCadBuffer(Buffer.from(uploadedCad.rawBase64, 'base64'), uploadedCad.fileName);
    } else if (Array.isArray(uploadedCad.meshVertices) && uploadedCad.meshVertices.length >= 9) {
      resolvedUploadedCad = buildUploadedCadPayload(uploadedCad);
    }
  }
  if (!resolvedUploadedCad) {
    const allAtts = [
      ...(Array.isArray(fileAttachments) ? fileAttachments : []),
      ...(fileAttachment ? [fileAttachment] : [])
    ];
    for (const att of allAtts) {
      if (att && att.base64 && /\.(stl|obj|dxf)$/i.test(att.name || '')) {
        resolvedUploadedCad = parseUploadedCadBuffer(Buffer.from(att.base64, 'base64'), att.name);
        break;
      }
    }
  }

  // Instant fast-path: user uploaded a .stl / .obj / .dxf CAD file -> render interactive 3D CAD + CFD
  if (resolvedUploadedCad && stream) {
    const lastPrompt = String(messages[messages.length - 1]?.content || '');
    const wantsCfd = /\b(?:cfd|airflow|wind\s*tunnel|drag|lift|pressure|velocity|vorticity|streamlines?|simulate|flow|aero)/i.test(lastPrompt);
    const cadB64 = Buffer.from(JSON.stringify(resolvedUploadedCad), 'utf8').toString('base64');
    const cadCardHtml = `<div class="eva-cad-card" data-cad-id="${resolvedUploadedCad.id}" data-cad-b64="${cadB64}"></div>`;

    let outHtml = cadCardHtml;
    if (wantsCfd) {
      const cfdRes = await executeEngineeringTool(
        'run_cfd_simulation',
        { geometry: 'cad_model', title: `CFD Airflow — ${resolvedUploadedCad.title}` },
        { userPrompt: lastPrompt, uploadedCad: resolvedUploadedCad }
      );
      if (cfdRes && cfdRes.cardHtml) {
        outHtml = `${cadCardHtml}\n\n${cfdRes.cardHtml}`;
      }
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`data: ${JSON.stringify({ text: outHtml })}\n\n`);
    res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
    return res.end();
  }

  const requestAttachments = [];
  if (fileAttachments && Array.isArray(fileAttachments)) {
    for (const att of fileAttachments) {
      if (att && att.base64) {
        requestAttachments.push({ base64: att.base64, mimeType: att.mimeType || 'image/png' });
        if (att.mimeType && att.mimeType.startsWith('image/')) {
          globalLatestImageBuffer = att.base64;
          globalLatestImageMime = att.mimeType;
        }
      }
    }
  } else if (fileAttachment && fileAttachment.base64) {
    requestAttachments.push({ base64: fileAttachment.base64, mimeType: fileAttachment.mimeType || 'image/png' });
    if (fileAttachment.mimeType?.startsWith('image/')) {
      globalLatestImageBuffer = fileAttachment.base64;
      globalLatestImageMime = fileAttachment.mimeType;
    }
  }
  for (const m of messages) {
    const mFiles = Array.isArray(m?.files) ? m.files : (m?.file ? [m.file] : []);
    for (const f of mFiles) {
      if (f && f.base64) {
        requestAttachments.push({ base64: f.base64, mimeType: f.mimeType || 'image/png' });
      }
    }
  }
  const fallbackSessionImage = (messages.length > 1 && globalLatestImageBuffer)
    ? { base64: globalLatestImageBuffer, mimeType: globalLatestImageMime || 'image/jpeg' }
    : null;

  // Format messages into Gemini format
  const contents = messages.map((msg, index) => {
    const role = msg.role === 'assistant' || msg.role === 'model' ? 'model' : 'user';
    const parts = [];

    // Support multiple attachments on current or prior turns
    const attachments = (index === messages.length - 1 && fileAttachments && Array.isArray(fileAttachments) && fileAttachments.length > 0)
      ? fileAttachments
      : (msg.files && Array.isArray(msg.files) && msg.files.length > 0
          ? msg.files
          : (msg.file ? [msg.file] : (index === messages.length - 1 && fileAttachment ? [fileAttachment] : [])));

    for (const att of attachments) {
      if (att && att.base64) {
        if (att.mimeType === 'application/vnd.eva-cad' || /\.(stl|obj|dxf)$/i.test(att.name || '')) continue;
        parts.push({
          inlineData: {
            mimeType: att.mimeType || 'image/png',
            data: att.base64
          }
        });
      }
    }

    const inlineCount = parts.filter(p => p.inlineData).length;

    const cleanHistoryText = (raw) => {
      if (!raw || typeof raw !== 'string') return '';
      if (index === messages.length - 1) return raw.trim();
      return raw
        .replace(/<div\s+class=["']eva-cad-card["'][^>]*><\/div>/gi, '[Generated 3D CAD & AutoCAD DXF Model]')
        .replace(/<div\s+class=["']eva-cfd-card["'][^>]*><\/div>/gi, '[Generated 2D CFD Simulation]')
        .replace(/<div\s+class=["']eva-notebook-card["'][^>]*><\/div>/gi, '[Generated Handwritten Notebook PDF]')
        .replace(/<div\s+class=["']eva-sentry-card["'][^>]*><\/div>/gi, '[Generated Site-Sentry Audit]')
        .replace(/<div\s+class=["']eva-mail-confirm-card["'][^>]*><\/div>/gi, '[Email Draft Confirmation Card]')
        .replace(/<div\s+class=["']eva-mail-list-card["'][^>]*><\/div>/gi, '[Email List Card]')
        .replace(/data-[a-z0-9-]+-b64=["'][^"']+["']/gi, '')
        .replace(/data:[^"'\s>]{200,}/gi, '[inline-media]')
        .trim();
    };

    const preparedText = cleanHistoryText(msg.content);
    if (preparedText) {
      parts.push({ text: preparedText });
    } else if (inlineCount > 0) {
      parts.push({ text: `Please inspect, analyze, and explain what you see in these attached ${inlineCount > 1 ? inlineCount + ' files/images' : 'file/image'}.` });
    } else {
      parts.push({ text: 'Hello' });
    }

    return { role, parts };
  });

  const requestBody = {
    contents,
    systemInstruction: {
      parts: [{ text: SYSTEM_INSTRUCTION }]
    },
    generationConfig: {
      temperature: 0.7,
      topP: 0.95,
      maxOutputTokens: 4096
    }
  };

  const targetModel = (req.body?.model ? model : DEFAULT_MODEL).replace('models/', '');
  const candidateModels = [
    targetModel,
    'gemini-3.1-flash-lite',
    'gemini-2.5-flash',
    'gemini-flash-lite-latest'
  ].filter((m, i, arr) => m && arr.indexOf(m) === i);

  const lastUserMsg = messages[messages.length - 1]?.content || '';
  const recentUserMessages = messages.filter(m => m.role === 'user').map(m => m.content || '');
  const prevUserMsg = recentUserMessages.length > 1 ? recentUserMessages[recentUserMessages.length - 2] : '';
  const isShortFollowUp = lastUserMsg.trim().length <= 100 || /\b(it|this|that|them|those|her|his|team|lead|problem|unread|read|reply|resend|again|more|same|details|change|update|replace|fix|audit|push|send)\b/i.test(lastUserMsg);
  const allUserText = isShortFollowUp ? recentUserMessages.slice(-2).join(' ') : lastUserMsg;
  const recentUserContext = isShortFollowUp ? `${prevUserMsg} ${lastUserMsg}` : lastUserMsg;
  const isSimpleGreeting = /^(?:hi+|hii+|hey+|heyy+|hello+|yo|sup|good\s+(?:morning|afternoon|evening|night)|how\s+are\s+you|what'?s\s+up|thanks|thank\s+you|ok|okay|bye)[!.?\s]*$/i.test(lastUserMsg.trim());

  const isGitHubIntent = Boolean(
    !isSimpleGreeting && GITHUB_TOKEN && (
      /github|repo|repository|commit|branch|pull\s*request|issue|pr\b|clone|git\b|merge|fork/i.test(lastUserMsg) ||
      /github|repo|repository|commit|branch|pull\s*request|issue|pr\b/i.test(recentUserContext) ||
      (GITHUB_USERNAME && lastUserMsg.toLowerCase().includes(GITHUB_USERNAME.toLowerCase()))
    )
  );

  const isMediaIntent = Boolean(
    !isSimpleGreeting && (
      /generate\s+(?:an?\s+)?(?:image|picture|photo|artwork|illustration|wallpaper|video|animation|clip|ppt|presentation|deck|slides|notebook|pdf)|create\s+(?:an?\s+)?(?:image|picture|video|animation|ppt|presentation|deck|slides|notebook|pdf)|draw\s+|paint\s+|make\s+(?:an?\s+)?(?:image|picture|video|animation|ppt|presentation|deck|slides|notebook|pdf)|edit\s+(?:this\s+)?(?:image|photo|video|picture)|animate\s+|render\s+(?:an?\s+)?(?:image|video)|ppt\b|pptx\b|presentation|slide\s*deck|pitch\s*deck|slides\b|canva\b|handwrit|notebook|assignment|\b(?:solve|write|answer)\b.*(?:ques|question|pdf|notebook|handwrit|myself|yourself|own\s+writing)|save\s+(?:this\s+)?(?:her\s+|his\s+|my\s+)?(?:pic|photo|image|picture)|send\s+(?:me\s+)?(?:her\s+|his\s+|my\s+)?(?:pic|photo|image|picture)|show\s+(?:me\s+)?(?:her\s+|his\s+|my\s+)?(?:pic|photo|image|picture)|her\s+pic|add\s+.*(?:cap|hat|glasses|sunglasses|filter|crown|sticker|mustache|beard|dress|suit|accessory|ribbon|horns|ears|wings|mask)|(?:put|place|wear|make\s+her\s+wear)\s+.*(?:cap|hat|glasses|sunglasses|filter|crown|sticker|accessory|on\s+her)|(?:add|put|place)\s+.*on\s+(?:her|his|their|my|the)\s+(?:head|face|photo|picture|pic|hair)|(?:edit|modify|change|transform|alter)\s+.*(?:photo|picture|pic|image|her|face)|bday\s+cap|birthday\s+cap|party\s+hat|bday\s+hat/i.test(lastUserMsg) ||
      /(?:ppt\b|pptx\b|presentation|slide\s*deck|pitch\s*deck|slides\b|handwrit|notebook)/i.test(recentUserContext) ||
      (/photo|picture|pic/i.test(allUserText) && /(?:add|put|place|wear|edit|modify|change|make|remove)\b.*(?:cap|hat|glasses|sunglasses|filter|crown|sticker|bday|birthday|accessory|changes|head|hair|face)/i.test(lastUserMsg))
    )
  );

  const isSiteSentryIntent = Boolean(
    !isSimpleGreeting && (
      /site[-\s]?sentry|lighthouse|audit\b|seo\b|accessibility|wcag|core\s*web\s*vitals|lcp\b|cls\b|optimize\s+(?:website|site|web\s*app|page|repo)|fix\s+(?:website|site|seo|performance|accessibility)|check\s+(?:website|site|seo|performance|accessibility)|https?:\/\/[^\s]+/i.test(lastUserMsg) ||
      /site[-\s]?sentry|lighthouse|audit\b|seo\b|accessibility|wcag/i.test(recentUserContext)
    )
  );

  const mailCfgForIntent = getMailConfig();
  const isMailIntent = Boolean(
    !isSimpleGreeting && (
      /\b(?:email|emails|mail|mails|gmail|inbox|unread|newsletter|spam)\b|(?:send|write|compose|reply|forward|check|read|search)\s+(?:an?\s+)?(?:mail|email|message)/i.test(lastUserMsg) ||
      /\b(?:email|emails|mail|mails|gmail|inbox|unread)\b/i.test(recentUserContext) ||
      (mailCfgForIntent.user && lastUserMsg.toLowerCase().includes(mailCfgForIntent.user.toLowerCase()))
    )
  );

  const isEngineeringIntent = Boolean(
    !isSimpleGreeting && (
      /\b(?:cfd|navier[-\s]?stokes|aerodynamic|airflow|wind\s*tunnel|vortex|reynolds|airfoil|venturi|fluid\s*(?:sim|simulation|dynamics|flow)|cad|autocad|dxf|stl|3d\s*(?:model|part|mesh|aircraft|plane|jet|drone|car|headphone)|aircraft|airplane|aeroplane|uav|glider|spur\s*gear|gear|flange|bracket|enclosure|heatsink|heat\s*sink|blueprint|engineering\s*drawing)\b/i.test(lastUserMsg) ||
      (activeCadContext && /\b(?:cfd|airflow|wind\s*tunnel|drag|lift|pressure|velocity|vorticity|streamlines?|simulate|flow\s+test|aerodynamic)\b/i.test(lastUserMsg)) ||
      (isShortFollowUp && /\b(?:cfd|cad|dxf|stl|airfoil|aircraft|plane|uav|flange|gear|bracket|heatsink|enclosure|wind\s*tunnel|vorticity|pressure|velocity|angle\s*of\s*attack)\b/i.test(recentUserContext))
    )
  );

  const activeDeclarations = [];
  const sysParts = [CORE_SYSTEM_INSTRUCTION];
  if (isGitHubIntent) {
    activeDeclarations.push(...GITHUB_TOOL_DECLARATIONS);
    sysParts.push(GITHUB_SYSTEM_ADDON);
  }
  if (isSiteSentryIntent) {
    activeDeclarations.push(...SITE_SENTRY_TOOL_DECLARATIONS);
    sysParts.push(SITE_SENTRY_SYSTEM_ADDON);
  }
  if (isMailIntent) {
    activeDeclarations.push(...GMAIL_TOOL_DECLARATIONS);
    sysParts.push(MAIL_SYSTEM_ADDON);
  }
  if (isMediaIntent) {
    activeDeclarations.push(...MEDIA_TOOL_DECLARATIONS);
    sysParts.push(MEDIA_SYSTEM_ADDON);
  }
  if (isEngineeringIntent) {
    activeDeclarations.push(...ENGINEERING_TOOL_DECLARATIONS);
    sysParts.push(ENGINEERING_SYSTEM_ADDON);
  }
  requestBody.systemInstruction = { parts: [{ text: sysParts.join('\n') }] };

  if (activeDeclarations.length > 0) {
    requestBody.tools = [{ functionDeclarations: activeDeclarations }];
  } else if (/latest|news|today|current|weather|price|stock|score|release|2026|search\s+(?:web|online|google|for)|robotics\s+news/i.test(lastUserMsg)) {
    requestBody.tools = [{ googleSearch: {} }];
  }

  // Helper to fetch Gemini generateContent with fallback models & zero-thinking latency optimization
  async function callGemini(payload) {
    for (const m of candidateModels) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${GEMINI_API_KEY}`;
        let activePayload = withFastThinking(payload, m);
        let res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(activePayload),
          signal: AbortSignal.timeout(22000)
        });

        if (res.status === 400) {
          const stripped = withoutThinkingConfig(activePayload);
          if (stripped.tools?.[0]?.googleSearch) {
            delete stripped.tools;
          }
          res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(stripped),
            signal: AbortSignal.timeout(22000)
          });
        }

        if (res.ok) {
          const data = await res.json();
          return { data, modelUsed: m };
        }
      } catch (e) {
        console.warn(`[GEMINI] Model ${m} error:`, e.message);
      }
    }
    return { data: null, modelUsed: null };
  }

  // Helper to stream one Gemini turn over SSE (supports both live text streaming AND collecting tool calls)
  async function streamGeminiTurn(bodyPayload, options = {}) {
    const { emitLiveText = true, onBeforeFirstText = null } = options;
    let response = null;
    let chosenModel = '';
    const turnStart = performance.now();

    for (const m of candidateModels) {
      const mStart = performance.now();
      const ac = new AbortController();
      const connectTimer = setTimeout(() => ac.abort(new Error('Gemini connect timeout')), 22000);
      try {
        const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${m}:streamGenerateContent?alt=sse&key=${GEMINI_API_KEY}`;
        let activePayload = withFastThinking(bodyPayload, m);
        let resFetch = await fetch(geminiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(activePayload),
          signal: ac.signal
        });

        if (resFetch.status === 400) {
          const stripped = withoutThinkingConfig(activePayload);
          if (stripped.tools?.[0]?.googleSearch) {
            delete stripped.tools;
          }
          resFetch = await fetch(geminiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(stripped),
            signal: ac.signal
          });
        }

        clearTimeout(connectTimer);
        const hdrMs = Math.round(performance.now() - mStart);
        if (resFetch.ok) {
          response = resFetch;
          chosenModel = m;
          console.log(`[GEMINI] stream ${m} HTTP ${resFetch.status} hdr=${hdrMs}ms`);
          break;
        } else {
          console.warn(`[GEMINI] stream ${m} HTTP ${resFetch.status} hdr=${hdrMs}ms`);
        }
      } catch (e) {
        clearTimeout(connectTimer);
        console.warn(`[GEMINI] stream ${m} err=${e.message}`);
      }
    }

    if (!response) {
      return { ok: false, parts: [], functionCalls: [], text: '' };
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    const collectedParts = [];
    const functionCalls = [];
    let streamedText = '';
    let firedFirstTextHook = false;

    const processJsonLine = (jsonStr) => {
      if (!jsonStr) return;
      try {
        const parsed = JSON.parse(jsonStr);
        const parts = parsed.candidates?.[0]?.content?.parts || [];
        for (const p of parts) {
          if (!p) continue;
          if (p.functionCall) {
            collectedParts.push(p);
            functionCalls.push(p);
            continue;
          }
          if (p.text && !p.thought) {
            collectedParts.push(p);
            const cleanChunk = sanitizeHtmlImages(stripEmojis(p.text));
            if (cleanChunk) {
              streamedText += cleanChunk;
              if (emitLiveText && functionCalls.length === 0) {
                if (!firedFirstTextHook && onBeforeFirstText) {
                  firedFirstTextHook = true;
                  onBeforeFirstText();
                }
                res.write(`data: ${JSON.stringify({ text: cleanChunk })}\n\n`);
              }
            }
          }
        }
      } catch (e) {}
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data:')) continue;
          processJsonLine(trimmed.slice(5).trim());
        }
      }

      if (buffer.trim().startsWith('data:')) {
        processJsonLine(buffer.trim().slice(5).trim());
      }
    } catch (readErr) {
      console.warn(`[GEMINI] stream read interrupted (${chosenModel}):`, readErr.message);
      if (!streamedText && functionCalls.length === 0) {
        return { ok: false, parts: [], functionCalls: [], text: '' };
      }
    }

    return {
      ok: true,
      parts: collectedParts,
      functionCalls,
      text: streamedText
    };
  }

  // Helper to stream Gemini response over SSE
  async function streamGemini(bodyPayload, options = {}) {
    const { sendDone = true, prefixCards = [] } = options;
    let prefixSent = false;
    const sendPrefixes = () => {
      if (prefixSent) return;
      prefixSent = true;
      for (const card of prefixCards) {
        res.write(`data: ${JSON.stringify({ text: card + '\n\n' })}\n\n`);
      }
    };

    const result = await streamGeminiTurn(bodyPayload, {
      emitLiveText: true,
      onBeforeFirstText: sendPrefixes
    });

    if (!result.ok) {
      res.write(`data: ${JSON.stringify({ error: 'All Gemini model streams unavailable' })}\n\n`);
      return res.end();
    }

    if (!prefixSent && prefixCards.length > 0) {
      sendPrefixes();
    }

    if (sendDone) {
      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    }
  }

  // Handle tool calling loop with real-time SSE progress & streaming
  const isToolIntent = isGitHubIntent || isSiteSentryIntent || isMailIntent || isMediaIntent || isEngineeringIntent;
  if (isToolIntent) {
    if (stream) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();
    }

    try {
      let turns = 0;
      const MAX_TOOL_TURNS = 8;
      let finalAssistantText = '';
      const accumulatedMediaCards = [];
      const trackedPrUrls = new Map();

      function collectPrLinks(val) {
        if (!val || typeof val !== 'object') return;
        if (Array.isArray(val)) { val.forEach(collectPrLinks); return; }
        if (val.number && (val.url || val.html_url)) {
          const u = val.url || val.html_url;
          if (/\/pull\/\d+/i.test(String(u))) trackedPrUrls.set(String(val.number), String(u));
        }
        if (val.pr) collectPrLinks(val.pr);
      }

      function linkifyPrReferences(text) {
        if (!text || trackedPrUrls.size === 0) return text;
        return text.replace(/(?<!\[)\b(Pull Request|PR)\s*#(\d+)\b(?!\]\()/gi, (match, word, num) => {
          const u = trackedPrUrls.get(String(num));
          return u ? `[${word} #${num}](${u})` : match;
        });
      }

      let sentCardsViaStream = new Set();
      let streamedTurnText = false;

      while (turns < MAX_TOOL_TURNS) {
        turns++;
        if (stream) {
          res.write(`data: ${JSON.stringify({ status: turns === 1 ? 'Eva is thinking...' : 'Eva is preparing your response...' })}\n\n`);
        }

        let functionCalls = [];
        let modelTurnContent = null;

        // Stream directly whenever SSE is active so final answers (and non-tool Turn 1 replies) appear token-by-token immediately
        if (stream) {
          const prefixToEmit = [];
          const suffixToEmit = [];
          for (const card of accumulatedMediaCards) {
            if (sentCardsViaStream.has(card)) continue;
            if (card.includes('eva-mail-list-card') || card.includes('eva-mail-confirm-card') || card.includes('eva-notebook-card')) {
              suffixToEmit.push(card);
            } else {
              prefixToEmit.push(card);
            }
          }

          const streamTurn = await streamGeminiTurn(requestBody, {
            emitLiveText: true,
            onBeforeFirstText: () => {
              for (const card of prefixToEmit) {
                res.write(`data: ${JSON.stringify({ text: card + '\n\n' })}\n\n`);
                sentCardsViaStream.add(card);
              }
            }
          });

          if (!streamTurn.ok) {
            if (turns === 1 && isEngineeringIntent && accumulatedMediaCards.length === 0) {
              const wantsCfd = /\b(?:cfd|navier[-\s]?stokes|wind\s*tunnel|airflow|vortex|fluid\s*(?:sim|simulation|dynamics|flow)|venturi|drag|lift)\b/i.test(lastUserMsg) && !/generate\s+(?:an?\s+)?(?:3d|cad|dxf|stl)/i.test(lastUserMsg);
              const fallbackPreset = resolveBuiltInCadPreset('', '', lastUserMsg);
              const resolvedCadPreset = fallbackPreset !== 'custom' ? fallbackPreset : (activeCadContext?.preset || '');
              if (wantsCfd || (resolvedCadPreset && resolvedCadPreset !== 'custom')) {
                const fn = wantsCfd ? 'run_cfd_simulation' : 'generate_cad_model';
                const engArgs = wantsCfd
                  ? {
                      geometry: /cylinder/i.test(lastUserMsg) ? 'cylinder' : /venturi/i.test(lastUserMsg) ? 'venturi' : /step|square|block/i.test(lastUserMsg) ? 'square' : (resolvedCadPreset ? 'cad_model' : 'airfoil'),
                      cadPreset: (resolvedCadPreset && resolvedCadPreset !== 'custom' && resolvedCadPreset !== 'airfoil') ? resolvedCadPreset : undefined,
                      title: lastUserMsg.trim().slice(0, 70)
                    }
                  : {
                      preset: resolvedCadPreset,
                      title: lastUserMsg.replace(/^(?:generate|create|make|build|design|draw)\s+(?:an?\s+)?(?:3d\s+|cad\s+|autocad\s+)*/i, '').trim().slice(0, 70) || 'Parametric CAD Model'
                    };
                const engRes = await executeEngineeringTool(fn, engArgs, { userPrompt: lastUserMsg, activeCadContext });
                if (engRes && engRes.cardHtml) {
                  res.write(`data: ${JSON.stringify({ text: engRes.cardHtml })}\n\n`);
                  res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
                  return res.end();
                }
              }
            }
            break;
          }

          if (streamTurn.functionCalls.length === 0) {
            streamedTurnText = Boolean(streamTurn.text);
            for (const card of prefixToEmit) {
              if (!sentCardsViaStream.has(card)) {
                res.write(`data: ${JSON.stringify({ text: card + '\n\n' })}\n\n`);
                sentCardsViaStream.add(card);
              }
            }
            for (const card of suffixToEmit) {
              if (!sentCardsViaStream.has(card)) {
                res.write(`data: ${JSON.stringify({ text: (streamedTurnText ? '\n\n' : '') + card })}\n\n`);
                sentCardsViaStream.add(card);
              }
            }
            if (streamedTurnText || sentCardsViaStream.size > 0) {
              res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
              return res.end();
            }
            finalAssistantText = '';
            break;
          }

          functionCalls = streamTurn.functionCalls;
          modelTurnContent = { role: 'model', parts: streamTurn.parts };
        } else {
          const { data } = await callGemini(requestBody);
          const candidate = data?.candidates?.[0];
          if (!candidate) break;

          functionCalls = candidate?.content?.parts?.filter(p => p.functionCall) || [];
          modelTurnContent = candidate.content;

          if (functionCalls.length === 0) {
            const textParts = (candidate?.content?.parts || [])
              .filter(p => p && typeof p.text === 'string' && !p.thought)
              .map(p => p.text)
              .reduce((acc, s) => (!acc ? s : (/\s$/.test(acc) || /^\s/.test(s) ? acc + s : `${acc} ${s}`)), '');
            finalAssistantText = stripEmojis(textParts);
            break;
          }
        }

        const fnNamesLabel = functionCalls.map(f => f.functionCall.name).join(', ');
        console.log(`[EVA Tool Turn ${turns}] Executing ${functionCalls.length} functions:`, fnNamesLabel);
        if (stream) {
          const friendlyStatus = fnNamesLabel.includes('presentation')
            ? 'Eva is crafting your presentation...'
            : fnNamesLabel.includes('cad')
              ? 'Eva is generating 2D DXF & 3D STL CAD...'
              : fnNamesLabel.includes('cfd')
                ? 'Eva is launching 2D Navier-Stokes CFD...'
                : (fnNamesLabel.includes('send_email') || fnNamesLabel.includes('reply_email'))
                  ? 'Eva is drafting your email...'
                  : fnNamesLabel.includes('email')
                    ? 'Eva is checking your Gmail...'
                    : fnNamesLabel.includes('sentry') || fnNamesLabel.includes('audit')
                      ? 'Eva is auditing the website...'
                      : fnNamesLabel.includes('notebook')
                        ? 'Eva is solving & handwriting your notebook...'
                        : fnNamesLabel.includes('image') || fnNamesLabel.includes('video') || fnNamesLabel.includes('photo')
                          ? 'Eva is creating media...'
                          : 'Eva is working on GitHub...';
          res.write(`data: ${JSON.stringify({ status: friendlyStatus })}\n\n`);
        }

        const responseParts = await Promise.all(functionCalls.map(async f => {
          const fnName = f.functionCall.name;
          let result;
          let cardHtml = null;
          const unwrapCard = (rawRes) => {
            if (rawRes && rawRes.cardHtml) {
              cardHtml = rawRes.cardHtml;
              const { cardHtml: _omit, ...rest } = rawRes;
              return rest;
            }
            return rawRes;
          };
          if (GITHUB_TOOL_NAMES.has(fnName)) {
            result = await executeGitHubTool(fnName, f.functionCall.args);
            collectPrLinks(result);
          } else if (GMAIL_TOOL_NAMES.has(fnName)) {
            result = unwrapCard(await executeGmailTool(fnName, f.functionCall.args));
          } else if (SITE_SENTRY_TOOL_NAMES.has(fnName)) {
            const rawRes = await executeSiteSentryTool(fnName, f.functionCall.args);
            collectPrLinks(rawRes);
            result = unwrapCard(rawRes);
          } else if (ENGINEERING_TOOL_NAMES.has(fnName)) {
            result = unwrapCard(await executeEngineeringTool(fnName, f.functionCall.args, { userPrompt: lastUserMsg, activeCadContext }));
          } else {
            result = unwrapCard(await executeMediaTool(fnName, f.functionCall.args, { requestAttachments, fallbackSessionImage }));
          }
          if (cardHtml) {
            accumulatedMediaCards.push(cardHtml);
          }
          const fnObj = { name: fnName, response: { output: result } };
          if (f.functionCall.id) fnObj.id = f.functionCall.id;
          return { functionResponse: fnObj };
        }));

        const allEngineering = functionCalls.every(f => ENGINEERING_TOOL_NAMES.has(f.functionCall.name));
        if (allEngineering && accumulatedMediaCards.length > 0) {
          const cardsOut = accumulatedMediaCards.join('\n\n');
          if (stream) {
            res.write(`data: ${JSON.stringify({ text: cardsOut })}\n\n`);
            res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
            return res.end();
          }
          return res.json({ response: cardsOut });
        }

        requestBody.contents.push(modelTurnContent);
        requestBody.contents.push({ role: 'user', parts: responseParts });
      }

      // If tools ran and Gemini needs to formulate final reply, stream it token-by-token live!
      if (!finalAssistantText && turns > 1) {
        delete requestBody.tools;
        requestBody.contents.push({
          role: 'user',
          parts: [{ text: 'Present the tool results clearly in markdown. If any HTML card markup was already provided in tool output, summarize cleanly without duplicating broken markup. Strict rules: zero emojis, zero code comments.' }]
        });

        if (stream) {
          await streamGemini(requestBody, { prefixCards: accumulatedMediaCards, sendDone: true });
          return;
        }

        const { data } = await callGemini(requestBody);
        const textParts = (data?.candidates?.[0]?.content?.parts || [])
          .filter(p => p && typeof p.text === 'string' && !p.thought)
          .map(p => p.text)
          .reduce((acc, s) => (!acc ? s : (/\s$/.test(acc) || /^\s/.test(s) ? acc + s : `${acc} ${s}`)), '');
        finalAssistantText = stripEmojis(textParts);
      }

      if (accumulatedMediaCards.length > 0) {
        for (const card of accumulatedMediaCards) {
          if (card.includes('eva-sentry-card')) {
            finalAssistantText = (finalAssistantText || '').replace(/<div\s+class=["']eva-sentry-card["'][^>]*><\/div>/gi, '').trim();
          }
          if (card.includes('eva-mail-confirm-card')) {
            finalAssistantText = (finalAssistantText || '').replace(/<div\s+class=["']eva-mail-confirm-card["'][^>]*><\/div>/gi, '').trim();
          }
          if (card.includes('eva-mail-list-card')) {
            finalAssistantText = (finalAssistantText || '').replace(/<div\s+class=["']eva-mail-list-card["'][^>]*><\/div>/gi, '').trim();
          }
          if (card.includes('eva-notebook-card')) {
            finalAssistantText = (finalAssistantText || '').replace(/<div\s+class=["']eva-notebook-card["'][^>]*><\/div>/gi, '').trim();
          }
          if (card.includes('eva-cad-card')) {
            finalAssistantText = (finalAssistantText || '').replace(/<div\s+class=["']eva-cad-card["'][^>]*><\/div>/gi, '').trim();
          }
          if (card.includes('eva-cfd-card')) {
            finalAssistantText = (finalAssistantText || '').replace(/<div\s+class=["']eva-cfd-card["'][^>]*><\/div>/gi, '').trim();
          }
          if (card.includes('eva-deck-card')) {
            finalAssistantText = (finalAssistantText || '').replace(/<div\s+class=["']eva-deck-card["'][\s\S]*$/i, '').trim();
          }
          const sample = card.slice(0, 35);
          if (!finalAssistantText.includes(sample)) {
            if (card.includes('eva-mail-list-card') || card.includes('eva-mail-confirm-card') || card.includes('eva-notebook-card')) {
              const introClean = (finalAssistantText || '').replace(/([^\n])\n([^\n])/g, '$1 $2').trim();
              finalAssistantText = introClean ? `${introClean}\n\n${card}` : card;
            } else {
              finalAssistantText = card + '\n\n' + (finalAssistantText || '');
            }
          }
        }
      }

      if (!finalAssistantText && accumulatedMediaCards.length > 0) {
        finalAssistantText = accumulatedMediaCards.join('\n\n');
      }

      if (finalAssistantText) {
        finalAssistantText = linkifyPrReferences(sanitizeHtmlImages(stripCodeComments(finalAssistantText)));
      }

      if (finalAssistantText) {
        if (stream) {
          res.write(`data: ${JSON.stringify({ text: finalAssistantText })}\n\n`);
          res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
          return res.end();
        } else {
          return res.json({ response: finalAssistantText });
        }
      }
    } catch (err) {
      console.warn('Tool execution loop error, falling back to direct stream:', err);
      if (stream) {
        try {
          delete requestBody.tools;
          await streamGemini(requestBody);
        } catch (fallbackErr) {
          console.error('Fallback streaming error:', fallbackErr);
          if (!res.writableEnded) {
            res.write(`data: ${JSON.stringify({ error: fallbackErr.message || 'Stream timeout' })}\n\n`);
            res.end();
          }
        }
        return;
      }
    }
  }

  if (stream) {
    if (!res.headersSent) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();
    }

    try {
      await streamGemini(requestBody);
    } catch (err) {
      console.error('Streaming error:', err);
      res.write(`data: ${JSON.stringify({ error: err.message || 'Stream connection error' })}\n\n`);
      res.end();
    }
  } else {
    // Non-streaming response
    try {
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${targetModel}:generateContent?key=${GEMINI_API_KEY}`;
      const response = await fetch(geminiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody)
      });

      if (!response.ok) {
        const errText = await response.text();
        return res.status(response.status).json({ error: errText });
      }

      const data = await response.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
      res.json({ response: stripCodeComments(stripEmojis(text)) });
    } catch (err) {
      console.error('Chat error:', err);
      res.status(500).json({ error: err.message || 'Error communicating with Gemini' });
    }
  }
});

// Speech-to-Text Transcription Endpoint (Universal fallback via Gemini Audio for Brave, Firefox, Safari, PWA)
app.post('/api/stt', upload.single('audio'), async (req, res) => {
  if (!GEMINI_API_KEY) {
    return res.status(500).json({ error: 'GEMINI_API_KEY is not configured' });
  }

  let audioBuffer = req.file?.buffer || null;
  let rawMime = req.file?.mimetype || req.body?.mimeType || 'audio/webm';

  if (!audioBuffer && req.body?.audioBase64) {
    try {
      const cleanedB64 = String(req.body.audioBase64).replace(/^data:[^;]+;base64,/, '');
      audioBuffer = Buffer.from(cleanedB64, 'base64');
    } catch (e) {
      return res.status(400).json({ error: 'Invalid base64 audio payload' });
    }
  }

  if (!audioBuffer || audioBuffer.length < 1800) {
    return res.json({ text: '' });
  }

  const cleanMime = String(rawMime).split(';')[0].trim().toLowerCase() || 'audio/webm';
  const base64Audio = audioBuffer.toString('base64');
  const sttModels = ['gemini-flash-lite-latest', 'gemini-2.5-flash', DEFAULT_MODEL.replace('models/', '')]
    .filter((m, i, arr) => m && arr.indexOf(m) === i);

  const basePayload = {
    contents: [
      {
        role: 'user',
        parts: [
          {
            inlineData: {
              mimeType: cleanMime,
              data: base64Audio
            }
          },
          {
            text: 'Listen carefully to this audio. If there is only silence, ambient room noise, fan hum, breathing, static, typing, clicking, or unintelligible sounds with NO clear spoken words, you MUST return an empty string. Never guess or invent words from noise. Otherwise, transcribe ONLY the exact spoken words verbatim into plain text with proper punctuation, without quotes or commentary.'
          }
        ]
      }
    ],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: 1024
    }
  };

  let lastError = null;
  for (const m of sttModels) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${GEMINI_API_KEY}`;
      let activePayload = withFastThinking(basePayload, m);
      let response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(activePayload)
      });

      if (!response.ok && activePayload.generationConfig?.thinkingConfig) {
        const errPreview = await response.text();
        if (response.status === 400 && /thinking/i.test(errPreview)) {
          activePayload = withoutThinkingConfig(activePayload);
          response = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(activePayload)
          });
        } else {
          lastError = `STT model ${m} returned ${response.status}: ${errPreview.slice(0, 160)}`;
          continue;
        }
      }

      if (!response.ok) {
        const errText = await response.text();
        lastError = `STT model ${m} returned ${response.status}: ${errText.slice(0, 160)}`;
        continue;
      }

      const data = await response.json();
      const rawText = (data?.candidates?.[0]?.content?.parts || [])
        .map(p => p.text || '')
        .join('')
        .trim();
      let cleaned = rawText
        .replace(/^["'`]+|["'`]+$/g, '')
        .replace(/^(?:transcript|transcription)\s*:\s*/i, '')
        .trim();
      if (
        !cleaned ||
        /^(?:\d{1,2}:\d{2}(?::\d{2})?|\[[^\]]*\]|\([^\)]*\)|\.{2,}|-+|silence|no\s+(?:intelligible\s+)?speech|none|n\/a|empty(?:\s+string)?)$/i.test(cleaned) ||
        !/[a-zA-Z\u0900-\u097F\u00C0-\u024F]/.test(cleaned)
      ) {
        cleaned = '';
      }
      return res.json({ text: cleaned });
    } catch (err) {
      lastError = err.message;
    }
  }

  return res.status(502).json({ error: lastError || 'Failed to transcribe audio' });
});

// ElevenLabs Ultra-Realistic AI Voice Synthesis Endpoint
app.post('/api/tts', async (req, res) => {
  const { text, voiceId } = req.body;
  let apiKey = process.env.ELEVENLABS_API_KEY;
  if (apiKey && apiKey.startsWith('esk_')) {
    apiKey = apiKey.slice(1);
  }
  const targetVoiceId = voiceId || process.env.ELEVENLABS_VOICE_ID || 'EXAVITQu4vr4xnSDxMaL'; // Sarah (premade, supports free tier)

  if (!apiKey) {
    return res.status(400).json({ error: 'ELEVENLABS_API_KEY is not configured in .env', fallback: true });
  }

  if (!text || !text.trim()) {
    return res.status(400).json({ error: 'Text is required for voice synthesis' });
  }

  // Sanitize text for speech (strip tables, code, URLs, cards, and overly long blocks)
  const cleanText = String(text)
    .replace(/<div\s+class=["']eva-(?:deck|sentry|mail-confirm|mail-list|notebook|cad|cfd|media)-card["'][^>]*>[\s\S]*?<\/div>/gi, ' ')
    .replace(/<table[\s\S]*?<\/table>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/(?:^|\n)[ \t]*\|[^\n]+\r?\n[ \t]*\|[ \t:|\-]+\|(?:[ \t]*\r?\n[ \t]*\|[^\n]*)*/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\b[0-9a-f]{7,40}\b/gi, '')
    .replace(/[*~|]/g, ' ')
    .replace(/:\s*(?=\s*$)/g, '.')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 900);

  if (!cleanText) {
    return res.status(400).json({ error: 'No speakable text after cleaning', fallback: true });
  }

  try {
    const elevenUrl = `https://api.elevenlabs.io/v1/text-to-speech/${targetVoiceId}`;
    const response = await fetch(elevenUrl, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
        'Accept': 'audio/mpeg'
      },
      body: JSON.stringify({
        text: cleanText,
        model_id: 'eleven_turbo_v2_5',
        voice_settings: {
          stability: 0.5,
          similarity_boost: 0.8,
          style: 0.0,
          use_speaker_boost: true
        }
      })
    });

    if (!response.ok) {
      const errJson = await response.json().catch(() => ({}));
      console.warn('[ElevenLabs TTS] Notice from ElevenLabs API:', errJson.detail?.message || errJson);
      return res.status(response.status).json({
        error: errJson.detail?.message || 'ElevenLabs API error',
        fallback: true
      });
    }

    const audioBuffer = await response.arrayBuffer();
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'no-cache');
    return res.send(Buffer.from(audioBuffer));
  } catch (err) {
    console.error('[ElevenLabs TTS] Network or execution error:', err.message);
    return res.status(500).json({ error: err.message, fallback: true });
  }
});

// Real-Time Server-Side Chat History Persistence & SSE Sync
const DATA_DIR = IS_VERCEL ? '/tmp/eva-data' : path.join(__dirname, 'data');
const CHATS_DB_FILE = path.join(DATA_DIR, 'chats.json');
const chatSyncClients = new Set();

function readChatsDb() {
  try {
    if (!fs.existsSync(CHATS_DB_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(CHATS_DB_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function writeChatsDb(chats) {
  const sorted = [...chats].sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0)).slice(0, 60);
  try {
    if (ensureDirSafe(DATA_DIR)) {
      fs.writeFileSync(CHATS_DB_FILE, JSON.stringify(sorted, null, 2), 'utf8');
    }
  } catch (e) {}
  const payload = `data: ${JSON.stringify({ type: 'sync', chats: sorted })}\n\n`;
  for (const client of chatSyncClients) {
    try {
      client.write(payload);
    } catch (e) {
      chatSyncClients.delete(client);
    }
  }
  return sorted;
}

app.get('/api/chats/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();
  chatSyncClients.add(res);
  res.write(`data: ${JSON.stringify({ type: 'sync', chats: readChatsDb() })}\n\n`);
  req.on('close', () => chatSyncClients.delete(res));
});

app.get('/api/chats', (req, res) => {
  res.json({ chats: readChatsDb() });
});

app.post('/api/chats', (req, res) => {
  const session = req.body;
  if (!session || !session.id) {
    return res.status(400).json({ error: 'Chat session with id is required' });
  }
  const chats = readChatsDb();
  const idx = chats.findIndex(c => c.id === session.id);
  const cleanSession = {
    id: session.id,
    title: session.title || 'New Conversation',
    messages: Array.isArray(session.messages) ? session.messages : [],
    updatedAt: session.updatedAt || new Date().toISOString()
  };
  if (idx !== -1) chats[idx] = cleanSession;
  else chats.unshift(cleanSession);
  const saved = writeChatsDb(chats);
  res.json({ success: true, chats: saved });
});

app.delete('/api/chats/:id', (req, res) => {
  const chats = readChatsDb().filter(c => c.id !== req.params.id);
  const saved = writeChatsDb(chats);
  res.json({ success: true, chats: saved });
});

app.delete('/api/chats', (req, res) => {
  const saved = writeChatsDb([]);
  res.json({ success: true, chats: saved });
});

app.get('/presentations/:file', (req, res) => {
  const safeName = path.basename(req.params.file || '');
  const targetPath = path.join(PRESENTATIONS_TMP_DIR, safeName);
  if (!safeName || !fs.existsSync(targetPath)) {
    return res.status(404).send('Presentation not found');
  }
  return res.sendFile(targetPath);
});

app.get('/uploads/:file', (req, res) => {
  const safeName = path.basename(req.params.file || '');
  const targetPath = path.join(UPLOAD_DIR, safeName);
  if (!safeName || !fs.existsSync(targetPath)) {
    return res.status(404).send('Upload not found');
  }
  return res.sendFile(targetPath);
});

// Legal, Terms, and Privacy routes
app.get(['/terms', '/toc', '/privacy', '/legal'], (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'legal.html'));
});

// Fallback route: serve index.html for SPA routing
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

if (!IS_VERCEL) {
  process.on('unhandledRejection', (reason) => {
    console.error('[SERVER] Unhandled rejection caught:', reason?.message || reason);
  });
  app.listen(PORT, () => {
    const mailCfg = getMailConfig();
    console.log(`\n======================================================`);
    console.log(`🌟 Eva AI Assistant is running!`);
    console.log(`🚀 URL: http://localhost:${PORT}`);
    console.log(`🔒 Gemini API Key loaded: ${GEMINI_API_KEY ? 'YES (Secured via .env)' : 'NO'}`);
    console.log(`🎙️ ElevenLabs Voice Key loaded: ${process.env.ELEVENLABS_API_KEY ? 'YES (Secured via .env)' : 'NO'}`);
    console.log(`📧 Gmail Bridge: ${mailCfg.configured ? 'READY (Secured via .env)' : 'Pending GMAIL_APP_PASSWORD'}`);
    console.log(`🧠 Default Model: ${DEFAULT_MODEL}`);
    console.log(`======================================================\n`);
  });
}

export default app;
