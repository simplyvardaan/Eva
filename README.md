# Eva - Personal AI Workspace

Eva is an intelligent, real-time AI workspace. It unifies streaming multimodal chat, Gmail control with send confirmation, autonomous website auditing & GitHub Pull Requests (Site-Sentry), a humanized handwritten notebook PDF solver, and an editable presentation deck generator in a single interface.

---

## Key Capabilities

- **Gmail Bridge (IMAP + SMTP)**: Read, search, and filter inbox emails (`All` / `Unread` / `Read`) in clean stacked message cards without horizontal scrolling, and review an interactive **`Send email` / `Cancel`** confirmation box before any email or reply is transmitted.
- **Site-Sentry Autonomous Auditor & PR Fixer**: Inspect live URLs for Performance, SEO, Accessibility, and Best Practices, expand technical fix guides with copyable code snippets, view code diffs, and open GitHub Pull Requests directly.
- **GitHub Automation**: Create, list, inspect, update, and manage repositories, branches, commits, issues, and Pull Requests from natural language.
- **Handwritten Ruled Notebook & A4 PDF Solver**: Solves pasted or uploaded questions step-by-step in dark-blue cursive ballpoint handwriting (including hand-drawn diagrams and custom Page 1 header loaded from `.env`) with multi-page `.pdf` export.
- **ElevenLabs Voice & Light/Dark Theme**: Real-time SSE streaming, optional ElevenLabs voice playback, collapsible chat history sidebar, and Light/Dark theme persistence.

---

## Security & Environment Variables

All sensitive API keys and credentials are loaded **strictly from `.env`** on the server and are never exposed in frontend code. Personal uploads (`public/uploads/`), local chat history (`data/`), generated `.pptx` exports, and `.env` files are excluded in `.gitignore`.

### Setup `.env`

1. Copy `.env.example` to `.env`:
   ```bash
   cp .env.example .env
   ```
2. Fill in your keys inside `.env`:
   ```env
   GEMINI_API_KEY=your_gemini_api_key_here
   PORT=3000
   GEMINI_MODEL=gemini-2.5-flash
   GITHUB_TOKEN=your_github_personal_access_token_here
   GITHUB_USERNAME=your_github_username_here
   ELEVENLABS_API_KEY=your_elevenlabs_api_key_here
   ELEVENLABS_VOICE_ID=21m00Tcm4TlvDq8ikWAM
   GMAIL_USER=your_email@gmail.com
   GMAIL_APP_PASSWORD=your_google_app_password_here
   OWNER_NAME=User
   NOTEBOOK_HEADER_LINE1=Student Name
   NOTEBOOK_HEADER_LINE2=Roll Number - Batch
   ```

---

## Getting Started

### 1. Prerequisites

- **Node.js**: v18.0.0 or higher (Node.js v20+ recommended)
- **Google Gemini API Key**: From [Google AI Studio](https://aistudio.google.com/)

### 2. Installation

```bash
npm install
```

### 3. Launch Eva

```bash
npm start
```

Or run with auto-reload during development:

```bash
npm run dev
```

Open **http://localhost:3000** in your browser (`/terms` and `/privacy` serve the Terms & Privacy pages).
