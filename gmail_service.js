import fs from 'fs';
import path from 'path';
import { google } from 'googleapis';
import { CONFIG } from './config.js';

const CREDENTIALS_PATH = './credentials.json';
const TOKEN_PATH = './token.json';

let gmailClientInstance = null;

export async function getGmailClient() {
  if (gmailClientInstance) return gmailClientInstance;

  if (!fs.existsSync(TOKEN_PATH)) {
    throw new Error('token.json not found! Please run `node auth_setup.js` first.');
  }
  const credentials = JSON.parse(fs.readFileSync(CREDENTIALS_PATH, 'utf-8'));
  const token = JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf-8'));
  const keys = credentials.installed || credentials.web;

  const oAuth2Client = new google.auth.OAuth2(keys.client_id, keys.client_secret);
  oAuth2Client.setCredentials(token);
  gmailClientInstance = google.gmail({ version: 'v1', auth: oAuth2Client });
  return gmailClientInstance;
}

export function buildMimeMessage({ to, subject, body, attachmentPath, attachmentName }) {
  const boundary = 'outreach_mime_boundary_' + Date.now();

  let mime = [
    `To: ${to}`,
    `Subject: =?UTF-8?B?${Buffer.from(subject).toString('base64')}?=`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 7bit',
    '',
    body,
    ''
  ];

  if (attachmentPath && fs.existsSync(attachmentPath)) {
    const fileData = fs.readFileSync(attachmentPath);
    const base64Data = fileData.toString('base64');
    const filename = attachmentName || path.basename(attachmentPath);

    mime.push(
      `--${boundary}`,
      `Content-Type: application/pdf; name="${filename}"`,
      'Content-Transfer-Encoding: base64',
      `Content-Disposition: attachment; filename="${filename}"`,
      '',
      base64Data,
      ''
    );
  }

  mime.push(`--${boundary}--`);

  return Buffer.from(mime.join('\r\n'))
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function loadHistory() {
  if (!fs.existsSync(CONFIG.historyFile)) {
    fs.writeFileSync(CONFIG.historyFile, JSON.stringify({ draftedEmails: [], draftedPosts: [] }, null, 2));
  }
  try {
    return JSON.parse(fs.readFileSync(CONFIG.historyFile, 'utf-8'));
  } catch (e) {
    return { draftedEmails: [], draftedPosts: [] };
  }
}

export function saveHistory(history) {
  fs.writeFileSync(CONFIG.historyFile, JSON.stringify(history, null, 2));
}

export function isAlreadyDrafted(email, postUrl) {
  const history = loadHistory();
  if (email && history.draftedEmails.includes(email.toLowerCase())) return true;
  if (postUrl && history.draftedPosts.includes(postUrl)) return true;
  return false;
}

export async function createGmailDraft({ to, subject, body, attachmentPath, attachmentName, postUrl }) {
  const gmail = await getGmailClient();
  const rawMessage = buildMimeMessage({ to, subject, body, attachmentPath, attachmentName });

  const res = await gmail.users.drafts.create({
    userId: 'me',
    requestBody: {
      message: {
        raw: rawMessage
      }
    }
  });

  const history = loadHistory();
  if (to) history.draftedEmails.push(to.toLowerCase());
  if (postUrl) history.draftedPosts.push(postUrl);
  saveHistory(history);

  return res.data;
}
