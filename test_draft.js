import fs from 'fs';
import path from 'path';
import { google } from 'googleapis';

const CREDENTIALS_PATH = './credentials.json';
const TOKEN_PATH = './token.json';

async function getGmailClient() {
  if (!fs.existsSync(TOKEN_PATH)) {
    throw new Error('token.json not found! Please run `npm run auth` first.');
  }
  const credentials = JSON.parse(fs.readFileSync(CREDENTIALS_PATH, 'utf-8'));
  const token = JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf-8'));
  const keys = credentials.installed || credentials.web;

  const oAuth2Client = new google.auth.OAuth2(keys.client_id, keys.client_secret);
  oAuth2Client.setCredentials(token);
  return google.gmail({ version: 'v1', auth: oAuth2Client });
}

function buildMimeMessage({ to, subject, body, attachmentPath, attachmentName }) {
  const boundary = 'foo_bar_baz_boundary_' + Date.now();
  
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
  
  const raw = Buffer.from(mime.join('\r\n'))
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  return raw;
}

async function createTestDraft() {
  console.log('Connecting to Gmail API...');
  const gmail = await getGmailClient();

  // Rules from AGENT.md:
  // 1. Subject: Under 8 words, specific
  // 2. Opener: 1+ yr production experience, no pleasantries
  // 3. Hook: Specific to the role
  // 4. Small Ask: Low friction CTA
  // 5. Total sentences: 3 to 5 sentences
  const subject = 'React Native Developer - Shivam Patkar';
  const body = 
`I'm a Full Stack Developer with 1+ year of production experience shipping React Native and Node.js applications with 99.9% uptime. Saw your recent post looking for an entry-level mobile developer — in my current role, I built our core mobile app on Google Play and enterprise portals serving active users. Would it be okay if I shared my resume with you?

Best regards,
Shivam Patkar
Full Stack Developer | React Native
Phone: +91 9302386929
GitHub: github.com/shivampatkar
LinkedIn: linkedin.com/in/shivam-patkar-26s01`;

  const resumePath = path.resolve('./react native roles/shivam_patkar_resume.pdf');

  console.log(`Attaching resume: ${resumePath}`);
  const rawMessage = buildMimeMessage({
    to: 'shivampatkar2601@gmail.com', // Sending draft to self for safe preview
    subject,
    body,
    attachmentPath: resumePath,
    attachmentName: 'shivam_patkar_resume.pdf'
  });

  const res = await gmail.users.drafts.create({
    userId: 'me',
    requestBody: {
      message: {
        raw: rawMessage
      }
    }
  });

  console.log('\n======================================================');
  console.log('✓ DRAFT CREATED SUCCESSFULLY IN YOUR GMAIL!');
  console.log(`Draft ID: ${res.data.id}`);
  console.log(`Subject: ${subject}`);
  console.log(`To: shivampatkar2601@gmail.com`);
  console.log(`Attachment: shivam_patkar_resume.pdf`);
  console.log('Open Gmail > Drafts to review it!');
  console.log('======================================================\n');
}

createTestDraft().catch(console.error);
