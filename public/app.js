// ==========================================================================
// EVA AI ASSISTANT - ANTIGRAVITY ENGINE & LOCAL SYNC CHAT SCRIPT
// ==========================================================================

document.addEventListener('DOMContentLoaded', () => {
  // DOM Elements
  const topNav = document.getElementById('top-nav');
  const heroSection = document.getElementById('hero-section');
  const chatSection = document.getElementById('chat-section');
  const messagesContainer = document.getElementById('messages-container');
  const messageInput = document.getElementById('message-input');
  const sendBtn = document.getElementById('send-btn');
  const attachBtn = document.getElementById('attach-btn');
  const fileInput = document.getElementById('file-input');
  const attachmentPreview = document.getElementById('attachment-preview');
  const newChatBtn = document.getElementById('new-chat-btn');
  const sidebarNewChatBtn = document.getElementById('sidebar-new-chat-btn');
  const toggleSidebarBtn = document.getElementById('toggle-sidebar-btn');
  const closeSidebarBtn = document.getElementById('close-sidebar-btn');
  const chatSidebar = document.getElementById('chat-sidebar');
  const sidebarBackdrop = document.getElementById('sidebar-backdrop');
  const chatHistoryList = document.getElementById('chat-history-list');
  const clearHistoryBtn = document.getElementById('clear-history-btn');
  const themeToggleBtn = document.getElementById('theme-toggle-btn');
  const themeToggleLabel = document.getElementById('theme-toggle-label');
  const voiceModeBtn = document.getElementById('voice-mode-btn');
  const sttBtn = document.getElementById('stt-btn');
  const greetingText = document.getElementById('greeting-text');
  const chipBtns = document.querySelectorAll('.chip-btn');

  // Theme Initialization & Toggle
  function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    document.body.classList.toggle('dark-mode', isDark);
    try { localStorage.setItem('eva_theme', isDark ? 'dark' : 'light'); } catch (e) {}
    if (themeToggleBtn) {
      const moon = themeToggleBtn.querySelector('.theme-icon-moon');
      const sun = themeToggleBtn.querySelector('.theme-icon-sun');
      if (moon) moon.classList.toggle('hidden', isDark);
      if (sun) sun.classList.toggle('hidden', !isDark);
      themeToggleBtn.setAttribute('aria-pressed', String(isDark));
    }
    if (themeToggleLabel) {
      themeToggleLabel.textContent = isDark ? 'Light Mode' : 'Dark Mode';
    }
  }

  let initialTheme = 'light';
  try {
    if (localStorage.getItem('eva_theme') === 'dark') initialTheme = 'dark';
  } catch (e) {}
  applyTheme(initialTheme);

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
      applyTheme(current === 'dark' ? 'light' : 'dark');
    });
  }

  // Application State
  const STORAGE_KEY = 'eva_chat_history_v1';
  let currentSessionId = null;
  let conversationHistory = [];
  let currentAttachments = [];
  let isGenerating = false;
  let activeChatAbortController = null;
  let activeChatGenerationId = 0;
  let pendingPrompt = null;

  function cancelActiveChatStream() {
    activeChatGenerationId++;
    if (activeChatAbortController) {
      try { activeChatAbortController.abort(); } catch (e) {}
      activeChatAbortController = null;
    }
    isGenerating = false;
  }
  let isVoiceSubmission = false; // Speak aloud when user speaks via mic
  let isVoiceModeActive = false; // Toggleable via the blue voice icon button

  // Helper to remove any emojis from text
  function stripEmojis(str) {
    if (!str) return '';
    return str.replace(/\p{Extended_Pictographic}/ug, '')
              .replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/ug, '')
              .replace(/<span class="typing-cursor"><\/span>/gi, '')
              .replace(/class="typing-cursor"/gi, '');
  }

  // Helper to strip comments from code blocks (supports closed and streaming unclosed blocks)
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

  // Configure Marked Custom Renderer for Terminal Code Blocks & Tables (Atomic Single-Pass, No Flickering)
  if (window.marked) {
    const customRenderer = {
      code(codeOrToken, infoString) {
        const codeText = typeof codeOrToken === 'object' ? (codeOrToken.text || '') : (codeOrToken || '');
        const rawLang = (typeof codeOrToken === 'object' ? (codeOrToken.lang || '') : (infoString || '')).trim();
        const langMatch = rawLang.match(/^[a-zA-Z0-9_-]+/);
        const lang = langMatch ? langMatch[0] : 'code';
        const displayLang = lang.toUpperCase();

        let highlighted = escapeHtml(codeText);
        if (window.hljs) {
          try {
            if (lang && hljs.getLanguage(lang.toLowerCase())) {
              highlighted = hljs.highlight(codeText, { language: lang.toLowerCase(), ignoreIllegals: true }).value;
            } else {
              highlighted = hljs.highlightAuto(codeText).value;
            }
          } catch (e) {
            highlighted = escapeHtml(codeText);
          }
        }

        return `<div class="code-block-wrapper terminal-code-wrapper">` +
          `<div class="code-header terminal-header">` +
            `<div class="terminal-controls">` +
              `<span class="terminal-dot dot-close" title="Close"></span>` +
              `<span class="terminal-dot dot-minimize" title="Minimize"></span>` +
              `<span class="terminal-dot dot-maximize" title="Maximize"></span>` +
            `</div>` +
            `<div class="terminal-title">` +
              `<svg class="terminal-prompt-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 17 10 11 4 5"></polyline><line x1="12" y1="19" x2="20" y2="19"></line></svg>` +
              `<span class="terminal-lang-badge">${displayLang}</span>` +
            `</div>` +
            `<button class="copy-code-btn terminal-copy-btn" title="Copy code">` +
              `<svg class="copy-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>` +
              `<span class="copy-label">Copy</span>` +
            `</button>` +
          `</div>` +
          `<pre><code class="hljs language-${lang.toLowerCase()}">${highlighted}</code></pre>` +
        `</div>`;
      },
      table(headerOrToken, body) {
        if (typeof headerOrToken === 'object') {
          return `<div class="table-container"><table><thead>${headerOrToken.header || ''}</thead><tbody>${headerOrToken.rows || ''}</tbody></table></div>`;
        }
        return `<div class="table-container"><table><thead>${headerOrToken}</thead><tbody>${body}</tbody></table></div>`;
      }
    };

    if (typeof marked.use === 'function') {
      marked.use({ renderer: customRenderer });
    }
  }

  // Purge any residual typing cursor elements
  const purgeCursors = () => {
    document.querySelectorAll('.typing-cursor, [class*="typing-cursor"]').forEach(el => el.remove());
  };
  purgeCursors();
  setInterval(purgeCursors, 800);

  // ==========================================================================
  // EVA VOICE SYNTHESIS ENGINE (ElevenLabs AI Voice + Siri/Browser Fallback)
  // ==========================================================================
  class EvaVoice {
    constructor() {
      this.synth = window.speechSynthesis;
      this.voice = null;
      this.isEnabled = true; // Always enabled for natural voice responses
      this.onStateChange = null;
      this.currentAudio = null;

      if (this.synth) {
        this.initVoice();
        if (this.synth.onvoiceschanged !== undefined) {
          this.synth.onvoiceschanged = () => this.initVoice();
        }
      }
    }

    initVoice() {
      if (!this.synth) return;
      const voices = this.synth.getVoices();
      if (!voices || voices.length === 0) return;

      // Siri, Samantha (Apple/Siri voices), Jenny/Aria (Natural Windows/Google voices)
      const siriMatch = voices.find(v => 
        v.lang.startsWith('en') && (
          v.name.toLowerCase().includes('siri') || 
          v.name.toLowerCase().includes('samantha')
        )
      );
      const naturalFemale = voices.find(v => 
        v.lang.startsWith('en') && (
          v.name.toLowerCase().includes('jenny') || 
          v.name.toLowerCase().includes('aria') ||
          v.name.toLowerCase().includes('natural') ||
          v.name.toLowerCase().includes('zira') ||
          v.name.toLowerCase().includes('victoria') ||
          v.name.toLowerCase().includes('female')
        )
      );
      const anyEnglish = voices.find(v => v.lang.startsWith('en'));

      this.voice = siriMatch || naturalFemale || anyEnglish || voices[0];
    }

    cleanSpeechText(text) {
      if (!text) return '';
      const raw = stripEmojis(String(text));

      const hasCard = /<div\s+class=["']eva-(?:deck|sentry|mail-confirm|mail-list|notebook|cad|cfd|media)-card["']/i.test(raw);
      const hasTable = /(?:^|\n)[ \t]*\|[^\n]+\r?\n[ \t]*\|[ \t:|\-]+\|/m.test(raw) || /<table[\s>]/i.test(raw);
      const hasCodeBlock = /```[\s\S]*?```/.test(raw);

      let s = raw
        // Strip interactive widget cards (and any nested markup/base64 attrs)
        .replace(/<div\s+class=["']eva-(?:deck|sentry|mail-confirm|mail-list|notebook|cad|cfd|media)-card["'][^>]*>[\s\S]*?<\/div>/gi, ' ')
        // Strip HTML tables completely
        .replace(/<table[\s\S]*?<\/table>/gi, '\n\x07TABLE\x07\n')
        // Strip remaining HTML tags
        .replace(/<[^>]+>/g, ' ')
        // Strip fenced code blocks completely
        .replace(/```[\s\S]*?```/g, '\n\x07CODE\x07\n')
        // Strip Markdown pipe tables (header + separator + every consecutive pipe row)
        .replace(/(?:^|\n)[ \t]*\|[^\n]+\r?\n[ \t]*\|[ \t:|\-]+\|(?:[ \t]*\r?\n[ \t]*\|[^\n]*)*/g, '\n\x07TABLE\x07\n');

      // Condense overly verbose bullet/numbered data dumps (> 3 lines or structured Key: value items)
      const lines = s.split(/\r?\n/);
      const filteredLines = [];
      let listRun = [];
      const flushListRun = () => {
        if (listRun.length === 0) return;
        const looksLikeDataDump = listRun.length > 3 || listRun.some(l => /https?:\/\/|\(\d+\s*stars?\)|:\s*[^.]{0,40}[–-]/i.test(l));
        if (looksLikeDataDump) {
          filteredLines.push('\x07LIST\x07');
        } else {
          filteredLines.push(...listRun);
        }
        listRun = [];
      };
      for (const ln of lines) {
        if (/^\s*(?:[-*•]|\d+[.)])\s+/.test(ln)) {
          listRun.push(ln.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ''));
        } else {
          flushListRun();
          filteredLines.push(ln);
        }
      }
      flushListRun();
      s = filteredLines.join('\n');

      // Clean inline Markdown, URLs, paths, hashes, and visual-only artifacts
      s = s
        .replace(/\[([^\]]+)\]\([^\)]+\)/g, '$1') // [label](url) -> label
        .replace(/https?:\/\/\S+/g, '') // drop bare URLs
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\bcommit\s+[0-9a-f]{7,40}\b/gi, 'the latest commit')
        .replace(/\b[0-9a-f]{7,40}\b/gi, '') // skip git SHAs / long hex IDs
        .replace(/[A-Za-z]:\\[^\s]+/g, '') // skip Windows paths
        .replace(/^[ \t]*#{1,6}\s+/gm, '') // strip Markdown heading hashes
        .replace(/^[ \t]*>\s?/gm, '') // strip blockquote markers
        .replace(/[*~|]/g, ' ')
        .replace(/([A-Za-z0-9])_([A-Za-z0-9])/g, '$1 $2') // readable identifiers e.g. DS_Lab -> DS Lab
        .replace(/_+/g, ' ')
        .replace(/:\s*(?=\s*(?:\x07(?:TABLE|CODE|LIST)\x07|$))/g, '.')
        .replace(/\s*\x07(?:TABLE|CODE|LIST)\x07\s*/g, ' ')
        .replace(/\n+/g, '. ')
        .replace(/\s+([.,!?])/g, '$1')
        .replace(/\.{2,}/g, '.')
        .replace(/,\s*\./g, '.')
        .replace(/\s{2,}/g, ' ')
        .trim();

      // Add a crisp spoken cue only when stripping left almost no conversational prose
      const wordCount = s ? s.split(/\s+/).filter(Boolean).length : 0;
      if (wordCount < 6) {
        if (hasCard) return s ? `${s} Here is the interactive view on screen.` : 'Here is the interactive view on screen.';
        if (hasTable) return s ? `${s} The details are shown in the table on screen.` : 'Here are the details in the table on screen.';
        if (hasCodeBlock) return s ? `${s} I have placed the code on your screen.` : 'I have placed the code on your screen.';
      } else if (hasTable && !/screen|table|above|below/i.test(s) && wordCount < 12) {
        s = `${s} The details are shown in the table on screen.`;
      }

      // Trim cleanly at a sentence boundary so TTS stays concise and natural
      const MAX_SPOKEN_CHARS = 750;
      if (s.length > MAX_SPOKEN_CHARS) {
        const sliced = s.slice(0, MAX_SPOKEN_CHARS);
        const lastSentenceEnd = Math.max(sliced.lastIndexOf('. '), sliced.lastIndexOf('? '), sliced.lastIndexOf('! '));
        s = (lastSentenceEnd > 180 ? sliced.slice(0, lastSentenceEnd + 1) : sliced.trim() + '.').trim();
      }

      return s;
    }

    async speak(text, onStart, onEnd) {
      if (!this.isEnabled) return;
      this.stop();

      const cleanText = this.cleanSpeechText(text);
      if (!cleanText) return;

      // 1. First attempt ElevenLabs High-Definition AI voice via server
      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: cleanText })
        });

        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('audio/')) {
          const audioBlob = await res.blob();
          const audioUrl = URL.createObjectURL(audioBlob);
          const audio = new Audio(audioUrl);
          this.currentAudio = audio;

          audio.onplay = () => {
            if (onStart) onStart();
            if (this.onStateChange) this.onStateChange(true);
          };

          const handleFinish = () => {
            URL.revokeObjectURL(audioUrl);
            if (this.currentAudio === audio) {
              this.currentAudio = null;
            }
            if (this.onStateChange) this.onStateChange(false);
            if (onEnd) onEnd();
          };

          audio.onended = handleFinish;
          audio.onerror = () => {
            handleFinish();
            this.speakFallback(cleanText, onStart, onEnd);
          };

          await audio.play();
          return;
        }
      } catch (err) {
        console.warn('ElevenLabs unavailable, falling back to local speech:', err);
      }

      // 2. Fallback to local browser speech synthesis
      this.speakFallback(cleanText, onStart, onEnd);
    }

    speakFallback(cleanText, onStart, onEnd) {
      if (!this.synth) return;
      const utterance = new SpeechSynthesisUtterance(cleanText);
      if (this.voice) {
        utterance.voice = this.voice;
      }
      utterance.pitch = 1.06; // Warm, friendly Siri pitch
      utterance.rate = 1.02;  // Natural conversational tempo

      utterance.onstart = () => {
        if (onStart) onStart();
        if (this.onStateChange) this.onStateChange(true);
      };

      utterance.onend = () => {
        if (onEnd) onEnd();
        if (this.onStateChange) this.onStateChange(false);
      };

      utterance.onerror = () => {
        if (onEnd) onEnd();
        if (this.onStateChange) this.onStateChange(false);
      };

      this.synth.speak(utterance);
    }

    stop() {
      if (this.currentAudio) {
        try {
          this.currentAudio.pause();
          this.currentAudio.currentTime = 0;
        } catch (e) {}
        this.currentAudio = null;
      }
      if (this.synth) {
        this.synth.cancel();
      }
      if (this.onStateChange) this.onStateChange(false);
    }
  }

  const evaVoice = new EvaVoice();

  // ==========================================================================
  // EVA INTELLIGENT VOICE & MICROPHONE ENGINE
  // ==========================================================================
  class EvaMicEngine {
    constructor({ onSpeechActive, onTranscribing, onTranscript, onCommand }) {
      this.onSpeechActive = onSpeechActive;
      this.onTranscribing = onTranscribing;
      this.onTranscript = onTranscript;
      this.onCommand = onCommand;
      this.recognition = null;
      this.isListening = false;
      this.isRecording = false;
      this.isPaused = false;
      this.mode = 'voice';
      this.hasMicPermission = false;
      this.hasSpeechRec = 'webkitSpeechRecognition' in window || 'SpeechRecognition' in window;
      this.hasMediaRecorder = typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
      this.supported = this.hasSpeechRec || this.hasMediaRecorder;
      this.preferMediaFallback = !this.hasSpeechRec;
      this.braveChecked = false;
      this.hasReceivedSpeechResult = false;
      this.webSpeechWatchdog = null;
      this.speechBuffer = '';
      this.committedBuffer = '';
      this.basePrefix = '';
      this.silenceTimer = null;
      this.silenceDuration = 1600;

      // MediaRecorder + Live Rolling STT state
      this.mediaRecorder = null;
      this.mediaStream = null;
      this.audioChunks = [];
      this.audioContext = null;
      this.vadRafId = null;
      this.timerInterval = null;
      this.interimTimer = null;
      this.interimAbort = null;
      this.interimInFlight = false;
      this.lastTranscribedChunkCount = 0;
      this.hasSpokenInSession = false;
      this.isCurrentlySpeaking = false;
      this.recordStartTime = 0;
      this.shouldSubmitOnRecorderStop = false;
      this.pendingFinalPromise = null;

      // Passive "Hello Eva" hands-free wake word state
      this.wakeEnabled = true;
      try {
        if (localStorage.getItem('eva_wake_enabled') === 'false') {
          this.wakeEnabled = false;
        }
      } catch (e) {}
      this.wakeListening = false;
      this.wakeStream = null;
      this.wakeAudioCtx = null;
      this.wakeVadRaf = null;
      this.wakeRecorder = null;
      this.wakeChunks = [];
      this.wakeRotateTimer = null;
      this.wakeChecking = false;
      this.onWakeStatus = null;

      this.ensureBrowserDetection();
      this.initRecognition();
    }

    setWakeUI(state, label) {
      if (this.onWakeStatus) {
        this.onWakeStatus(state, label);
      }
    }

    playWakeChime() {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const now = ctx.currentTime;
        const notes = [587.33, 880]; // crisp D5 -> A5 chime
        notes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now + idx * 0.085);
          gain.gain.setValueAtTime(0.001, now + idx * 0.085);
          gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.085 + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.085 + 0.16);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + idx * 0.085);
          osc.stop(now + idx * 0.085 + 0.18);
        });
        setTimeout(() => ctx.close().catch(() => {}), 500);
      } catch (e) {}
    }

    parseWakePhrase(text) {
      if (!text) return null;
      const cleaned = String(text).trim().replace(/^[\s"'`.,!?-]+/, '');
      const m = cleaned.match(/^(?:hello|hey|hi|ok|okay)\s+eva\b[\s,.:!?-]*(.*)$/i);
      if (!m) return null;
      return (m[1] || '').trim();
    }

    stopWakeStandby() {
      this.wakeListening = false;
      if (this.wakeRotateTimer) {
        clearTimeout(this.wakeRotateTimer);
        this.wakeRotateTimer = null;
      }
      if (this.wakeVadRaf) {
        cancelAnimationFrame(this.wakeVadRaf);
        this.wakeVadRaf = null;
      }
      if (this.wakeRecorder && this.wakeRecorder.state !== 'inactive') {
        try { this.wakeRecorder.stop(); } catch (_) {}
      }
      this.wakeRecorder = null;
      this.wakeChunks = [];
      if (this.wakeAudioCtx) {
        this.wakeAudioCtx.close().catch(() => {});
        this.wakeAudioCtx = null;
      }
      if (this.wakeStream) {
        this.wakeStream.getTracks().forEach(t => t.stop());
        this.wakeStream = null;
      }
      if (this.recognition && !this.isRecording && this.isListening) {
        try { this.recognition.abort(); } catch (_) {}
        this.isListening = false;
      }
    }

    async ensureWakeStandby(fromUserGesture = false) {
      if (!this.supported || !this.wakeEnabled || this.isRecording || this.isPaused || isGenerating) return;
      if (typeof evaVoice !== 'undefined' && (evaVoice.currentAudio || (evaVoice.synth && evaVoice.synth.speaking))) return;
      if (this.wakeListening) {
        if (fromUserGesture && this.wakeAudioCtx && this.wakeAudioCtx.state === 'suspended') {
          try {
            await this.wakeAudioCtx.resume();
            this.setWakeUI('standby', 'Say "Hello Eva"');
          } catch (_) {}
        }
        return;
      }

      await this.ensureBrowserDetection();

      if (!fromUserGesture && !this.hasMicPermission && navigator.permissions?.query) {
        try {
          const perm = await navigator.permissions.query({ name: 'microphone' });
          if (perm.state === 'granted') {
            this.hasMicPermission = true;
          } else if (perm.state === 'denied') {
            this.setWakeUI('off', 'Mic blocked');
            return;
          } else {
            this.setWakeUI('needs-gesture', 'Click anywhere for "Hello Eva"');
            return;
          }
        } catch (_) {
          this.setWakeUI('needs-gesture', 'Click anywhere for "Hello Eva"');
          return;
        }
      }

      if (this.preferMediaFallback) {
        await this.startMediaWakeStandby();
      } else {
        await this.startWebSpeechWakeStandby();
      }
    }

    async startWebSpeechWakeStandby() {
      if (this.wakeListening || this.isRecording || !this.hasSpeechRec) return;
      try {
        if (!this.hasMicPermission && navigator.mediaDevices?.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          this.hasMicPermission = true;
          stream.getTracks().forEach(t => t.stop());
        }
      } catch (err) {
        this.setWakeUI('needs-gesture', 'Click to enable "Hello Eva"');
        return;
      }

      this.wakeListening = true;
      this.setWakeUI('standby', 'Say "Hello Eva"');
      this.initRecognition();
      this.restartSafe();
    }

    async startMediaWakeStandby() {
      if (this.wakeListening || this.isRecording || !this.hasMediaRecorder) return;

      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        });
        this.hasMicPermission = true;
      } catch (err) {
        this.wakeListening = false;
        this.setWakeUI(err?.name === 'NotAllowedError' ? 'off' : 'needs-gesture', 'Click to enable "Hello Eva"');
        return;
      }

      if (!this.wakeEnabled || this.isRecording || this.isPaused || isGenerating) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }

      this.wakeStream = stream;
      this.wakeListening = true;

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        this.stopWakeStandby();
        return;
      }

      const audioCtx = new AudioCtx();
      this.wakeAudioCtx = audioCtx;
      if (audioCtx.state === 'suspended') {
        try { await audioCtx.resume(); } catch (_) {}
      }
      if (audioCtx.state === 'suspended') {
        this.setWakeUI('needs-gesture', 'Click anywhere for "Hello Eva"');
      } else {
        this.setWakeUI('standby', 'Say "Hello Eva"');
      }

      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.55;
      source.connect(analyser);
      const dataArr = new Uint8Array(analyser.fftSize);
      const freqArr = new Uint8Array(analyser.frequencyBinCount);
      const binHz = (audioCtx.sampleRate || 48000) / analyser.fftSize;
      const voiceBinStart = Math.max(1, Math.floor(260 / binHz));
      const voiceBinEnd = Math.min(freqArr.length - 1, Math.ceil(3200 / binHz));

      const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
      const chosenMime = candidates.find(t => MediaRecorder.isTypeSupported?.(t)) || '';

      let noiseFloor = 0.012;
      let noiseSamples = 0;
      let noiseAccum = 0;
      const startTs = Date.now();
      let utteranceSpeaking = false;
      let speechFrames = 0;
      let lastSpeechAt = 0;
      let utteranceStartAt = 0;

      const spinSegmentRecorder = () => {
        if (!this.wakeListening || this.isRecording || !this.wakeStream) return;
        this.wakeChunks = [];
        try {
          this.wakeRecorder = chosenMime
            ? new MediaRecorder(this.wakeStream, { mimeType: chosenMime })
            : new MediaRecorder(this.wakeStream);
        } catch (_) {
          this.wakeRecorder = new MediaRecorder(this.wakeStream);
        }
        const recMime = this.wakeRecorder.mimeType || chosenMime || 'audio/webm';
        const rec = this.wakeRecorder;
        let segmentHadSpeech = false;

        rec.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            this.wakeChunks.push(ev.data);
          }
        };

        rec.onstop = async () => {
          const chunks = this.wakeChunks.slice();
          this.wakeChunks = [];
          const shouldInspect = segmentHadSpeech && this.wakeListening && !this.isRecording && !this.isPaused && !isGenerating;

          if (this.wakeListening && !this.isRecording) {
            spinSegmentRecorder();
          }

          if (!shouldInspect || !chunks.length || this.wakeChecking) return;
          const blob = new Blob(chunks, { type: recMime });
          if (blob.size < 3500) return;

          this.wakeChecking = true;
          try {
            const heardText = await this.transcribeAudioBlob(blob, recMime);
            const command = this.parseWakePhrase(heardText);
            if (command !== null && this.wakeEnabled && !this.isRecording && !isGenerating) {
              this.stopWakeStandby();
              this.playWakeChime();
              isVoiceModeActive = true;
              if (command.length > 0) {
                if (this.onCommand) this.onCommand(command, true);
              } else {
                await this.startRecording('voice');
              }
            }
          } catch (e) {
            // Ignore transient STT checks in standby
          } finally {
            this.wakeChecking = false;
          }
        };

        rec.start(250);

        if (this.wakeRotateTimer) clearTimeout(this.wakeRotateTimer);
        this.wakeRotateTimer = setTimeout(() => {
          if (!this.wakeListening || this.wakeRecorder !== rec) return;
          if (!utteranceSpeaking && rec.state === 'recording') {
            segmentHadSpeech = false;
            try { rec.stop(); } catch (_) {}
          }
        }, 4200);

        rec.__markSpeech = () => { segmentHadSpeech = true; };
      };

      spinSegmentRecorder();

      const monitorWakeVad = () => {
        if (!this.wakeListening || !this.wakeAudioCtx || this.isRecording) return;
        analyser.getByteTimeDomainData(dataArr);
        let sumSq = 0;
        for (let i = 0; i < dataArr.length; i++) {
          const norm = (dataArr[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / dataArr.length);

        analyser.getByteFrequencyData(freqArr);
        let voiceBandSum = 0;
        for (let b = voiceBinStart; b <= voiceBinEnd; b++) {
          voiceBandSum += freqArr[b];
        }
        const voiceBandAvg = voiceBandSum / Math.max(1, (voiceBinEnd - voiceBinStart + 1));

        const now = Date.now();
        if (!utteranceSpeaking) {
          if (now - startTs < 650) {
            noiseAccum += rms;
            noiseSamples++;
            noiseFloor = Math.min(0.035, noiseAccum / Math.max(1, noiseSamples));
          } else if (rms < noiseFloor * 1.8) {
            noiseFloor = Math.min(0.035, noiseFloor * 0.96 + rms * 0.04);
          }
        }

        const threshold = Math.max(0.018, noiseFloor * 3.2);
        const isVocalEnergy = rms > threshold && voiceBandAvg > 24;
        if (isVocalEnergy) {
          speechFrames++;
          if (speechFrames >= 12) {
            if (!utteranceSpeaking) {
              utteranceSpeaking = true;
              utteranceStartAt = now;
              if (this.wakeRecorder?.__markSpeech) this.wakeRecorder.__markSpeech();
            }
            lastSpeechAt = now;
          }
        } else {
          speechFrames = Math.max(0, speechFrames - 1);
          if (
            utteranceSpeaking &&
            ((now - lastSpeechAt > 950 && now - utteranceStartAt > 500) || (now - utteranceStartAt > 6500))
          ) {
            utteranceSpeaking = false;
            speechFrames = 0;
            if (this.wakeRecorder && this.wakeRecorder.state === 'recording') {
              try { this.wakeRecorder.stop(); } catch (_) {}
            }
          }
        }
        this.wakeVadRaf = requestAnimationFrame(monitorWakeVad);
      };
      this.wakeVadRaf = requestAnimationFrame(monitorWakeVad);
    }

    async ensureBrowserDetection() {
      if (this.braveChecked) return;
      this.braveChecked = true;
      if (navigator.brave && typeof navigator.brave.isBrave === 'function') {
        try {
          if (await navigator.brave.isBrave()) {
            this.preferMediaFallback = true;
          }
        } catch (e) {}
      }
    }

    initRecognition() {
      if (!this.hasSpeechRec) return;
      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
      try {
        this.recognition = new SpeechRec();
        this.recognition.continuous = true;
        this.recognition.interimResults = true;
        this.recognition.lang = navigator.language || 'en-US';
        this.setupListeners();
      } catch (e) {
        console.warn('SpeechRecognition init error:', e);
        this.preferMediaFallback = true;
      }
    }

    combineWithPrefix(spokenText) {
      const prefix = (this.basePrefix || '').trim();
      const spoken = (spokenText || '').trim();
      if (!prefix) return spoken;
      if (!spoken) return prefix;
      return `${prefix} ${spoken}`;
    }

    setupListeners() {
      if (!this.recognition) return;

      this.recognition.onstart = () => {
        this.isListening = true;
      };

      this.recognition.onresult = (event) => {
        if (this.isPaused || isGenerating) return;

        const pieces = [];
        for (let i = 0; i < event.results.length; ++i) {
          const piece = (event.results[i]?.[0]?.transcript || '').trim();
          if (piece) pieces.push(piece);
        }

        const liveChunk = pieces.join(' ').trim();
        if (!liveChunk) return;

        this.hasReceivedSpeechResult = true;
        if (this.webSpeechWatchdog) {
          clearTimeout(this.webSpeechWatchdog);
          this.webSpeechWatchdog = null;
        }

        if (typeof evaVoice !== 'undefined' && evaVoice) {
          if (evaVoice.currentAudio || (evaVoice.synth && evaVoice.synth.speaking)) {
            evaVoice.stop();
          }
        }

        if (this.isRecording) {
          const fullSpoken = [this.committedBuffer, liveChunk].filter(Boolean).join(' ').trim();
          this.speechBuffer = fullSpoken;
          if (this.onTranscript) {
            this.onTranscript(this.mode === 'dictate' ? this.combineWithPrefix(fullSpoken) : fullSpoken);
          }
          if (this.mode === 'voice') {
            this.resetSilenceTimer();
          }
          return;
        }

        const command = this.parseWakePhrase(liveChunk);
        if (command !== null) {
          this.mode = 'voice';
          this.isRecording = true;
          this.committedBuffer = '';
          this.basePrefix = '';
          isVoiceModeActive = true;
          this.playWakeChime();
          if (this.onSpeechActive) this.onSpeechActive(true, 'voice', '');
          this.speechBuffer = command;
          if (this.onTranscript) {
            this.onTranscript(command || '');
          }
          this.resetSilenceTimer();
        }
      };

      this.recognition.onerror = (e) => {
        console.warn('SpeechRecognition error:', e.error);
        if (e.error === 'not-allowed') {
          this.hasMicPermission = false;
          this.stopRecording(false);
          this.stopWakeStandby();
          this.setWakeUI('off', 'Mic blocked');
          alert('Microphone access was blocked. Please allow microphone permissions in your browser address bar.');
          return;
        }
        if (['network', 'service-not-allowed', 'language-not-supported', 'audio-capture'].includes(e.error)) {
          const wasWake = this.wakeListening && !this.isRecording;
          this.switchToMediaFallback();
          if (wasWake) {
            this.wakeListening = false;
            this.startMediaWakeStandby();
          }
          return;
        }
        if ((this.isRecording || this.wakeListening) && !this.isPaused && !isGenerating && !this.preferMediaFallback) {
          setTimeout(() => {
            if ((this.isRecording || this.wakeListening) && !this.mediaRecorder) this.restartSafe();
          }, 300);
        }
      };

      this.recognition.onend = () => {
        this.isListening = false;
        if (this.isRecording && this.speechBuffer) {
          this.committedBuffer = this.speechBuffer;
        }
        if ((this.isRecording || this.wakeListening) && !this.isPaused && !isGenerating && !this.preferMediaFallback && !this.mediaRecorder) {
          setTimeout(() => {
            if ((this.isRecording || this.wakeListening) && !this.mediaRecorder) this.restartSafe();
          }, 200);
        }
      };
    }

    switchToMediaFallback() {
      this.preferMediaFallback = true;
      if (this.webSpeechWatchdog) {
        clearTimeout(this.webSpeechWatchdog);
        this.webSpeechWatchdog = null;
      }
      if (this.recognition) {
        try { this.recognition.abort(); } catch (_) {}
      }
      this.isListening = false;
      if (this.isRecording && this.hasMediaRecorder && !this.mediaRecorder) {
        this.startMediaRecording(this.mode);
      }
    }

    restartSafe() {
      if (!this.recognition || this.isListening || this.isPaused || isGenerating || this.preferMediaFallback) return;
      try {
        this.recognition.start();
        this.isListening = true;
      } catch (e) {}
    }

    resetSilenceTimer() {
      if (this.silenceTimer) clearTimeout(this.silenceTimer);
      if (this.mode !== 'voice') return;
      this.silenceTimer = setTimeout(() => {
        this.handleSilenceElapsed();
      }, this.silenceDuration);
    }

    handleSilenceElapsed() {
      if (!this.isRecording || isGenerating || this.mode !== 'voice') return;
      if (this.mediaRecorder) {
        this.stopRecording(true);
        return;
      }
      const finalPrompt = this.speechBuffer.trim();
      if (!finalPrompt) return;
      this.stopRecording(true);
    }

    async toggleRecording(mode = 'voice') {
      if (this.isRecording) {
        const shouldSubmit = this.mode === 'voice';
        this.stopRecording(shouldSubmit);
      } else {
        await this.startRecording(mode);
      }
    }

    cleanupMediaResources() {
      if (this.vadRafId) {
        cancelAnimationFrame(this.vadRafId);
        this.vadRafId = null;
      }
      if (this.timerInterval) {
        clearInterval(this.timerInterval);
        this.timerInterval = null;
      }
      if (this.interimTimer) {
        clearInterval(this.interimTimer);
        this.interimTimer = null;
      }
      if (this.interimAbort) {
        try { this.interimAbort.abort(); } catch (_) {}
        this.interimAbort = null;
      }
      this.interimInFlight = false;
      if (this.audioContext) {
        this.audioContext.close().catch(() => {});
        this.audioContext = null;
      }
      if (this.mediaStream) {
        this.mediaStream.getTracks().forEach(track => track.stop());
        this.mediaStream = null;
      }
      this.mediaRecorder = null;
    }

    async transcribeAudioBlob(blob, mimeType, signal = undefined) {
      const fd = new FormData();
      const ext = mimeType.includes('mp4') ? 'm4a' : (mimeType.includes('ogg') ? 'ogg' : 'webm');
      fd.append('audio', blob, `speech.${ext}`);
      const res = await fetch('/api/stt', { method: 'POST', body: fd, signal });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || `STT HTTP ${res.status}`);
      }
      return (data?.text || '').trim();
    }

    async startMediaRecording(mode = 'dictate') {
      if (!this.hasMediaRecorder) {
        alert('Speech-to-text is not supported in this browser.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        });
        this.hasMicPermission = true;
        this.mediaStream = stream;
      } catch (err) {
        console.warn('Microphone permission rejected:', err);
        this.isRecording = false;
        if (this.onSpeechActive) this.onSpeechActive(false, mode, '');
        alert('Please allow microphone access in your browser to use Speech-to-Text.');
        return;
      }

      const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
      const chosenMime = candidates.find(t => MediaRecorder.isTypeSupported?.(t)) || '';
      this.audioChunks = [];
      this.lastTranscribedChunkCount = 0;
      this.hasSpokenInSession = false;
      this.isCurrentlySpeaking = false;
      this.recordStartTime = Date.now();
      this.shouldSubmitOnRecorderStop = (mode === 'voice');

      try {
        this.mediaRecorder = chosenMime
          ? new MediaRecorder(this.mediaStream, { mimeType: chosenMime })
          : new MediaRecorder(this.mediaStream);
      } catch (e) {
        this.mediaRecorder = new MediaRecorder(this.mediaStream);
      }

      const recorderMime = this.mediaRecorder.mimeType || chosenMime || 'audio/webm';
      this.mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          this.audioChunks.push(ev.data);
        }
      };

      this.mediaRecorder.onstop = () => {
        const chunks = this.audioChunks.slice();
        const shouldSubmit = this.shouldSubmitOnRecorderStop;
        const activeMode = this.mode;
        this.cleanupMediaResources();

        const finalize = (async () => {
          if (!chunks.length) {
            if (this.onTranscribing) this.onTranscribing(false, activeMode, 'empty');
            return '';
          }

          const blob = new Blob(chunks, { type: recorderMime });
          if (blob.size < 300) {
            if (this.onTranscribing) this.onTranscribing(false, activeMode, 'empty');
            return '';
          }

          if (this.onTranscribing) this.onTranscribing(true, activeMode, '');
          let submittedCommand = false;
          try {
            const transcribed = await this.transcribeAudioBlob(blob, recorderMime);
            const resolved = transcribed || this.speechBuffer.trim();
            if (resolved) {
              this.speechBuffer = resolved;
              if (activeMode === 'dictate') {
                const combined = this.combineWithPrefix(resolved);
                if (this.onTranscript) this.onTranscript(combined);
              } else if (shouldSubmit && this.onCommand) {
                submittedCommand = true;
                this.onCommand(resolved, true);
              } else if (this.onTranscript) {
                this.onTranscript(resolved);
              }
              if (this.onTranscribing) this.onTranscribing(false, activeMode, '');
              return resolved;
            }
            if (this.onTranscribing) this.onTranscribing(false, activeMode, 'empty');
            return '';
          } catch (err) {
            console.error('STT transcription error:', err);
            const fallbackText = this.speechBuffer.trim();
            if (fallbackText && activeMode === 'dictate' && this.onTranscript) {
              this.onTranscript(this.combineWithPrefix(fallbackText));
            } else if (fallbackText && shouldSubmit && this.onCommand) {
              submittedCommand = true;
              this.onCommand(fallbackText, true);
            } else if (this.onTranscribing) {
              this.onTranscribing(false, activeMode, err.message || 'error');
            }
            return fallbackText;
          } finally {
            this.speechBuffer = '';
            this.pendingFinalPromise = null;
            if (!submittedCommand) {
              setTimeout(() => {
                if (!this.isRecording && !isGenerating) this.ensureWakeStandby(false);
              }, 350);
            }
          }
        })();

        this.pendingFinalPromise = finalize;
      };

      // Live rolling preview every 1.6s so dictated words appear while speaking
      this.interimTimer = setInterval(async () => {
        if (!this.isRecording || !this.mediaRecorder || this.interimInFlight) return;
        if (!this.hasSpokenInSession && (Date.now() - this.recordStartTime) < 2200) return;
        if (this.audioChunks.length <= this.lastTranscribedChunkCount || this.audioChunks.length < 2) return;

        const snapCount = this.audioChunks.length;
        const snapBlob = new Blob(this.audioChunks.slice(), { type: recorderMime });
        if (snapBlob.size < 1200) return;

        this.interimInFlight = true;
        this.lastTranscribedChunkCount = snapCount;
        this.interimAbort = new AbortController();
        try {
          const liveText = await this.transcribeAudioBlob(snapBlob, recorderMime, this.interimAbort.signal);
          if (liveText && this.isRecording) {
            this.speechBuffer = liveText;
            if (this.onTranscript) {
              this.onTranscript(this.mode === 'dictate' ? this.combineWithPrefix(liveText) : liveText);
            }
          }
        } catch (e) {
          // Ignore aborts or transient rolling chunk errors; final pass runs on stop
        } finally {
          this.interimInFlight = false;
          this.interimAbort = null;
        }
      }, 1600);

      // Live elapsed timer + speaking badge update
      this.timerInterval = setInterval(() => {
        if (!this.isRecording || !this.onSpeechActive) return;
        const secs = Math.floor((Date.now() - this.recordStartTime) / 1000);
        const mm = Math.floor(secs / 60);
        const ss = String(secs % 60).padStart(2, '0');
        const label = this.isCurrentlySpeaking ? `${mm}:${ss} • Hearing speech` : `${mm}:${ss}`;
        this.onSpeechActive(true, this.mode, label);
      }, 350);

      // Adaptive noise-floor Voice Activity Detection (works even on quiet laptop mics)
      if (window.AudioContext || window.webkitAudioContext) {
        try {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          this.audioContext = new AudioCtx();
          const source = this.audioContext.createMediaStreamSource(this.mediaStream);
          const analyser = this.audioContext.createAnalyser();
          analyser.fftSize = 1024;
          analyser.smoothingTimeConstant = 0.55;
          source.connect(analyser);
          const dataArr = new Uint8Array(analyser.fftSize);
          const freqArr = new Uint8Array(analyser.frequencyBinCount);
          const binHz = (this.audioContext.sampleRate || 48000) / analyser.fftSize;
          const voiceBinStart = Math.max(1, Math.floor(260 / binHz));
          const voiceBinEnd = Math.min(freqArr.length - 1, Math.ceil(3200 / binHz));
          let noiseFloor = 0.012;
          let noiseSamples = 0;
          let noiseAccum = 0;
          let speechFrames = 0;
          let lastSpeechAt = Date.now();

          const monitorVad = () => {
            if (!this.isRecording || !this.mediaRecorder) return;
            analyser.getByteTimeDomainData(dataArr);
            let sumSq = 0;
            for (let i = 0; i < dataArr.length; i++) {
              const norm = (dataArr[i] - 128) / 128;
              sumSq += norm * norm;
            }
            const rms = Math.sqrt(sumSq / dataArr.length);

            analyser.getByteFrequencyData(freqArr);
            let voiceBandSum = 0;
            for (let b = voiceBinStart; b <= voiceBinEnd; b++) {
              voiceBandSum += freqArr[b];
            }
            const voiceBandAvg = voiceBandSum / Math.max(1, (voiceBinEnd - voiceBinStart + 1));

            const now = Date.now();

            if (!this.hasSpokenInSession) {
              if (now - this.recordStartTime < 450) {
                noiseAccum += rms;
                noiseSamples++;
                noiseFloor = Math.min(0.035, noiseAccum / Math.max(1, noiseSamples));
              } else if (rms < noiseFloor * 1.7) {
                noiseFloor = Math.min(0.035, noiseFloor * 0.96 + rms * 0.04);
              }
            }

            const threshold = Math.max(0.013, noiseFloor * 2.65);
            if (rms > threshold && voiceBandAvg > 20) {
              speechFrames++;
              if (speechFrames >= 7) {
                this.hasSpokenInSession = true;
                this.isCurrentlySpeaking = true;
                lastSpeechAt = now;
              }
            } else {
              speechFrames = Math.max(0, speechFrames - 1);
              if (now - lastSpeechAt > 350) this.isCurrentlySpeaking = false;
              if (this.mode === 'voice' && !this.hasSpokenInSession && now - this.recordStartTime > 8000) {
                this.stopRecording(false);
                return;
              }
              if (
                this.mode === 'voice' &&
                this.hasSpokenInSession &&
                now - lastSpeechAt > this.silenceDuration &&
                now - this.recordStartTime > 1000
              ) {
                this.stopRecording(true);
                return;
              }
            }
            this.vadRafId = requestAnimationFrame(monitorVad);
          };
          this.vadRafId = requestAnimationFrame(monitorVad);
        } catch (e) {}
      }

      this.mediaRecorder.start(250);
    }

    async startRecording(mode = 'voice') {
      if (!this.supported) {
        alert('Speech-to-text is not supported in this browser.');
        return;
      }

      await this.ensureBrowserDetection();
      this.stopWakeStandby();

      this.mode = mode;
      this.isRecording = true;
      this.isPaused = false;
      this.speechBuffer = '';
      this.committedBuffer = '';
      this.hasReceivedSpeechResult = false;
      this.basePrefix = mode === 'dictate' ? (messageInput?.value || '') : '';

      if (this.onSpeechActive) this.onSpeechActive(true, mode, '');

      if (this.preferMediaFallback) {
        await this.startMediaRecording(mode);
        return;
      }

      try {
        if (!this.hasMicPermission && navigator.mediaDevices?.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          this.hasMicPermission = true;
          stream.getTracks().forEach(track => track.stop());
        }
      } catch (err) {
        console.warn('Microphone permission rejected:', err);
        this.isRecording = false;
        if (this.onSpeechActive) this.onSpeechActive(false, mode, '');
        alert('Please allow microphone access in your browser to speak with Eva.');
        return;
      }

      if (this.recognition) {
        try {
          this.recognition.abort();
        } catch (e) {}
        this.isListening = false;
        setTimeout(() => {
          if (!this.isRecording) return;
          this.initRecognition();
          this.restartSafe();
          // Watchdog: if cloud WebSpeech produces nothing or stalls within 2.5s, upgrade automatically
          if (this.webSpeechWatchdog) clearTimeout(this.webSpeechWatchdog);
          this.webSpeechWatchdog = setTimeout(() => {
            if (this.isRecording && !this.hasReceivedSpeechResult && this.hasMediaRecorder && !this.mediaRecorder) {
              this.switchToMediaFallback();
            }
          }, 2500);
        }, 80);
      }
    }

    stopRecording(shouldSubmit = false) {
      if (this.silenceTimer) {
        clearTimeout(this.silenceTimer);
        this.silenceTimer = null;
      }
      if (this.webSpeechWatchdog) {
        clearTimeout(this.webSpeechWatchdog);
        this.webSpeechWatchdog = null;
      }
      if (this.interimAbort) {
        try { this.interimAbort.abort(); } catch (_) {}
        this.interimAbort = null;
      }

      const activeMode = this.mode;
      this.isRecording = false;

      if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
        this.shouldSubmitOnRecorderStop = Boolean(shouldSubmit);
        if (this.onSpeechActive) this.onSpeechActive(false, activeMode, '');
        try {
          this.mediaRecorder.stop();
        } catch (e) {
          this.cleanupMediaResources();
        }
        return;
      }

      const promptToRun = this.speechBuffer.trim();
      if (this.recognition) {
        try {
          this.recognition.stop();
        } catch (e) {}
      }
      this.isListening = false;

      if (this.onSpeechActive) this.onSpeechActive(false, activeMode, '');

      if (shouldSubmit && promptToRun.length > 0 && this.onCommand) {
        const finalText = activeMode === 'dictate' ? this.combineWithPrefix(promptToRun) : promptToRun;
        this.onCommand(finalText, activeMode === 'voice');
      } else {
        if (activeMode === 'dictate' && messageInput) {
          messageInput.focus();
        }
        setTimeout(() => {
          if (!this.isRecording && !isGenerating) this.ensureWakeStandby(false);
        }, 350);
      }
      this.speechBuffer = '';
      this.committedBuffer = '';
    }

    async stopAndWait() {
      if (!this.isRecording) return;
      this.stopRecording(false);
      await new Promise(r => setTimeout(r, 60));
      if (this.pendingFinalPromise) {
        await this.pendingFinalPromise;
      }
    }

    pause() {
      this.isPaused = true;
      if (this.silenceTimer) {
        clearTimeout(this.silenceTimer);
        this.silenceTimer = null;
      }
      if (this.recognition && this.isListening) {
        try {
          this.recognition.stop();
        } catch (e) {}
      }
      this.isListening = false;
    }

    resume() {
      this.isPaused = false;
      if (this.isRecording && !this.preferMediaFallback && !this.mediaRecorder) {
        this.restartSafe();
      }
    }
  }

  const micEngine = new EvaMicEngine({
    onSpeechActive: (active, mode = 'voice', elapsed = '') => {
      const orbContainer = document.querySelector('.orb-container');
      const inputBar = document.querySelector('.input-bar');
      if (active) {
        micEngine.setWakeUI('active-cmd', mode === 'dictate' ? 'Dictating...' : 'Listening...');
      } else if (micEngine.wakeListening) {
        micEngine.setWakeUI('standby', 'Say "Hello Eva"');
      }
      if (sttBtn) {
        sttBtn.classList.toggle('dictating', active && mode === 'dictate');
        sttBtn.setAttribute('title', active && mode === 'dictate' ? 'Click to stop & finalize dictation' : 'Speech to Text (Dictate into input)');
      }
      if (voiceModeBtn) {
        if (active && mode === 'voice') {
          voiceModeBtn.classList.add('active', 'listening');
          voiceModeBtn.setAttribute('title', 'Listening... Click to send voice');
        } else {
          voiceModeBtn.classList.remove('listening');
          if (isVoiceModeActive) {
            voiceModeBtn.classList.add('active');
            voiceModeBtn.setAttribute('title', 'Voice Mode Enabled • Click to speak');
          } else {
            voiceModeBtn.classList.remove('active');
            voiceModeBtn.setAttribute('title', 'Voice Chat Mode (Speak & Auto-Send)');
          }
        }
      }
      if (active) {
        if (orbContainer && mode === 'voice') orbContainer.classList.add('listening');
        if (inputBar) inputBar.classList.add('listening');
        const suffix = elapsed ? ` (${elapsed})` : '';
        messageInput.placeholder = mode === 'dictate'
          ? `Dictating${suffix}... Speak clearly, click wave icon when done`
          : `Listening${suffix}... Speak now`;
      } else {
        if (orbContainer) orbContainer.classList.remove('listening');
        if (inputBar) inputBar.classList.remove('listening');
        messageInput.placeholder = 'Ask Eva';
      }
    },
    onTranscribing: (loading, mode = 'dictate', statusReason = '') => {
      if (sttBtn) sttBtn.classList.toggle('transcribing', loading && mode === 'dictate');
      if (loading) {
        messageInput.placeholder = 'Finalizing speech...';
      } else if (!micEngine.isRecording) {
        if (statusReason === 'empty' && !messageInput.value.trim()) {
          messageInput.placeholder = 'No speech detected — try speaking closer to your mic';
          setTimeout(() => {
            if (!micEngine.isRecording && messageInput.placeholder.startsWith('No speech')) {
              messageInput.placeholder = 'Ask Eva';
            }
          }, 2600);
        } else if (statusReason && statusReason !== 'empty') {
          messageInput.placeholder = `Speech error: ${statusReason.slice(0, 60)}`;
          setTimeout(() => {
            if (!micEngine.isRecording && messageInput.placeholder.startsWith('Speech error')) {
              messageInput.placeholder = 'Ask Eva';
            }
          }, 3000);
        } else {
          messageInput.placeholder = 'Ask Eva';
        }
        if (messageInput) messageInput.focus();
      }
    },
    onTranscript: (liveText) => {
      messageInput.value = liveText;
      adjustTextareaHeight();
      toggleSendButton();
    },
    onCommand: (command, isVoice) => {
      messageInput.value = command;
      adjustTextareaHeight();
      handleSubmit(isVoice);
    }
  });

  // Boot hands-free "Hello Eva" standby immediately on load (plus 1st-gesture unlock if browser pauses audio)
  micEngine.ensureWakeStandby(false);
  const unlockWakeOnFirstGesture = () => {
    micEngine.ensureWakeStandby(true);
  };
  document.addEventListener('pointerdown', unlockWakeOnFirstGesture, { once: true, capture: true });
  document.addEventListener('keydown', unlockWakeOnFirstGesture, { once: true, capture: true });

  // Speech-to-Text Dictate Button (types speech straight into Ask Eva box)
  if (sttBtn) {
    sttBtn.addEventListener('click', async () => {
      if (evaVoice.currentAudio || (evaVoice.synth && evaVoice.synth.speaking)) {
        evaVoice.stop();
      }
      await micEngine.toggleRecording('dictate');
    });
  }

  // Blue Voice Mode Button in Input Bar
  if (voiceModeBtn) {
    voiceModeBtn.addEventListener('click', async () => {
      if (evaVoice.currentAudio || (evaVoice.synth && evaVoice.synth.speaking)) {
        evaVoice.stop();
        return;
      }

      isVoiceModeActive = true;
      await micEngine.toggleRecording('voice');
    });
  }

  // Clicking on orb starts voice listening mode
  const orbContainerEl = document.querySelector('.orb-container');
  if (orbContainerEl) {
    orbContainerEl.style.cursor = 'pointer';
    orbContainerEl.setAttribute('title', 'Click to speak to Eva or say "Hi Eva"');
    orbContainerEl.addEventListener('click', async () => {
      isVoiceModeActive = true;
      if (voiceModeBtn) voiceModeBtn.classList.add('active');
      await micEngine.startRecording('voice');
    });
  }

  // Pause listening while Eva speaks her response to prevent feedback loop, then resume "Hello Eva"
  evaVoice.onStateChange = (isSpeaking) => {
    if (isSpeaking) {
      micEngine.pause();
      micEngine.stopWakeStandby();
    } else {
      setTimeout(() => {
        micEngine.resume();
        micEngine.ensureWakeStandby(false);
      }, 450);
    }
  };

  // Configure Markdown Parser
  if (window.marked) {
    marked.setOptions({
      breaks: true,
      gfm: true
    });
  }


  // ==========================================================================
  // 2. DYNAMIC TIME-AWARE GREETING
  // ==========================================================================
  let ownerDisplayName = '';

  function updateGreeting() {
    const hour = new Date().getHours();
    let base = 'Good evening';
    if (hour >= 4 && hour < 12) {
      base = 'Good morning';
    } else if (hour >= 12 && hour < 17) {
      base = 'Good afternoon';
    }
    greetingText.textContent = ownerDisplayName ? `${base}, ${ownerDisplayName}.` : `${base}.`;
  }
  updateGreeting();

  fetch('/api/status')
    .then(r => (r.ok ? r.json() : null))
    .then(data => {
      if (data && typeof data.ownerName === 'string' && data.ownerName.trim()) {
        ownerDisplayName = data.ownerName.trim();
        updateGreeting();
      }
    })
    .catch(() => {});

  // ==========================================================================
  // 3. LOCAL STORAGE & SYNC ENGINE FOR CHAT HISTORY
  // ==========================================================================
  function getStoredSessions() {
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      return data ? JSON.parse(data) : [];
    } catch (e) {
      console.warn('Error reading from localStorage:', e);
      return [];
    }
  }

  function trimHeavyMediaForLocalStorage(sessions) {
    return (Array.isArray(sessions) ? sessions : []).map(sess => ({
      ...sess,
      messages: (Array.isArray(sess.messages) ? sess.messages : []).map(msg => {
        if (!msg || typeof msg !== 'object') return msg;
        const scrubFile = (f) => {
          if (!f || typeof f !== 'object') return f;
          if (typeof f.base64 === 'string' && f.base64.length > 120000) {
            const { base64: _omit, ...meta } = f;
            return meta;
          }
          return f;
        };
        const nextMsg = { ...msg };
        if (Array.isArray(nextMsg.files)) nextMsg.files = nextMsg.files.map(scrubFile);
        if (nextMsg.file) nextMsg.file = scrubFile(nextMsg.file);
        return nextMsg;
      })
    }));
  }

  function saveStoredSessions(sessions, syncSession = null) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
    } catch (e) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(trimHeavyMediaForLocalStorage(sessions)));
      } catch (innerErr) {
        console.warn('Error saving compact sessions to localStorage:', innerErr);
      }
    }

    renderChatHistory();
    if (syncSession) {
      fetch('/api/chats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(syncSession)
      }).catch(() => {});
    }
  }

  async function initRealtimeChatSync() {
    try {
      const res = await fetch('/api/chats');
      if (res.ok) {
        const data = await res.json();
        const serverChats = Array.isArray(data.chats) ? data.chats : [];
        const localChats = getStoredSessions();
        if (serverChats.length === 0 && localChats.length > 0) {
          for (const s of localChats.slice(0, 20)) {
            await fetch('/api/chats', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(s)
            }).catch(() => {});
          }
        } else if (serverChats.length > 0) {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(serverChats));
          renderChatHistory();
        }
      }
    } catch (e) {}

    if (typeof window.EventSource !== 'undefined') {
      try {
        const es = new EventSource('/api/chats/stream');
        es.onmessage = (evt) => {
          try {
            const payload = JSON.parse(evt.data);
            if (payload.type === 'sync' && Array.isArray(payload.chats)) {
              localStorage.setItem(STORAGE_KEY, JSON.stringify(payload.chats));
              renderChatHistory();
            }
          } catch (e) {}
        };
      } catch (e) {}
    }
  }

  function saveCurrentChat() {
    if (!conversationHistory || conversationHistory.length === 0) return;

    const sessions = getStoredSessions();
    const firstUserMsg = conversationHistory.find(m => m.role === 'user');
    const autoTitle = firstUserMsg 
      ? firstUserMsg.content.slice(0, 36) + (firstUserMsg.content.length > 36 ? '...' : '') 
      : 'Conversation';

    let targetSession = null;
    if (!currentSessionId) {
      currentSessionId = 'session_' + Date.now();
      targetSession = {
        id: currentSessionId,
        title: autoTitle,
        updatedAt: Date.now(),
        messages: conversationHistory
      };
      sessions.unshift(targetSession);
    } else {
      const existing = sessions.find(s => s.id === currentSessionId);
      if (existing) {
        existing.messages = conversationHistory;
        existing.updatedAt = Date.now();
        if (!existing.title || existing.title === 'Conversation') {
          existing.title = autoTitle;
        }
        targetSession = existing;
      } else {
        targetSession = {
          id: currentSessionId,
          title: autoTitle,
          updatedAt: Date.now(),
          messages: conversationHistory
        };
        sessions.unshift(targetSession);
      }
    }

    saveStoredSessions(sessions, targetSession);
  }

  function renderChatHistory() {
    const sessions = getStoredSessions();
    chatHistoryList.innerHTML = '';

    if (sessions.length === 0) {
      chatHistoryList.innerHTML = `
        <div class="history-empty-state">
          <p>No saved conversations yet.</p>
          <span>Your chats are stored locally and synced automatically.</span>
        </div>
      `;
      return;
    }

    sessions.forEach(session => {
      const item = document.createElement('div');
      item.className = 'chat-history-item' + (session.id === currentSessionId ? ' active' : '');
      item.setAttribute('data-id', session.id);

      item.innerHTML = `
        <div class="chat-item-content">
          <svg class="chat-item-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
          </svg>
          <span class="chat-item-title" title="${escapeHtml(session.title)}">${escapeHtml(session.title)}</span>
        </div>
        <button class="chat-item-del-btn" title="Delete conversation" aria-label="Delete">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"></polyline>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
          </svg>
        </button>
      `;

      // Select chat
      item.querySelector('.chat-item-content').addEventListener('click', () => {
        loadChatSession(session.id);
        closeSidebar();
      });

      // Delete chat
      item.querySelector('.chat-item-del-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        deleteChatSession(session.id);
      });

      chatHistoryList.appendChild(item);
    });
  }

  function loadChatSession(sessionId) {
    cancelActiveChatStream();
    evaVoice.stop();
    toggleSendButton();
    const sessions = getStoredSessions();
    const session = sessions.find(s => s.id === sessionId);
    if (!session) return;

    currentSessionId = session.id;
    conversationHistory = [...session.messages];

    // Transition to chat view
    heroSection.classList.add('hidden');
    chatSection.classList.remove('hidden');
    topNav.classList.add('in-chat');

    // Render messages
    messagesContainer.innerHTML = '';
    conversationHistory.forEach(msg => {
      if (msg.role === 'user') {
        appendUserMessage(msg.content, msg.files || msg.file || null);
      } else {
        const { bubble } = createAssistantMessagePlaceholder();
        renderMarkdown(bubble, msg.content, true);
      }
    });

    renderChatHistory();
    scrollToBottom();
  }

  function deleteChatSession(sessionId) {
    let sessions = getStoredSessions();
    sessions = sessions.filter(s => s.id !== sessionId);
    saveStoredSessions(sessions);
    fetch(`/api/chats/${encodeURIComponent(sessionId)}`, { method: 'DELETE' }).catch(() => {});

    if (currentSessionId === sessionId) {
      startNewChat();
    }
  }

  function clearAllChatHistory() {
    if (confirm('Are you sure you want to delete all saved conversations?')) {
      localStorage.removeItem(STORAGE_KEY);
      fetch('/api/chats', { method: 'DELETE' }).catch(() => {});
      startNewChat();
      renderChatHistory();
    }
  }

  clearHistoryBtn.addEventListener('click', clearAllChatHistory);
  renderChatHistory();
  initRealtimeChatSync();

  // ==========================================================================
  // 4. SIDEBAR TOGGLE & NAVIGATION
  // ==========================================================================
  function openSidebar() {
    chatSidebar.classList.add('open');
    sidebarBackdrop.classList.remove('hidden');
    requestAnimationFrame(() => sidebarBackdrop.classList.add('active'));
  }

  function closeSidebar() {
    chatSidebar.classList.remove('open');
    sidebarBackdrop.classList.remove('active');
    setTimeout(() => {
      if (!chatSidebar.classList.contains('open')) {
        sidebarBackdrop.classList.add('hidden');
      }
    }, 250);
  }

  toggleSidebarBtn.addEventListener('click', () => {
    if (chatSidebar.classList.contains('open')) {
      closeSidebar();
    } else {
      openSidebar();
    }
  });

  closeSidebarBtn.addEventListener('click', closeSidebar);
  sidebarBackdrop.addEventListener('click', closeSidebar);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && chatSidebar.classList.contains('open')) {
      closeSidebar();
    }
  });

  function startNewChat() {
    cancelActiveChatStream();
    evaVoice.stop();
    currentSessionId = null;
    conversationHistory = [];
    currentAttachments = [];
    renderAttachmentPreviews();
    messagesContainer.innerHTML = '';
    chatSection.classList.add('hidden');
    heroSection.classList.remove('hidden');
    topNav.classList.remove('in-chat');
    messageInput.value = '';
    adjustTextareaHeight();
    updateGreeting();
    renderChatHistory();
    closeSidebar();
  }

  newChatBtn.addEventListener('click', startNewChat);
  sidebarNewChatBtn.addEventListener('click', startNewChat);

  // ==========================================================================
  // 5. INPUT HANDLING & AUTO-GROW
  // ==========================================================================
  function adjustTextareaHeight() {
    messageInput.style.height = 'auto';
    const newHeight = Math.min(messageInput.scrollHeight, 130);
    messageInput.style.height = newHeight + 'px';
    if (messageInput.scrollHeight > 130) {
      messageInput.style.overflowY = 'auto';
    } else {
      messageInput.style.overflowY = 'hidden';
    }
    toggleSendButton();
  }

  function toggleSendButton() {
    const hasText = messageInput.value.trim().length > 0;
    const hasFile = currentAttachments.length > 0;
    if ((hasText || hasFile) && !isGenerating) {
      sendBtn.classList.remove('disabled');
      sendBtn.disabled = false;
    } else {
      sendBtn.classList.add('disabled');
      sendBtn.disabled = true;
    }
  }

  messageInput.addEventListener('input', adjustTextareaHeight);

  messageInput.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (micEngine.isRecording) {
        await micEngine.stopAndWait();
      }
      if (!sendBtn.disabled) {
        handleSubmit();
      }
    }
  });

  // ==========================================================================
  // 6. FILE UPLOADS, CLIPBOARD PASTE & DRAG-AND-DROP (Multiple Files)
  // ==========================================================================
  attachBtn.addEventListener('click', () => {
    fileInput.click();
  });

  fileInput.addEventListener('change', async (e) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    await handleFileUpload(files);
    fileInput.value = '';
  });

  function renderAttachmentPreviews() {
    attachmentPreview.innerHTML = '';
    if (currentAttachments.length === 0) {
      attachmentPreview.classList.add('hidden');
      return;
    }

    attachmentPreview.classList.remove('hidden');

    currentAttachments.forEach((att, index) => {
      const chip = document.createElement('div');
      chip.className = 'file-chip';

      const isImg = att.mimeType && att.mimeType.startsWith('image/');
      const isVid = att.mimeType && att.mimeType.startsWith('video/');

      if (isImg && att.base64) {
        const thumb = document.createElement('img');
        thumb.className = 'file-chip-thumb';
        thumb.src = `data:${att.mimeType};base64,${att.base64}`;
        thumb.alt = 'Thumbnail';
        chip.appendChild(thumb);
      } else if (isVid) {
        const vidIcon = document.createElement('span');
        vidIcon.className = 'file-chip-icon';
        vidIcon.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="23 7 16 12 23 17 23 7"></polygon><rect x="1" y="5" width="15" height="14" rx="2" ry="2"></rect></svg>`;
        chip.appendChild(vidIcon);
      } else {
        const icon = document.createElement('span');
        icon.className = 'file-chip-icon';
        icon.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"></path></svg>`;
        chip.appendChild(icon);
      }

      const nameSpan = document.createElement('span');
      nameSpan.className = 'file-chip-name';
      nameSpan.textContent = att.name;
      chip.appendChild(nameSpan);

      const sizeSpan = document.createElement('span');
      sizeSpan.className = 'file-chip-size';
      sizeSpan.textContent = `(${(att.size / 1024).toFixed(1)} KB)`;
      chip.appendChild(sizeSpan);

      const removeBtn = document.createElement('button');
      removeBtn.className = 'remove-file-btn';
      removeBtn.type = 'button';
      removeBtn.title = 'Remove file';
      removeBtn.innerHTML = '&times;';
      removeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        currentAttachments.splice(index, 1);
        renderAttachmentPreviews();
        toggleSendButton();
      });
      chip.appendChild(removeBtn);

      attachmentPreview.appendChild(chip);
    });
  }

  async function handleFileUpload(fileOrFiles) {
    const files = Array.isArray(fileOrFiles) 
      ? fileOrFiles 
      : (fileOrFiles instanceof FileList ? Array.from(fileOrFiles) : [fileOrFiles]);

    if (!files || files.length === 0) return;

    attachBtn.style.opacity = '0.4';

    try {
      for (const file of files) {
        if (!file) continue;

        if (file.size > 50 * 1024 * 1024) {
          alert(`File "${file.name}" exceeds 50 MB limit.`);
          continue;
        }

        if (/\.(stl|obj|dxf)$/i.test(file.name || '') && window.EvaEngineering?.parseUploadedCadFile) {
          const parsedCad = await window.EvaEngineering.parseUploadedCadFile(file);
          currentAttachments.push({
            id: 'att_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
            name: file.name,
            mimeType: 'application/vnd.eva-cad',
            size: file.size,
            base64: parsedCad.rawBase64 || null,
            parsedCad: parsedCad.rawBase64 ? null : parsedCad
          });
          continue;
        }

        // Convert file/screenshot to base64 directly in browser for instant responsiveness
        const base64Data = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const res = reader.result;
            const commaIdx = res.indexOf(',');
            resolve(commaIdx !== -1 ? res.slice(commaIdx + 1) : res);
          };
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });

        const mimeType = file.type || 'application/octet-stream';
        const isImg = mimeType.startsWith('image/');
        const isVid = mimeType.startsWith('video/');
        const displayName = file.name || (isImg ? `screenshot-${Date.now()}.png` : (isVid ? `video-${Date.now()}.webm` : 'attachment'));

        currentAttachments.push({
          id: 'att_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
          name: displayName,
          mimeType: mimeType,
          size: file.size,
          base64: base64Data
        });
      }

      renderAttachmentPreviews();
      toggleSendButton();

      if (pendingPrompt) {
        messageInput.value = pendingPrompt;
        pendingPrompt = null;
        adjustTextareaHeight();
        handleSubmit();
      }
    } catch (err) {
      console.error('File upload error:', err);
      alert(`Error attaching file: ${err.message}`);
    } finally {
      attachBtn.style.opacity = '1';
    }
  }

  // Support Ctrl+V paste of multiple screenshots and images directly into chat
  window.addEventListener('paste', async (e) => {
    const items = (e.clipboardData || window.clipboardData)?.items;
    if (!items) return;

    const filesToUpload = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.indexOf('image') !== -1 || (item.kind === 'file' && item.type)) {
        const blob = item.getAsFile();
        if (blob) {
          const d = new Date();
          const timestamp = `${d.getFullYear()}${String(d.getMonth()+1).padStart(2,'0')}${String(d.getDate()).padStart(2,'0')}-${String(d.getHours()).padStart(2,'0')}${String(d.getMinutes()).padStart(2,'0')}${String(d.getSeconds()).padStart(2,'0')}-${i + 1}`;
          const ext = blob.type.split('/')[1] || 'png';
          const file = new File([blob], `screenshot-${timestamp}.${ext}`, { type: blob.type || 'image/png' });
          filesToUpload.push(file);
        }
      }
    }

    if (filesToUpload.length > 0) {
      e.preventDefault();
      await handleFileUpload(filesToUpload);
    }
  });

  // Support Drag and Drop of multiple screenshots and files anywhere in chat
  ['dragenter', 'dragover'].forEach(eventName => {
    window.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      document.body.classList.add('drag-active');
    }, false);
  });

  ['dragleave', 'dragend'].forEach(eventName => {
    window.addEventListener(eventName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight) {
        document.body.classList.remove('drag-active');
      }
    }, false);
  });

  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    document.body.classList.remove('drag-active');

    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      await handleFileUpload(files);
    }
  }, false);

  // ==========================================================================
  // 7. SUGGESTION CHIPS (Interactive 1-Click)
  // ==========================================================================
  chipBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const prompt = btn.getAttribute('data-prompt');
      const action = btn.getAttribute('data-action');

      if (action === 'upload-file' || action === 'upload-csv') {
        pendingPrompt = prompt;
        fileInput.click();
      } else {
        messageInput.value = prompt;
        adjustTextareaHeight();
        handleSubmit();
      }
    });
  });

  // ==========================================================================
  // 8. SEND MESSAGE & SSE STREAM GENERATION
  // ==========================================================================
  async function handleSubmit(isVoice = false) {
    evaVoice.stop();
    isVoiceSubmission = Boolean(isVoice);
    const userText = messageInput.value.trim();
    if ((!userText && currentAttachments.length === 0) || isGenerating) return;

    // Transition from Hero to Chat view
    if (!heroSection.classList.contains('hidden')) {
      heroSection.classList.add('hidden');
      chatSection.classList.remove('hidden');
      topNav.classList.add('in-chat');
    }

    const attachedFiles = currentAttachments.length > 0 ? [...currentAttachments] : [];
    const uploadedCadAtt = attachedFiles.find(f => f && (f.parsedCad || /\.(stl|obj|dxf)$/i.test(f.name || '')));
    const uploadedCadPayload = uploadedCadAtt
      ? (uploadedCadAtt.parsedCad || { rawBase64: uploadedCadAtt.base64, fileName: uploadedCadAtt.name, ext: (uploadedCadAtt.name.split('.').pop() || 'dxf').toLowerCase() })
      : null;

    // Reset input
    messageInput.value = '';
    adjustTextareaHeight();
    currentAttachments = [];
    renderAttachmentPreviews();
    toggleSendButton();

    // Render User Message with all files
    appendUserMessage(userText, attachedFiles);

    const effectiveText = userText || (attachedFiles.length > 0 
      ? (uploadedCadAtt
          ? `Inspect CAD & run CFD on uploaded CAD file ${uploadedCadAtt.name}`
          : attachedFiles.some(f => f.mimeType && f.mimeType.startsWith('image/')) 
            ? `Please inspect, analyze, and explain what you see in these attached ${attachedFiles.length > 1 ? attachedFiles.length + ' images/files' : 'image/file'}.` 
            : `Please analyze these ${attachedFiles.length} attached files.`)
      : '');

    const storedFiles = attachedFiles.map(f => (f && f.parsedCad ? { id: f.id, name: f.name, mimeType: f.mimeType, size: f.size } : f));
    const userMessageObj = {
      role: 'user',
      content: effectiveText,
      files: storedFiles,
      file: storedFiles[0] || null
    };
    conversationHistory.push(userMessageObj);
    saveCurrentChat();

    // Create Assistant Bubble with active thinking animation
    const { row, bubble } = createAssistantMessagePlaceholder();
    row.classList.add('thinking');
    const myGenId = ++activeChatGenerationId;
    const controller = new AbortController();
    activeChatAbortController = controller;
    isGenerating = true;
    toggleSendButton();

    let fullResponseText = '';
    let displayedLen = 0;
    let streamFinished = false;
    let isFirstChunk = true;
    let lastTypeTime = 0;
    let lastRenderedLen = 0;
    let rafId = null;
    let autoScrollRaf = null;
    let isUserScrolledUp = false;
    let resolveTypewriter = null;
    const typewriterDonePromise = new Promise(r => { resolveTypewriter = r; });

    const mainContent = document.querySelector('.main-content');
    const onUserScroll = () => {
      if (!mainContent) return;
      const distanceFromBottom = mainContent.scrollHeight - mainContent.clientHeight - mainContent.scrollTop;
      isUserScrolledUp = distanceFromBottom > 90;
    };
    if (mainContent) {
      mainContent.addEventListener('scroll', onUserScroll, { passive: true });
    }

    // Smooth auto-scroll lerp animation loop (eliminates jumping & flickering)
    function startAutoScrollLoop() {
      if (autoScrollRaf) cancelAnimationFrame(autoScrollRaf);
      function step() {
        if (isGenerating && mainContent) {
          if (!isUserScrolledUp) {
            const target = mainContent.scrollHeight - mainContent.clientHeight;
            const current = mainContent.scrollTop;
            const diff = target - current;
            if (diff > 1) {
              mainContent.scrollTop = current + Math.max(2, Math.ceil(diff * 0.2));
            }
          }
          autoScrollRaf = requestAnimationFrame(step);
        }
      }
      autoScrollRaf = requestAnimationFrame(step);
    }
    startAutoScrollLoop();

    function nextSafeDisplayIndex(text, targetIdx) {
      if (targetIdx >= text.length) return text.length;
      const cardStarts = ['<div class="eva-deck-card"', '<div class="eva-sentry-card"', '<div class="eva-mail-confirm-card"', '<div class="eva-mail-list-card"', '<div class="eva-notebook-card"', '<div class="eva-cad-card"', '<div class="eva-cfd-card"', '<div class="eva-media-card"'];
      for (const marker of cardStarts) {
        const openPos = text.indexOf(marker, Math.max(0, displayedLen - 2));
        if (openPos !== -1 && targetIdx > openPos) {
          let depth = 0;
          let pos = openPos;
          while (pos < text.length) {
            const nextOpen = text.indexOf('<div', pos);
            const nextClose = text.indexOf('</div>', pos);
            if (nextClose === -1) return openPos;
            if (nextOpen !== -1 && nextOpen < nextClose) {
              depth++;
              pos = nextOpen + 4;
            } else {
              depth--;
              pos = nextClose + 6;
              if (depth <= 0) {
                return Math.max(targetIdx, pos);
              }
            }
          }
          return openPos;
        }
      }
      return targetIdx;
    }

    function typewriterStep(now) {
      if (streamFinished) {
        displayedLen = fullResponseText.length;
        rafId = null;
        if (resolveTypewriter) {
          resolveTypewriter();
          resolveTypewriter = null;
        }
        return;
      }

      const remaining = fullResponseText.length - displayedLen;
      if (remaining > 0) {
        if (now - lastTypeTime >= 30) {
          lastTypeTime = now;
          const step = remaining > 240
            ? Math.ceil(remaining / 3)
            : remaining > 60
              ? Math.max(18, Math.ceil(remaining / 4))
              : Math.max(12, Math.ceil(remaining / 4));
          const candidate = Math.min(fullResponseText.length, displayedLen + step);
          displayedLen = nextSafeDisplayIndex(fullResponseText, candidate);

          if (displayedLen !== lastRenderedLen) {
            lastRenderedLen = displayedLen;
            renderMarkdown(bubble, fullResponseText.slice(0, displayedLen), false);
          }
        }
      }
      rafId = requestAnimationFrame(typewriterStep);
    }

    const updateDisplay = () => {
      if (!rafId) {
        lastTypeTime = 0;
        rafId = requestAnimationFrame(typewriterStep);
      }
    };

    try {
      const stripHeavyCardBlobs = (raw) => {
        if (!raw || typeof raw !== 'string') return '';
        return raw
          .replace(/<div\s+class=["']eva-cad-card["'][^>]*><\/div>/gi, '[Generated 3D CAD & AutoCAD DXF Model]')
          .replace(/<div\s+class=["']eva-cfd-card["'][^>]*><\/div>/gi, '[Generated 2D CFD Simulation]')
          .replace(/<div\s+class=["']eva-notebook-card["'][^>]*><\/div>/gi, '[Generated Handwritten Notebook PDF]')
          .replace(/<div\s+class=["']eva-sentry-card["'][^>]*><\/div>/gi, '[Generated Site-Sentry Audit]')
          .replace(/<div\s+class=["']eva-mail-confirm-card["'][^>]*><\/div>/gi, '[Email Draft Confirmation Card]')
          .replace(/<div\s+class=["']eva-mail-list-card["'][^>]*><\/div>/gi, '[Email List Card]')
          .replace(/data-[a-z0-9-]+-b64=["'][^"']+["']/gi, '')
          .replace(/data:[^"'\s>]{200,}/gi, '[inline-media]')
          .trim() || '[Interactive Card Output]';
      };

      let activeCadContext = null;
      const wantsCfdQuery = /\b(?:cfd|airflow|wind\s*tunnel|drag|lift|pressure|velocity|vorticity|streamlines?|simulate|flow|aero)/i.test(effectiveText);
      for (let i = conversationHistory.length - 1; i >= 0; i--) {
        const txt = String(conversationHistory[i]?.content || '');
        const cadMatch = txt.match(/data-cad-b64=["']([^"']+)["']/);
        if (cadMatch) {
          try {
            const bin = atob(cadMatch[1]);
            const bytes = new Uint8Array(bin.length);
            for (let j = 0; j < bin.length; j++) bytes[j] = bin.charCodeAt(j);
            const parsedCad = JSON.parse(new TextDecoder('utf-8').decode(bytes));
            if (parsedCad) {
              activeCadContext = {
                title: parsedCad.title || 'CAD Model',
                preset: parsedCad.preset || 'custom',
                fileExt: parsedCad.fileExt || '',
                dimensions: parsedCad.dimensions || {}
              };
              if (parsedCad.preset === 'uploaded' && wantsCfdQuery && Array.isArray(parsedCad.meshVertices)) {
                const nTris = Math.floor(parsedCad.meshVertices.length / 9);
                let verts = parsedCad.meshVertices;
                if (nTris > 900) {
                  const step = nTris / 900;
                  verts = [];
                  for (let k = 0; k < 900; k++) {
                    const t = Math.min(nTris - 1, Math.floor(k * step)) * 9;
                    verts.push(parsedCad.meshVertices[t], parsedCad.meshVertices[t + 1], parsedCad.meshVertices[t + 2], parsedCad.meshVertices[t + 3], parsedCad.meshVertices[t + 4], parsedCad.meshVertices[t + 5], parsedCad.meshVertices[t + 6], parsedCad.meshVertices[t + 7], parsedCad.meshVertices[t + 8]);
                  }
                }
                activeCadContext.cadVerts = verts;
                activeCadContext.cadBounds = parsedCad.bounds;
              }
              break;
            }
          } catch (_) {}
        }
      }

      const cleanNonCadAttachments = attachedFiles.filter(f => f && !f.parsedCad && !/\.(stl|obj|dxf)$/i.test(f.name || ''));
      const historyWindow = conversationHistory.slice(-16);
      const cleanedMessages = historyWindow.map((m, idx) => {
        if (idx === historyWindow.length - 1) {
          return { role: m.role, content: m.content };
        }
        return { role: m.role, content: stripHeavyCardBlobs(m.content) };
      });

      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          messages: cleanedMessages,
          stream: true,
          activeCadContext,
          uploadedCad: uploadedCadPayload,
          fileAttachments: cleanNonCadAttachments,
          fileAttachment: cleanNonCadAttachments[0] || null
        })
      });

      if (myGenId !== activeChatGenerationId || controller.signal.aborted) return;

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: Failed to reach Gemini`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (myGenId !== activeChatGenerationId || controller.signal.aborted) {
          try { await reader.cancel(); } catch (e) {}
          return;
        }
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data:')) continue;

          const jsonStr = trimmed.slice(5).trim();
          if (!jsonStr) continue;

          let data = null;
          try {
            data = JSON.parse(jsonStr);
          } catch (e) {
            continue;
          }
          if (data.error) throw new Error(data.error);

          if (data.status && isFirstChunk) {
            let statusEl = bubble.querySelector('.thinking-status-label');
            if (!statusEl) {
              statusEl = document.createElement('span');
              statusEl.className = 'thinking-status-label';
              bubble.appendChild(statusEl);
            }
            statusEl.textContent = data.status;
          }

          if (data.text) {
            if (isFirstChunk) {
              bubble.innerHTML = '';
              isFirstChunk = false;
            }
            fullResponseText += data.text;
            updateDisplay();
          }
        }
      }

      if (myGenId !== activeChatGenerationId || controller.signal.aborted) return;

      streamFinished = true;
      if (fullResponseText && displayedLen < fullResponseText.length) {
        updateDisplay();
        await typewriterDonePromise;
      }

      if (myGenId !== activeChatGenerationId || controller.signal.aborted) return;

      // Finish streaming and format final markdown & voice
      if (autoScrollRaf) {
        cancelAnimationFrame(autoScrollRaf);
        autoScrollRaf = null;
      }
      if (mainContent) {
        mainContent.removeEventListener('scroll', onUserScroll);
      }
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      row.classList.remove('thinking');
      if (!fullResponseText || !fullResponseText.trim()) {
        fullResponseText = "I couldn't generate a response for that request. Please try again.";
      }
      renderMarkdown(bubble, fullResponseText, true);

      conversationHistory.push({
        role: 'assistant',
        content: fullResponseText
      });
      saveCurrentChat();
      if (activeChatAbortController === controller) activeChatAbortController = null;
      isGenerating = false;
      toggleSendButton();

      if (!isUserScrolledUp && mainContent) {
        mainContent.scrollTop = mainContent.scrollHeight;
      }

      // Speak aloud in ElevenLabs voice if user spoke via mic OR if voice mode is enabled
      if ((isVoiceSubmission || isVoiceModeActive) && evaVoice.isEnabled) {
        evaVoice.speak(fullResponseText);
      } else {
        setTimeout(() => micEngine.ensureWakeStandby(false), 450);
      }
      isVoiceSubmission = false;

    } catch (err) {
      if (autoScrollRaf) cancelAnimationFrame(autoScrollRaf);
      if (rafId) cancelAnimationFrame(rafId);
      if (mainContent) mainContent.removeEventListener('scroll', onUserScroll);
      if (activeChatAbortController === controller) activeChatAbortController = null;
      if (err?.name === 'AbortError' || myGenId !== activeChatGenerationId) {
        isVoiceSubmission = false;
        return;
      }
      console.error('Chat error:', err);
      row.classList.remove('thinking');
      bubble.innerHTML = `
        <div style="color: #dc2626; display: flex; align-items: center; gap: 0.5rem;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="10"></circle>
            <line x1="12" y1="8" x2="12" y2="12"></line>
            <line x1="12" y1="16" x2="12.01" y2="16"></line>
          </svg>
          <span>${escapeHtml(err.message || 'Error communicating with Eva')}</span>
        </div>
      `;
      isGenerating = false;
      toggleSendButton();
      scrollToBottom();
      setTimeout(() => micEngine.ensureWakeStandby(false), 500);
    }
  }

  // ==========================================================================
  // 9. DOM RENDER HELPERS
  // ==========================================================================
  function appendUserMessage(text, filesOrFile) {
    const row = document.createElement('div');
    row.className = 'message-row user';

    const bubble = document.createElement('div');
    bubble.className = 'message-bubble';

    const files = Array.isArray(filesOrFile)
      ? filesOrFile
      : (filesOrFile ? [filesOrFile] : []);

    if (files.length > 0) {
      const mediaContainer = document.createElement('div');
      mediaContainer.className = files.length > 1 ? 'bubble-media-grid' : 'bubble-media-single';

      files.forEach(file => {
        if (!file) return;
        const isImg = file.mimeType && file.mimeType.startsWith('image/') && file.base64;
        const isVid = file.mimeType && file.mimeType.startsWith('video/') && file.base64;

        if (isImg) {
          const imgWrap = document.createElement('div');
          imgWrap.className = 'bubble-image-wrapper';
          const img = document.createElement('img');
          img.src = `data:${file.mimeType};base64,${file.base64}`;
          img.alt = escapeHtml(file.name || 'Screenshot');
          img.className = 'bubble-attachment-img';
          img.title = 'Click to open full screenshot';
          img.onclick = () => window.open(img.src, '_blank');
          imgWrap.appendChild(img);
          mediaContainer.appendChild(imgWrap);
        } else if (isVid) {
          const vidWrap = document.createElement('div');
          vidWrap.className = 'bubble-video-wrapper';
          const vid = document.createElement('video');
          vid.src = `data:${file.mimeType};base64,${file.base64}`;
          vid.controls = true;
          vid.playsInline = true;
          vid.className = 'bubble-video-player';
          vidWrap.appendChild(vid);
          mediaContainer.appendChild(vidWrap);
        } else {
          const fileBadge = document.createElement('div');
          fileBadge.className = 'chatgpt-file-card';
          const ext = ((file.name || '').split('.').pop() || 'FILE').toUpperCase();
          const sizeStr = file.size ? `${(file.size / 1024).toFixed(0)} KB` : '';
          const metaStr = sizeStr ? `${ext} • ${sizeStr}` : ext;

          fileBadge.innerHTML = `
            <div class="file-card-icon-box">
              <svg class="file-paperclip-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"></path>
              </svg>
            </div>
            <div class="file-card-details">
              <span class="file-card-name" title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</span>
              <span class="file-card-meta">${metaStr}</span>
            </div>
            <div class="file-card-action" title="Download ${escapeHtml(file.name)}">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                <polyline points="7 10 12 15 17 10"></polyline>
                <line x1="12" y1="15" x2="12" y2="3"></line>
              </svg>
            </div>
          `;

          if (file.base64) {
            fileBadge.addEventListener('click', (e) => {
              e.stopPropagation();
              const a = document.createElement('a');
              a.href = `data:${file.mimeType || 'application/octet-stream'};base64,${file.base64}`;
              a.download = file.name || 'download';
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
            });
          }

          mediaContainer.appendChild(fileBadge);
        }
      });

      bubble.appendChild(mediaContainer);
    }

    if (text) {
      const textNode = document.createElement('div');
      textNode.textContent = text;
      bubble.appendChild(textNode);
    }

    row.appendChild(bubble);
    messagesContainer.appendChild(row);
    scrollToBottom();
  }

  function createAssistantMessagePlaceholder() {
    const row = document.createElement('div');
    row.className = 'message-row assistant';

    const avatar = document.createElement('div');
    avatar.className = 'message-avatar';
    avatar.title = 'Eva';
    avatar.innerHTML = '<img src="/logo.png?v=2" alt="Eva" class="message-avatar-logo">';

    const bubble = document.createElement('div');
    bubble.className = 'message-bubble';
    bubble.innerHTML = '<div class="thinking-loader"><span class="dot"></span><span class="dot"></span><span class="dot"></span><span class="thinking-status-label">Eva is thinking...</span></div>';

    row.appendChild(avatar);
    row.appendChild(bubble);
    messagesContainer.appendChild(row);
    scrollToBottom();

    return { row, bubble };
  }

  function encodeJsonB64(obj) {
    const bytes = new TextEncoder().encode(JSON.stringify(obj));
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function decodeJsonB64(b64) {
    if (!b64) return null;
    try {
      const binStr = atob(b64);
      const bytes = Uint8Array.from(binStr, c => c.charCodeAt(0));
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch (e) {
      try { return JSON.parse(atob(b64)); } catch { return null; }
    }
  }

  function syncMailCardInHistory(mailId, newB64) {
    let changed = false;
    conversationHistory.forEach(msg => {
      if (msg && msg.role === 'assistant' && typeof msg.content === 'string' && msg.content.includes(mailId)) {
        const escapedId = mailId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(<div\\s+class="eva-mail-confirm-card"\\s+data-mail-id="${escapedId}"\\s+data-mail-b64=")[^"]*(")`, 'g');
        const updated = msg.content.replace(re, `$1${newB64}$2`);
        if (updated !== msg.content) {
          msg.content = updated;
          changed = true;
        }
      }
    });
    if (changed) saveCurrentChat();
  }

  function formatMailDate(iso) {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch { return ''; }
  }

  function buildMailItemsMarkup(emails, filterLabel = '') {
    if (!Array.isArray(emails) || emails.length === 0) {
      return `<div class="eva-mail-list-empty">No ${escapeHtml(filterLabel)} emails found here.</div>`;
    }
    return emails.map(em => {
      const fullBody = (em.body || em.snippet || '(Empty message)').trim();
      const isLong = fullBody.length > 260;
      const shortBody = isLong ? fullBody.slice(0, 260).trimEnd() + '...' : fullBody;
      return `
        <div class="eva-mail-item">
          <div class="eva-mail-item-top">
            <div class="eva-mail-item-sender">${escapeHtml(em.from || 'Unknown sender')}</div>
            <div class="eva-mail-item-badges">
              ${em.date ? `<span class="eva-mail-date">${escapeHtml(formatMailDate(em.date))}</span>` : ''}
            </div>
          </div>
          <div class="eva-mail-item-subj">${escapeHtml(em.subject || '(No Subject)')}</div>
          <div class="eva-mail-msg-body" data-full-body="${escapeHtml(fullBody)}" data-short-body="${escapeHtml(shortBody)}" data-expanded="false">${escapeHtml(shortBody)}</div>
          ${isLong ? '<button type="button" class="eva-mail-expand-btn">Show full message</button>' : ''}
        </div>
      `;
    }).join('');
  }

  function formatMailCardTitle(mode, boxLabel, filter, count) {
    if (mode === 'read') return 'Email Message';
    const suffix = filter && filter !== 'all' ? ` · ${filter === 'unread' ? 'Unread' : 'Read'}` : '';
    const prefix = mode === 'search' ? 'Gmail Search' : `Gmail ${boxLabel}`;
    return `${prefix}${suffix} (${count})`;
  }

  function populateMailListCard(card, data) {
    if (!card || !data) return;
    card.dataset.rendered = 'true';

    const emails = Array.isArray(data.emails) ? data.emails : [];
    const boxLabel = String(data.mailbox || 'INBOX').replace('[Gmail]/', '');
    const activeFilter = ['all', 'read', 'unread'].includes(data.filter) ? data.filter : 'all';

    card._mailMeta = {
      mode: data.mode || 'list',
      mailbox: data.mailbox || 'INBOX',
      boxLabel,
      limit: Math.max(6, emails.length || 6),
      baseEmails: emails,
      cache: { [activeFilter]: emails }
    };

    const titleText = formatMailCardTitle(data.mode, boxLabel, activeFilter, emails.length);
    const filterButtonsHtml = data.mode === 'read' ? '' : `
      <div class="eva-mail-filter-group">
        <button type="button" class="eva-mail-filter-btn ${activeFilter === 'all' ? 'active' : ''}" data-mail-filter="all">All</button>
        <button type="button" class="eva-mail-filter-btn ${activeFilter === 'unread' ? 'active' : ''}" data-mail-filter="unread">Unread</button>
        <button type="button" class="eva-mail-filter-btn ${activeFilter === 'read' ? 'active' : ''}" data-mail-filter="read">Read</button>
      </div>
    `;

    card.innerHTML = `
      <div class="eva-mail-list-head">
        <div class="eva-mail-list-title-wrap">
          <img src="/logo.png?v=2" alt="Eva" class="eva-mail-mini-logo">
          <span class="eva-mail-list-title">${escapeHtml(titleText)}</span>
        </div>
        ${filterButtonsHtml}
      </div>
      <div class="eva-mail-list-items">${buildMailItemsMarkup(emails, activeFilter === 'all' ? '' : activeFilter)}</div>
    `;
  }

  function renderMailListCards(container) {
    if (!container) return;
    container.querySelectorAll('.eva-mail-list-card').forEach(card => {
      if (card.dataset.rendered === 'true' && card.children.length > 0) return;
      const b64 = card.getAttribute('data-maillist-b64');
      const data = b64 ? decodeJsonB64(b64) : null;
      if (data) {
        populateMailListCard(card, data);
        return;
      }
      const listId = card.getAttribute('data-maillist-id');
      if (listId && !card.dataset.fetching) {
        card.dataset.fetching = 'true';
        fetch(`/api/mail/list/${encodeURIComponent(listId)}`)
          .then(r => (r.ok ? r.json() : null))
          .then(serverData => {
            if (serverData) populateMailListCard(card, serverData);
          })
          .catch(() => {});
      }
    });
  }

  function renderMailConfirmCards(container) {
    if (!container) return;
    container.querySelectorAll('.eva-mail-confirm-card[data-mail-b64]').forEach(card => {
      if (card.dataset.rendered === 'true') return;
      const b64 = card.getAttribute('data-mail-b64');
      const data = decodeJsonB64(b64);
      if (!data) return;
      card.dataset.rendered = 'true';

      const status = data.status || 'pending';
      const lines = [
        `To     : ${data.to || ''}`
      ];
      if (data.cc) lines.push(`Cc     : ${data.cc}`);
      lines.push(`Subject: ${data.subject || ''}`);
      lines.push('Body:');
      lines.push(data.body || '');

      let actionsMarkup = '';
      let footerText = 'Waiting for confirmation';
      if (status === 'sent') {
        actionsMarkup = `<span class="eva-mail-status-pill sent">Email sent</span>`;
        footerText = 'Sent from your Gmail account';
      } else if (status === 'cancelled') {
        actionsMarkup = `<span class="eva-mail-status-pill cancelled">Cancelled</span>`;
        footerText = 'Draft discarded — not sent';
      } else {
        actionsMarkup = `
          <button type="button" class="eva-mail-send-btn">Send email</button>
          <button type="button" class="eva-mail-cancel-btn">Cancel</button>
        `;
        footerText = 'Waiting for confirmation';
      }

      card.className = `eva-mail-confirm-card state-${escapeHtml(status)}`;
      card.innerHTML = `
        <div class="eva-mail-confirm-inner">
          <div class="eva-mail-confirm-head">
            <div class="eva-mail-confirm-title">${status === 'sent' ? 'Email sent' : (status === 'cancelled' ? 'Email cancelled' : 'Ready to send this email?')}</div>
            <div class="eva-mail-confirm-sub">${status === 'sent' ? 'Dispatched from your connected Gmail account.' : (status === 'cancelled' ? 'This draft was cancelled and will not be sent.' : 'Give it a quick read. It goes out from your Gmail account.')}</div>
          </div>
          <pre class="eva-mail-draft-box">${escapeHtml(lines.join('\n'))}</pre>
          <div class="eva-mail-confirm-actions">${actionsMarkup}</div>
        </div>
        <div class="eva-mail-confirm-footer">
          <img src="/logo.png?v=2" alt="Eva" class="eva-mail-mini-logo">
          <span class="eva-mail-footer-text">${escapeHtml(footerText)}</span>
        </div>
      `;
    });
  }

  function renderSentryCards(container) {
    if (!container) return;
    container.querySelectorAll('.eva-sentry-card[data-sentry-b64]').forEach(card => {
      if (card.dataset.rendered === 'true') return;
      const b64 = card.getAttribute('data-sentry-b64');
      if (!b64) return;
      let data = null;
      try {
        const binStr = atob(b64);
        const bytes = Uint8Array.from(binStr, c => c.charCodeAt(0));
        data = JSON.parse(new TextDecoder().decode(bytes));
      } catch (e) {
        try { data = JSON.parse(atob(b64)); } catch { return; }
      }
      if (!data) return;
      card.dataset.rendered = 'true';

      const s = data.scores || {};
      const cls = v => (v >= 90 ? 'score-good' : (v >= 70 ? 'score-warn' : 'score-bad'));
      const scoreCols = [
        ['Performance', s.performance ?? 0],
        ['SEO', s.seo ?? 0],
        ['Accessibility', s.accessibility ?? 0],
        ['Best Practices', s.best_practices ?? 0]
      ];

      const metrics = data.metrics || {};
      const issues = Array.isArray(data.issues) ? data.issues : [];
      const countsByCat = { ALL: issues.length, SEO: 0, Perf: 0, A11y: 0, Best: 0 };
      issues.forEach(it => {
        if (it.cat && countsByCat[it.cat] !== undefined) countsByCat[it.cat]++;
      });

      const renderIssue = (it) => `
        <details class="eva-sentry-issue-details" data-cat="${escapeHtml(it.cat || 'SEO')}">
          <summary class="eva-sentry-issue-row">
            <span class="eva-sentry-issue-left">
              <span class="eva-sentry-sev sev-${escapeHtml(it.severity || 'low')}">${escapeHtml(it.severity || 'low')}</span>
              <span class="eva-sentry-cat">${escapeHtml(it.cat || '')}</span>
              <span class="eva-sentry-issue-title">${escapeHtml(it.title || '')}</span>
            </span>
            <span class="eva-sentry-issue-right">
              ${it.displayValue ? `<span class="eva-sentry-val-chip">${escapeHtml(it.displayValue)}</span>` : ''}
              ${(it.description || it.codeFix) ? `<span class="eva-sentry-expand-cue">Code Fix</span>` : ''}
            </span>
          </summary>
          ${(it.description || it.codeFix) ? `
            <div class="eva-sentry-issue-body">
              ${it.description ? `<p class="eva-sentry-issue-desc">${escapeHtml(it.description)}</p>` : ''}
              ${it.codeFix ? `
                <div class="eva-sentry-fix-wrap">
                  <div class="eva-sentry-fix-bar">
                    <span>Recommended Fix</span>
                    <button type="button" class="eva-sentry-copy-fix-btn">Copy Code</button>
                  </div>
                  <pre class="eva-sentry-fix-pre"><code>${escapeHtml(it.codeFix)}</code></pre>
                </div>
              ` : ''}
            </div>
          ` : ''}
        </details>
      `;

      const changes = Array.isArray(data.changes) ? data.changes : [];
      const changesHtml = changes.length > 0 ? `
        <div class="eva-sentry-section">
          <div class="eva-sentry-section-head">
            <span class="eva-sentry-section-title">Proposed File Changes (${changes.length})</span>
            ${Array.isArray(data.agentsRun) && data.agentsRun.length > 0 ? `<span class="eva-sentry-agents-list">${escapeHtml(data.agentsRun.join(' • '))}</span>` : ''}
          </div>
          <div class="eva-sentry-list">
            ${changes.map(c => `
              <div class="eva-sentry-file-item">
                <div class="eva-sentry-file-top">
                  <code>${escapeHtml(c.path)}</code>
                  <span class="eva-sentry-lines">${c.beforeLines} → ${c.afterLines} lines</span>
                </div>
                <div class="eva-sentry-file-reason">${escapeHtml(c.reason)}</div>
                ${Array.isArray(c.diff) && c.diff.length > 0 ? `
                  <details class="eva-sentry-diff-details">
                    <summary>Inspect Code Diff (${c.diff.length} lines)</summary>
                    <pre class="eva-sentry-diff-pre">${c.diff.map(d => `<span class="diff-line diff-${escapeHtml(d.type)}">${d.type === 'del' ? '-' : '+'} ${escapeHtml(d.text)}</span>`).join('\n')}</pre>
                  </details>
                ` : ''}
              </div>
            `).join('')}
          </div>
        </div>
      ` : '';

      let actionsHtml = '';
      if (data.pr && data.pr.url) {
        actionsHtml = `<div class="eva-sentry-actions"><a href="${escapeHtml(data.pr.url)}" target="_blank" rel="noopener noreferrer" class="eva-sentry-pr-link">Open Pull Request #${data.pr.number} (${escapeHtml(data.pr.branch)}) ↗</a></div>`;
      } else if (changes.length > 0 && data.repoFull) {
        actionsHtml = `<div class="eva-sentry-actions"><button class="eva-sentry-apply-btn" type="button" data-action="sentry-apply-pr" data-sentry-id="${escapeHtml(data.runId)}">Apply ${changes.length} Fix(es) & Open PR</button></div>`;
      }

      const modeLabel = data.auditor === 'lighthouse-cli' ? 'Lighthouse' : 'Live Inspector';
      const telPills = [
        data.httpStatus ? `HTTP ${data.httpStatus}` : null,
        metrics.ttfbMs ? `TTFB ${metrics.ttfbMs} ms` : null,
        metrics.htmlKb ? `HTML ${metrics.htmlKb} KB` : null,
        typeof metrics.imgCount === 'number' ? `${metrics.imgCount} Images` : null,
        metrics.robotsTxt === false ? 'robots.txt 404' : (metrics.robotsTxt === true ? 'robots.txt OK' : null),
        metrics.sitemapXml === false ? 'sitemap.xml 404' : (metrics.sitemapXml === true ? 'sitemap.xml OK' : null)
      ].filter(Boolean);

      card.innerHTML = `
        <div class="eva-sentry-header">
          <div class="eva-sentry-title-group">
            <span class="eva-sentry-title">Site-Sentry Audit</span>
            <a class="eva-sentry-url" href="${escapeHtml(data.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(data.url)}</a>
          </div>
          <div class="eva-sentry-meta">
            ${data.repoFull ? `<span class="eva-sentry-repo">${escapeHtml(data.repoFull)}</span>` : ''}
            <span class="eva-sentry-badge">${modeLabel}</span>
          </div>
        </div>
        <div class="eva-sentry-scores">
          ${scoreCols.map(([lbl, val]) => `
            <div class="eva-sentry-score-box">
              <span class="eva-sentry-score-num ${cls(val)}">${val}</span>
              <span class="eva-sentry-score-lbl">${lbl}</span>
            </div>
          `).join('')}
        </div>
        ${telPills.length > 0 ? `
          <div class="eva-sentry-telemetry-strip">
            ${telPills.map(p => `<span class="eva-sentry-tel-chip">${escapeHtml(p)}</span>`).join('')}
          </div>
        ` : ''}
        <div class="eva-sentry-section">
          <div class="eva-sentry-section-head">
            <span class="eva-sentry-section-title">Key Findings (${data.totalIssues ?? issues.length}) — click any row for technical fix & code</span>
            <div class="eva-sentry-filter-bar">
              ${['ALL', 'SEO', 'Perf', 'A11y', 'Best'].filter(cat => cat === 'ALL' || countsByCat[cat] > 0).map((cat, i) => `
                <button type="button" class="eva-sentry-filter-btn ${i === 0 ? 'active' : ''}" data-filter-cat="${cat}">${cat === 'ALL' ? 'All' : cat} (${countsByCat[cat]})</button>
              `).join('')}
            </div>
          </div>
          <div class="eva-sentry-list">
            ${issues.length > 0 ? issues.map(renderIssue).join('') : '<div class="eva-sentry-empty">No issues detected in checked categories.</div>'}
          </div>
        </div>
        ${changesHtml}
        ${actionsHtml}
      `;
    });
  }

  function renderMarkdown(element, rawText, isComplete = false) {
    let cleanText = stripCodeComments(stripEmojis(rawText));
    if (cleanText.includes('eva-cad-card') || cleanText.includes('eva-cfd-card')) {
      const cardMatches = cleanText.match(/<div\s+class=["']eva-(?:cad|cfd)-card["'][^>]*><\/div>/gi);
      if (cardMatches && cardMatches.length > 0) {
        cleanText = cardMatches.join('\n\n');
      }
    }
    if (!window.marked || !window.DOMPurify) {
      element.textContent = cleanText;
      return;
    }

    // Ensure a blank line precedes any GFM table so Marked always renders <table> even if an intro line sits directly above
    cleanText = cleanText.replace(/([^\n|])\r?\n(\|[^\n]+\|\r?\n\|[\s:|\-]+\|)/g, '$1\n\n$2');

    const html = DOMPurify.sanitize(marked.parse(cleanText), {
      ADD_TAGS: ['div', 'span', 'pre', 'code', 'button', 'svg', 'path', 'line', 'polyline', 'rect', 'canvas', 'video', 'a', 'details', 'summary'],
      ADD_ATTR: [
        'class', 'style', 'viewBox', 'width', 'height', 'fill', 'stroke', 'stroke-width',
        'stroke-linecap', 'stroke-linejoin', 'x', 'y', 'rx', 'ry', 'points', 'x1', 'y1', 'x2', 'y2', 'd',
        'data-action', 'data-src', 'data-type', 'data-style', 'data-prompt', 'data-duration', 'data-scenes', 'data-sentry-id', 'data-sentry-b64', 'data-mail-id', 'data-mail-b64', 'data-maillist-id', 'data-maillist-b64', 'data-nb-id', 'data-nb-b64', 'data-cad-id', 'data-cad-b64', 'data-cfd-id', 'data-cfd-b64',
        'playsinline', 'controls', 'loop', 'target', 'download', 'data-deck-id', 'data-deck-b64', 'data-pptx', 'title'
      ]
    });
    element.innerHTML = html;

    // Ensure all external markdown links (PRs, issues, repos, live URLs) open cleanly in a new tab
    element.querySelectorAll('a[href^="http"]').forEach(a => {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    });

    // Run interactive heavy widgets and tools ONLY when streaming finishes to eliminate mid-generation flicker & layout thrash
    if (isComplete) {
      try { renderSentryCards(element); } catch (e) { console.error('Sentry card render error:', e); }
      try { renderMailConfirmCards(element); } catch (e) { console.error('Mail confirm card render error:', e); }
      try { renderMailListCards(element); } catch (e) { console.error('Mail list card render error:', e); }
      if (window.EvaDecks && window.EvaDecks.scan) {
        window.EvaDecks.scan();
      }
      try {
        if (window.EvaNotebook && window.EvaNotebook.scan) {
          window.EvaNotebook.scan(element);
        }
      } catch (e) {
        console.error('Notebook card render error:', e);
      }
      try {
        if (window.EvaEngineering && window.EvaEngineering.scan) {
          window.EvaEngineering.scan(element);
        }
      } catch (e) {
        console.error('Engineering card render error:', e);
      }

      element.querySelectorAll('.eva-inline-video-canvas').forEach(canvas => {
        if (!canvas.dataset.running) {
          canvas.dataset.running = 'true';
          initInlineCanvasAnimation(canvas);
        }
      });

      // Add 'Listen' button to completed assistant messages
      if (element.closest('.message-row.assistant') && !element.querySelector('.bubble-action-bar')) {
        const actionBar = document.createElement('div');
        actionBar.className = 'bubble-action-bar';

        const speakBtn = document.createElement('button');
        speakBtn.className = 'speak-msg-btn';
        speakBtn.title = 'Listen to Eva speak (ElevenLabs AI Voice)';
        speakBtn.innerHTML = `
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
            <path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
          </svg>
          <span>Listen</span>
        `;

        let isPlaying = false;
        speakBtn.addEventListener('click', () => {
          if (isPlaying) {
            evaVoice.stop();
            speakBtn.classList.remove('speaking');
            isPlaying = false;
          } else {
            evaVoice.speak(rawText, () => {
              speakBtn.classList.add('speaking');
              isPlaying = true;
            }, () => {
              speakBtn.classList.remove('speaking');
              isPlaying = false;
            });
          }
        });

        actionBar.appendChild(speakBtn);
        element.appendChild(actionBar);
      }
    }
  }

  // Delegated event listener for code copying and media interactions (fast, single listener, zero DOM re-attaching)
  messagesContainer.addEventListener('click', async (e) => {
    // 1. Copy Code Button
    const copyBtn = e.target.closest('.copy-code-btn');
    if (copyBtn) {
      const wrapper = copyBtn.closest('.code-block-wrapper');
      const codeEl = wrapper ? wrapper.querySelector('pre code') : null;
      if (codeEl) {
        navigator.clipboard.writeText(codeEl.textContent).then(() => {
          copyBtn.classList.add('copied');
          const label = copyBtn.querySelector('.copy-label');
          if (label) {
            label.textContent = 'Copied!';
            label.style.color = '#22c55e';
          }
          setTimeout(() => {
            copyBtn.classList.remove('copied');
            if (label) {
              label.textContent = 'Copy';
              label.style.color = '';
            }
          }, 2000);
        });
      }
      return;
    }

    // 2. Site-Sentry Category Filters, Copy Code Fix & Open PR Button
    const sentryFilterBtn = e.target.closest('.eva-sentry-filter-btn');
    if (sentryFilterBtn) {
      const card = sentryFilterBtn.closest('.eva-sentry-card');
      const cat = sentryFilterBtn.getAttribute('data-filter-cat');
      if (card && cat) {
        card.querySelectorAll('.eva-sentry-filter-btn').forEach(b => b.classList.toggle('active', b === sentryFilterBtn));
        card.querySelectorAll('.eva-sentry-issue-details').forEach(el => {
          const rowCat = el.getAttribute('data-cat');
          el.style.display = (cat === 'ALL' || rowCat === cat) ? '' : 'none';
        });
      }
      return;
    }

    const sentryCopyFixBtn = e.target.closest('.eva-sentry-copy-fix-btn');
    if (sentryCopyFixBtn) {
      const pre = sentryCopyFixBtn.closest('.eva-sentry-fix-wrap')?.querySelector('code');
      if (pre) {
        navigator.clipboard.writeText(pre.textContent || '').then(() => {
          sentryCopyFixBtn.textContent = 'Copied!';
          setTimeout(() => { sentryCopyFixBtn.textContent = 'Copy Code'; }, 1800);
        });
      }
      return;
    }

    const sentryApplyBtn = e.target.closest('.eva-sentry-apply-btn');
    if (sentryApplyBtn) {
      const runId = sentryApplyBtn.getAttribute('data-sentry-id');
      if (!runId || sentryApplyBtn.disabled) return;
      const originalLabel = sentryApplyBtn.textContent;
      sentryApplyBtn.disabled = true;
      sentryApplyBtn.textContent = 'Creating branch & opening PR...';
      try {
        const res = await fetch('/api/site-sentry/apply-pr', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ runId })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Failed to create Pull Request');
        }
        const link = document.createElement('a');
        link.href = data.pr.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.className = 'eva-sentry-pr-link';
        link.textContent = `View Opened PR #${data.pr.number} (${data.pr.branch})`;
        sentryApplyBtn.replaceWith(link);
      } catch (err) {
        sentryApplyBtn.disabled = false;
        sentryApplyBtn.textContent = originalLabel;
        alert(`Site-Sentry PR error: ${err.message}`);
      }
      return;
    }

    // 2b. Gmail Send / Cancel Confirmation Buttons
    const mailSendBtn = e.target.closest('.eva-mail-send-btn');
    if (mailSendBtn) {
      const card = mailSendBtn.closest('.eva-mail-confirm-card');
      const mailId = card?.getAttribute('data-mail-id');
      if (!card || !mailId || mailSendBtn.disabled) return;
      const draftData = decodeJsonB64(card.getAttribute('data-mail-b64'));
      const cancelBtn = card.querySelector('.eva-mail-cancel-btn');
      const footerEl = card.querySelector('.eva-mail-footer-text');

      mailSendBtn.disabled = true;
      if (cancelBtn) cancelBtn.disabled = true;
      mailSendBtn.textContent = 'Sending...';
      if (footerEl) footerEl.textContent = 'Here goes ...';

      try {
        const res = await fetch('/api/mail/confirm-send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mailId, fallbackDraft: draftData })
        });
        const resData = await res.json();
        if (!res.ok || !resData.success) {
          throw new Error(resData.error || 'Failed to send email');
        }
        const updated = { ...(draftData || {}), status: 'sent', messageId: resData.messageId };
        const newB64 = encodeJsonB64(updated);
        card.setAttribute('data-mail-b64', newB64);
        card.dataset.rendered = 'false';
        renderMailConfirmCards(card.parentElement || document);
        syncMailCardInHistory(mailId, newB64);
      } catch (err) {
        mailSendBtn.disabled = false;
        if (cancelBtn) cancelBtn.disabled = false;
        mailSendBtn.textContent = 'Send email';
        if (footerEl) footerEl.textContent = `Error: ${err.message}`;
      }
      return;
    }

    const mailCancelBtn = e.target.closest('.eva-mail-cancel-btn');
    if (mailCancelBtn) {
      const card = mailCancelBtn.closest('.eva-mail-confirm-card');
      const mailId = card?.getAttribute('data-mail-id');
      if (!card || !mailId || mailCancelBtn.disabled) return;
      const draftData = decodeJsonB64(card.getAttribute('data-mail-b64'));
      const sendBtn = card.querySelector('.eva-mail-send-btn');

      mailCancelBtn.disabled = true;
      if (sendBtn) sendBtn.disabled = true;
      try {
        await fetch('/api/mail/cancel-send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mailId })
        });
      } catch (err) {}

      const updated = { ...(draftData || {}), status: 'cancelled' };
      const newB64 = encodeJsonB64(updated);
      card.setAttribute('data-mail-b64', newB64);
      card.dataset.rendered = 'false';
      renderMailConfirmCards(card.parentElement || document);
      syncMailCardInHistory(mailId, newB64);
      return;
    }

    // 2c. Gmail All / Unread / Read Filter Buttons
    const mailFilterBtn = e.target.closest('.eva-mail-filter-btn');
    if (mailFilterBtn) {
      const card = mailFilterBtn.closest('.eva-mail-list-card');
      const filter = mailFilterBtn.getAttribute('data-mail-filter');
      if (!card || !filter || !card._mailMeta) return;

      const meta = card._mailMeta;
      const itemsEl = card.querySelector('.eva-mail-list-items');
      const titleEl = card.querySelector('.eva-mail-list-title');
      card.querySelectorAll('.eva-mail-filter-btn').forEach(b => b.classList.toggle('active', b === mailFilterBtn));

      if (meta.mode === 'search') {
        const filtered = filter === 'unread'
          ? meta.baseEmails.filter(em => em.unread)
          : (filter === 'read' ? meta.baseEmails.filter(em => !em.unread) : meta.baseEmails);
        if (titleEl) titleEl.textContent = formatMailCardTitle(meta.mode, meta.boxLabel, filter, filtered.length);
        if (itemsEl) itemsEl.innerHTML = buildMailItemsMarkup(filtered, filter === 'all' ? '' : filter);
        return;
      }

      if (meta.cache[filter]) {
        const cached = meta.cache[filter];
        if (titleEl) titleEl.textContent = formatMailCardTitle(meta.mode, meta.boxLabel, filter, cached.length);
        if (itemsEl) itemsEl.innerHTML = buildMailItemsMarkup(cached, filter === 'all' ? '' : filter);
        return;
      }

      if (itemsEl) {
        itemsEl.innerHTML = `<div class="eva-mail-list-loading">Loading ${escapeHtml(filter === 'all' ? 'latest' : filter)} emails...</div>`;
      }
      try {
        const q = new URLSearchParams({ mailbox: meta.mailbox, filter, limit: String(meta.limit || 6) });
        const resp = await fetch(`/api/mail/folder?${q.toString()}`);
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || 'Failed to filter emails');
        const list = Array.isArray(data.emails) ? data.emails : [];
        meta.cache[filter] = list;
        if (titleEl) titleEl.textContent = formatMailCardTitle(meta.mode, meta.boxLabel, filter, list.length);
        if (itemsEl) itemsEl.innerHTML = buildMailItemsMarkup(list, filter === 'all' ? '' : filter);
      } catch (err) {
        if (itemsEl) {
          itemsEl.innerHTML = `<div class="eva-mail-list-empty">Could not load ${escapeHtml(filter)} emails: ${escapeHtml(err.message)}</div>`;
        }
      }
      return;
    }

    // 2d. Gmail Message Card Expand / Collapse Button
    const mailExpandBtn = e.target.closest('.eva-mail-expand-btn');
    if (mailExpandBtn) {
      const item = mailExpandBtn.closest('.eva-mail-item');
      const bodyEl = item?.querySelector('.eva-mail-msg-body');
      if (bodyEl) {
        const expanded = bodyEl.getAttribute('data-expanded') === 'true';
        if (expanded) {
          bodyEl.textContent = bodyEl.getAttribute('data-short-body') || '';
          bodyEl.setAttribute('data-expanded', 'false');
          mailExpandBtn.textContent = 'Show full message';
        } else {
          bodyEl.textContent = bodyEl.getAttribute('data-full-body') || '';
          bodyEl.setAttribute('data-expanded', 'true');
          mailExpandBtn.textContent = 'Show less';
        }
      }
      return;
    }

    // 3. Record & Download WebM Video Button
    const recordBtn = e.target.closest('[data-action="record-inline"]');
    if (recordBtn) {
      const card = recordBtn.closest('.eva-media-card');
      const canvas = card ? card.querySelector('.eva-inline-video-canvas') : null;
      if (!canvas || typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
        alert('Video recording is not supported in this browser.');
        return;
      }
      if (recordBtn.disabled) return;
      const origText = recordBtn.textContent;
      const durationSec = Math.max(3, Math.min(15, Number(canvas.getAttribute('data-duration') || 6)));
      recordBtn.disabled = true;
      recordBtn.textContent = `Recording (${durationSec}s)...`;
      try {
        const stream = canvas.captureStream(30);
        const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9') ? 'video/webm;codecs=vp9' : 'video/webm';
        const recorder = new MediaRecorder(stream, { mimeType: mime });
        const chunks = [];
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };
        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: 'video/webm' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `eva-video-${Date.now()}.webm`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          setTimeout(() => URL.revokeObjectURL(url), 5000);
          recordBtn.disabled = false;
          recordBtn.textContent = origText;
        };
        recorder.start();
        setTimeout(() => {
          if (recorder.state !== 'inactive') recorder.stop();
        }, durationSec * 1000);
      } catch (err) {
        recordBtn.disabled = false;
        recordBtn.textContent = origText;
        alert(`Recording failed: ${err.message}`);
      }
      return;
    }
  });

  function initInlineCanvasAnimation(canvas) {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const style = canvas.getAttribute('data-style') || 'kenburns';
    const durationSec = Math.max(3, Number(canvas.getAttribute('data-duration') || 6));
    const scenesB64 = canvas.getAttribute('data-scenes');
    const w = canvas.width || 640;
    const h = canvas.height || 360;

    let loadedScenes = [];
    if (scenesB64) {
      try {
        const parsed = JSON.parse(atob(scenesB64));
        if (Array.isArray(parsed)) {
          loadedScenes = parsed.map(sc => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.src = sc.url;
            return { caption: sc.caption || '', img };
          });
        }
      } catch (e) {}
    }

    let particles = [];
    for (let i = 0; i < 45; i++) {
      particles.push({
        x: Math.random() * w,
        y: Math.random() * h,
        r: Math.random() * 2.2 + 0.8,
        orbit: Math.random() * Math.PI * 2,
        dist: Math.random() * 140 + 20,
        hue: Math.random() * 60 + 210
      });
    }

    let start = performance.now();
    function animate(t) {
      if (!document.body.contains(canvas)) return;
      const elapsed = (t - start) / 1000;

      const readyScenes = loadedScenes.filter(s => s.img.complete && s.img.naturalWidth > 0);
      if (readyScenes.length > 0) {
        const sceneDur = Math.max(1.8, durationSec / readyScenes.length);
        const totalLoop = sceneDur * readyScenes.length;
        const loopTime = elapsed % totalLoop;
        const idx = Math.floor(loopTime / sceneDur);
        const nextIdx = (idx + 1) % readyScenes.length;
        const localFrac = (loopTime % sceneDur) / sceneDur;

        const drawKenBurns = (img, frac, alpha) => {
          ctx.save();
          ctx.globalAlpha = alpha;
          const zoom = 1.0 + frac * 0.12;
          const iw = img.naturalWidth;
          const ih = img.naturalHeight;
          const scale = Math.max(w / iw, h / ih) * zoom;
          const dw = iw * scale;
          const dh = ih * scale;
          const dx = (w - dw) * (0.5 + (frac - 0.5) * 0.15);
          const dy = (h - dh) * 0.5;
          ctx.drawImage(img, dx, dy, dw, dh);
          ctx.restore();
        };

        ctx.fillStyle = '#090a16';
        ctx.fillRect(0, 0, w, h);
        drawKenBurns(readyScenes[idx].img, localFrac, 1);
        if (readyScenes.length > 1 && localFrac > 0.78) {
          const fade = (localFrac - 0.78) / 0.22;
          drawKenBurns(readyScenes[nextIdx].img, 0, fade);
        }

        const cap = readyScenes[idx].caption;
        if (cap) {
          ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
          ctx.fillRect(14, h - 42, Math.min(w - 28, ctx.measureText(cap).width + 26), 28);
          ctx.fillStyle = '#f8fafc';
          ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
          ctx.fillText(cap, 24, h - 23);
        }
      } else if (style === 'matrix') {
        ctx.fillStyle = 'rgba(5, 7, 15, 0.25)';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#4ade80';
        ctx.font = '13px monospace';
        for (let i = 0; i < 40; i++) {
          const char = String.fromCharCode(0x30A0 + Math.random() * 96);
          const x = (i * 16) % w;
          const y = ((elapsed * 120 + i * 28) % (h + 30));
          ctx.fillText(char, x, y);
        }
      } else if (style === 'waves') {
        ctx.fillStyle = '#090a16';
        ctx.fillRect(0, 0, w, h);
        const bars = 48;
        const bw = w / bars;
        for (let i = 0; i < bars; i++) {
          const norm = i / bars;
          const bh = (Math.abs(Math.sin(norm * 5 + elapsed * 3)) * 0.7 + 0.1) * (h * 0.7);
          ctx.fillStyle = `hsl(${260 + norm * 60}, 90%, 65%)`;
          ctx.fillRect(i * bw + 2, (h - bh) / 2, bw - 4, bh);
        }
      } else {
        ctx.fillStyle = 'rgba(10, 10, 24, 0.28)';
        ctx.fillRect(0, 0, w, h);
        const cx = w / 2;
        const cy = h / 2;
        particles.forEach((p, idx) => {
          p.orbit += 0.02 * ((idx % 3) + 1);
          const px = cx + Math.cos(p.orbit) * p.dist;
          const py = cy + Math.sin(p.orbit) * (p.dist * 0.55);
          ctx.beginPath();
          ctx.arc(px, py, p.r, 0, Math.PI * 2);
          ctx.fillStyle = `hsl(${p.hue + Math.sin(elapsed) * 30}, 90%, 65%)`;
          ctx.fill();
        });
        if (loadedScenes.length > 0) {
          ctx.fillStyle = 'rgba(248, 250, 252, 0.85)';
          ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
          ctx.fillText('Rendering AI storyboard frames...', 18, h - 20);
        }
      }
      requestAnimationFrame(animate);
    }
    requestAnimationFrame(animate);
  }

  function scrollToBottom() {
    const mainContent = document.querySelector('.main-content');
    if (mainContent) {
      mainContent.scrollTop = mainContent.scrollHeight;
    }
  }

  function escapeHtml(string) {
    return String(string)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const screenCaptureBtn = document.getElementById('screen-capture-btn');
  const webcamCaptureBtn = document.getElementById('webcam-capture-btn');

  async function captureScreenSnapshot() {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { cursor: 'always' } });
      const track = stream.getVideoTracks()[0];
      const imageCapture = typeof window.ImageCapture !== 'undefined' ? new window.ImageCapture(track) : null;
      let blob = null;

      if (imageCapture && imageCapture.grabFrame) {
        const imageBitmap = await imageCapture.grabFrame();
        const canvas = document.createElement('canvas');
        canvas.width = imageBitmap.width;
        canvas.height = imageBitmap.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(imageBitmap, 0, 0);
        blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      } else {
        const video = document.createElement('video');
        video.srcObject = stream;
        await video.play();
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth || 1920;
        canvas.height = video.videoHeight || 1080;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      }

      stream.getTracks().forEach(t => t.stop());

      if (blob) {
        const file = new File([blob], `screenshot_${Date.now()}.png`, { type: 'image/png' });
        handleFileUpload([file]);
        if (messageInput && !messageInput.value.trim()) {
          messageInput.value = 'Eva, look at this screen. Analyze the code, errors, and give me the exact fix:';
          messageInput.dispatchEvent(new Event('input', { bubbles: true }));
          messageInput.focus();
        }
      }
    } catch (err) {
      console.warn('Screen capture cancelled or unavailable:', err);
    }
  }

  async function captureWebcamSnapshot() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1920 }, height: { ideal: 1080 } }
      });
      const video = document.createElement('video');
      video.srcObject = stream;
      await video.play();
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      stream.getTracks().forEach(t => t.stop());

      canvas.toBlob(blob => {
        if (!blob) return;
        const file = new File([blob], `webcam_${Date.now()}.png`, { type: 'image/png' });
        handleFileUpload([file]);
        if (messageInput && !messageInput.value.trim()) {
          messageInput.value = 'Eva, inspect this image and transcribe or solve what is shown:';
          messageInput.dispatchEvent(new Event('input', { bubbles: true }));
          messageInput.focus();
        }
      }, 'image/png');
    } catch (err) {
      console.warn('Webcam capture cancelled or unavailable:', err);
    }
  }

  if (screenCaptureBtn) {
    screenCaptureBtn.addEventListener('click', captureScreenSnapshot);
  }
  if (webcamCaptureBtn) {
    webcamCaptureBtn.addEventListener('click', captureWebcamSnapshot);
  }

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && e.key === 'S') {
      e.preventDefault();
      captureScreenSnapshot();
    } else if (e.ctrlKey && e.shiftKey && e.key === 'W') {
      e.preventDefault();
      captureWebcamSnapshot();
    }
  });

  // Smooth floating 3D magnetic glide on Eva hero logo hover (no image warping)
  (function initHeroLogoFloat() {
    const container = document.getElementById('hero-orb-container');
    const stage = container ? container.querySelector('.hero-orb-liquid-stage') : null;
    const glow = container ? container.querySelector('.orb-glow-backdrop') : null;
    if (!container || !stage) return;

    let hovered = false;
    let rafId = null;
    let curX = 0, curY = 0;
    let targetX = 0, targetY = 0;

    function tick() {
      curX += (targetX - curX) * 0.1;
      curY += (targetY - curY) * 0.1;

      const tiltY = curX * 11;
      const tiltX = -curY * 11;
      const lift = hovered ? 1.08 : 1;
      stage.style.transform = `translate3d(${(curX * 7).toFixed(2)}px, ${(curY * 7).toFixed(2)}px, 0) rotateX(${tiltX.toFixed(2)}deg) rotateY(${tiltY.toFixed(2)}deg) scale(${lift})`;

      if (glow) {
        glow.style.transform = `translate3d(${(curX * 10).toFixed(1)}px, ${(curY * 10).toFixed(1)}px, 0) scale(${hovered ? 1.15 : 1})`;
      }

      const active = hovered || Math.abs(curX) > 0.008 || Math.abs(curY) > 0.008;
      if (active) {
        rafId = requestAnimationFrame(tick);
      } else {
        stage.style.transform = '';
        if (glow) glow.style.transform = '';
        rafId = null;
      }
    }

    function ensureLoop() {
      if (!rafId) rafId = requestAnimationFrame(tick);
    }

    container.addEventListener('pointerenter', () => {
      hovered = true;
      ensureLoop();
    });

    container.addEventListener('pointermove', (e) => {
      const rect = container.getBoundingClientRect();
      targetX = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
      targetY = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1));
      ensureLoop();
    });

    container.addEventListener('pointerleave', () => {
      hovered = false;
      targetX = 0;
      targetY = 0;
      ensureLoop();
    });
  })();

  // ==========================================================================
  // 11. PWA SERVICE WORKER & INSTALL PROMPT
  // ==========================================================================
  (function initPwa() {
    if ('serviceWorker' in navigator) {
      const registerSW = () => {
        navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((err) => {
          console.warn('Service worker registration skipped:', err);
        });
      };
      if (document.readyState === 'complete') {
        registerSW();
      } else {
        window.addEventListener('load', registerSW);
      }
    }

    const installBtn = document.getElementById('install-pwa-btn');
    let deferredInstallPrompt = null;

    const isStandalone = () =>
      window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (installBtn && !isStandalone()) {
        installBtn.classList.remove('hidden');
      }
    });

    if (installBtn) {
      installBtn.addEventListener('click', async () => {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        try {
          await deferredInstallPrompt.userChoice;
        } finally {
          deferredInstallPrompt = null;
          installBtn.classList.add('hidden');
        }
      });
    }

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      if (installBtn) installBtn.classList.add('hidden');
    });
  })();
});
