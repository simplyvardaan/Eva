import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function getMailConfig() {
  const envPath = path.join(__dirname, '.env');
  let parsed = {};
  try {
    if (fs.existsSync(envPath)) {
      parsed = dotenv.parse(fs.readFileSync(envPath, 'utf8'));
    }
  } catch (e) {}

  const user = (parsed.GMAIL_USER || process.env.GMAIL_USER || '').trim();
  const rawPass = (parsed.GMAIL_APP_PASSWORD || process.env.GMAIL_APP_PASSWORD || '').trim();
  const pass = rawPass.replace(/\s+/g, '');

  return {
    user,
    pass,
    configured: Boolean(user && pass)
  };
}

function assertMailConfigured() {
  const cfg = getMailConfig();
  if (!cfg.configured) {
    throw new Error(
      'Gmail is not connected in Eva yet. Add GMAIL_USER and GMAIL_APP_PASSWORD (your 16-character Google App Password) to Eva/.env and save the file.'
    );
  }
  return cfg;
}

async function withImap(mailbox, fn) {
  const cfg = assertMailConfigured();
  const client = new ImapFlow({
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: { user: cfg.user, pass: cfg.pass },
    logger: false,
    connectionTimeout: 12000,
    greetingTimeout: 10000
  });

  await client.connect();
  try {
    const lock = await client.getMailboxLock(mailbox || 'INBOX');
    try {
      return await fn(client, cfg);
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
}

function formatAddrList(list) {
  if (!Array.isArray(list)) return '';
  return list
    .map(a => (a.name ? `${a.name} <${a.address}>` : a.address || ''))
    .filter(Boolean)
    .join(', ');
}

function normalizeMailboxName(box) {
  const b = String(box || 'INBOX').trim().toUpperCase();
  if (b === 'SENT') return '[Gmail]/Sent Mail';
  if (b === 'DRAFTS') return '[Gmail]/Drafts';
  if (b === 'ALL' || b === 'ARCHIVE') return '[Gmail]/All Mail';
  return box || 'INBOX';
}

function cleanEmailBody(parsed) {
  let raw = parsed?.text || '';
  if (!raw && parsed?.html) {
    raw = parsed.html
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
      .replace(/<[^>]+>/g, ' ');
  }
  return raw
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    })
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function fetchSummariesByUids(client, uids) {
  if (!uids || uids.length === 0) return [];
  const results = [];
  for await (const msg of client.fetch(uids, { uid: true, flags: true, envelope: true, internalDate: true, source: true }, { uid: true })) {
    let snippet = '';
    let body = '';
    try {
      const parsed = await simpleParser(msg.source);
      const cleaned = cleanEmailBody(parsed);
      body = cleaned.slice(0, 1800);
      snippet = cleaned.replace(/\s+/g, ' ').trim().slice(0, 260);
    } catch (e) {}

    results.push({
      uid: msg.uid,
      subject: msg.envelope?.subject || '(No Subject)',
      from: formatAddrList(msg.envelope?.from),
      to: formatAddrList(msg.envelope?.to),
      date: (msg.internalDate ? new Date(msg.internalDate) : new Date()).toISOString(),
      unread: !msg.flags?.has('\\Seen'),
      snippet,
      body
    });
  }
  return results.sort((a, b) => new Date(b.date) - new Date(a.date));
}

export async function listEmails({ mailbox = 'INBOX', limit = 8, unreadOnly = false, filter = '' } = {}) {
  const box = normalizeMailboxName(mailbox);
  const cap = Math.max(1, Math.min(20, Number(limit) || 8));
  const filterMode = filter ? String(filter).toLowerCase() : (unreadOnly ? 'unread' : 'all');

  return withImap(box, async (client, cfg) => {
    const query = filterMode === 'unread' ? { seen: false } : (filterMode === 'read' ? { seen: true } : { all: true });
    const allUids = await client.search(query, { uid: true });
    const slice = allUids.slice(-cap).reverse();
    const emails = await fetchSummariesByUids(client, slice);
    return {
      account: cfg.user,
      mailbox: box,
      filter: filterMode,
      totalMatched: allUids.length,
      emails
    };
  });
}

export async function searchEmails({ query = '', from = '', subject = '', unreadOnly = false, mailbox = 'INBOX', limit = 8 } = {}) {
  const box = normalizeMailboxName(mailbox);
  const cap = Math.max(1, Math.min(20, Number(limit) || 8));

  return withImap(box, async (client, cfg) => {
    const criteria = {};
    if (unreadOnly) criteria.seen = false;
    if (from) criteria.from = from;
    if (subject) criteria.subject = subject;
    if (query) {
      criteria.or = [
        { subject: query },
        { from: query },
        { body: query }
      ];
    }
    if (Object.keys(criteria).length === 0) criteria.all = true;

    const allUids = await client.search(criteria, { uid: true });
    const slice = allUids.slice(-cap).reverse();
    const emails = await fetchSummariesByUids(client, slice);
    return {
      account: cfg.user,
      mailbox: box,
      totalMatched: allUids.length,
      emails
    };
  });
}

export async function readEmail({ uid, mailbox = 'INBOX' } = {}) {
  if (!uid) throw new Error('uid is required to read an email');
  const box = normalizeMailboxName(mailbox);

  return withImap(box, async (client, cfg) => {
    const msg = await client.fetchOne(String(uid), { uid: true, flags: true, envelope: true, internalDate: true, source: true }, { uid: true });
    if (!msg) throw new Error(`Email UID ${uid} not found in ${box}`);

    const parsed = await simpleParser(msg.source);
    const bodyText = cleanEmailBody(parsed);

    return {
      account: cfg.user,
      uid: msg.uid,
      messageId: parsed.messageId || msg.envelope?.messageId || '',
      subject: parsed.subject || msg.envelope?.subject || '(No Subject)',
      from: parsed.from?.text || formatAddrList(msg.envelope?.from),
      to: parsed.to?.text || formatAddrList(msg.envelope?.to),
      cc: parsed.cc?.text || '',
      date: (parsed.date || msg.internalDate || new Date()).toISOString(),
      unread: !msg.flags?.has('\\Seen'),
      body: bodyText.slice(0, 8000),
      attachments: (parsed.attachments || []).map(att => ({
        filename: att.filename || 'attachment',
        contentType: att.contentType,
        size: att.size
      }))
    };
  });
}

export async function sendEmail({ to, subject, body, cc, inReplyTo, references } = {}) {
  const cfg = assertMailConfigured();
  if (!to || !subject || !body) {
    throw new Error('to, subject, and body are required to send an email');
  }

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user: cfg.user, pass: cfg.pass }
  });

  const mailOptions = {
    from: cfg.user,
    to,
    subject,
    text: body
  };
  if (cc) mailOptions.cc = cc;
  if (inReplyTo) mailOptions.inReplyTo = inReplyTo;
  if (references) mailOptions.references = references;

  const info = await transporter.sendMail(mailOptions);
  return {
    success: true,
    account: cfg.user,
    messageId: info.messageId,
    accepted: info.accepted,
    to,
    subject
  };
}

export async function replyEmail({ uid, body, mailbox = 'INBOX' } = {}) {
  if (!uid || !body) throw new Error('uid and body are required to reply to an email');
  const original = await readEmail({ uid, mailbox });
  const replySubject = /^re:/i.test(original.subject) ? original.subject : `Re: ${original.subject}`;
  return sendEmail({
    to: original.from,
    subject: replySubject,
    body,
    inReplyTo: original.messageId || undefined,
    references: original.messageId || undefined
  });
}
