import fs from 'fs';
import http from 'http';
import url from 'url';
import open from 'open';
import { google } from 'googleapis';

const CREDENTIALS_PATH = './credentials.json';
const TOKEN_PATH = './token.json';
const SCOPES = ['https://www.googleapis.com/auth/gmail.compose'];
const PORT = 3000;
const REDIRECT_URI = `http://localhost:${PORT}`;

async function getOAuth2Client() {
  if (!fs.existsSync(CREDENTIALS_PATH)) {
    throw new Error(`Credentials file not found at ${CREDENTIALS_PATH}`);
  }
  const content = JSON.parse(fs.readFileSync(CREDENTIALS_PATH, 'utf-8'));
  const keys = content.installed || content.web;
  return new google.auth.OAuth2(keys.client_id, keys.client_secret, REDIRECT_URI);
}

async function authenticate() {
  const oAuth2Client = await getOAuth2Client();

  if (fs.existsSync(TOKEN_PATH)) {
    const token = JSON.parse(fs.readFileSync(TOKEN_PATH, 'utf-8'));
    oAuth2Client.setCredentials(token);
    console.log('✓ Found existing token.json! Authentication is already complete.');
    return oAuth2Client;
  }

  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const parsedUrl = url.parse(req.url, true);
        if (parsedUrl.pathname === '/') {
          const code = parsedUrl.query.code;
          if (code) {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(`
              <html>
                <body style="font-family: sans-serif; text-align: center; padding: 50px;">
                  <h1 style="color: #2e7d32;">✓ Authentication Successful!</h1>
                  <p>Gmail API authorization granted successfully. You can close this tab and return to your terminal.</p>
                </body>
              </html>
            `);

            server.close();
            console.log('Exchanging auth code for tokens...');
            const { tokens } = await oAuth2Client.getToken(code);
            oAuth2Client.setCredentials(tokens);
            fs.writeFileSync(TOKEN_PATH, JSON.stringify(tokens, null, 2));
            console.log(`✓ Saved credentials to ${TOKEN_PATH}`);
            resolve(oAuth2Client);
          } else {
            res.writeHead(400, { 'Content-Type': 'text/plain' });
            res.end('Missing authorization code.');
            reject(new Error('Missing authorization code in query.'));
          }
        }
      } catch (err) {
        reject(err);
      }
    });

    server.listen(PORT, async () => {
      const authUrl = oAuth2Client.generateAuthUrl({
        access_type: 'offline',
        prompt: 'consent',
        scope: SCOPES,
      });

      console.log('\n======================================================');
      console.log('AUTHORIZATION REQUIRED FOR GMAIL API');
      console.log('======================================================');
      console.log('Opening your browser for authorization...');
      console.log('If browser does not open automatically, visit this URL:\n');
      console.log(authUrl);
      console.log('======================================================\n');

      try {
        await open(authUrl);
      } catch (e) {
        console.log('Could not open browser automatically. Please open the link manually above.');
      }
    });
  });
}

authenticate().catch(console.error);
