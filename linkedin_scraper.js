import { chromium } from 'playwright';
import { CONFIG } from './config.js';
import { extractEmails } from './parser.js';

export async function getBrowserContext() {
  // Strategy 1: Try to connect to already running Chrome via CDP port 9222
  try {
    const browser = await chromium.connectOverCDP(CONFIG.chromeDebugUrl, { timeout: 3000 });
    const contexts = browser.contexts();
    const context = contexts.length > 0 ? contexts[0] : await browser.newContext();
    console.log('✓ Successfully connected to running Chrome via Remote Debugging (port 9222).');
    return { browser, context, isCDP: true };
  } catch (err) {
    console.log('No Chrome instance found on port 9222. Launching Chrome with persistent profile...');
  }

  // Strategy 2: Launch real Google Chrome with persistent profile
  const userDataDir = 'C:\\ChromeAutomationProfile';
  try {
    const context = await chromium.launchPersistentContext(userDataDir, {
      headless: false,
      channel: 'chrome',
      viewport: { width: 1280, height: 800 },
      args: ['--disable-blink-features=AutomationControlled', '--start-maximized']
    });
    console.log(`✓ Chrome launched with persistent profile at ${userDataDir}`);
    return { browser: null, context, isCDP: false };
  } catch (err) {
    console.warn('Could not launch Chrome via channel: chrome, falling back to default Chromium...');
    const context = await chromium.launchPersistentContext(userDataDir, {
      headless: false,
      viewport: { width: 1280, height: 800 },
      args: ['--disable-blink-features=AutomationControlled']
    });
    return { browser: null, context, isCDP: false };
  }
}

export async function searchLinkedInPosts(context, query, maxPosts = 10) {
  const page = await context.newPage();
  const searchUrl = `https://www.linkedin.com/search/results/content/?keywords=${encodeURIComponent(query)}&sortBy=%22date_posted%22`;

  console.log(`\nSearching query: "${query}"...`);
  console.log(`URL: ${searchUrl}`);

  try {
    await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForTimeout(4000);

    // Check if user needs to log in or hit an authwall
    const currentUrl = page.url();
    const isAuthwall = currentUrl.includes('authwall') || currentUrl.includes('/login') || currentUrl.includes('/checkpoint/');
    const hasLoginButton = await page.$('a[href*="login"], input[name="session_key"], button[data-id="sign-in-form__submit-btn"], .authwall-join-form');

    if (isAuthwall || hasLoginButton) {
      console.log('\n======================================================');
      console.log('⚠ LINKEDIN LOGIN REQUIRED');
      console.log('Please log in to your LinkedIn account in the opened Chrome window.');
      console.log('Once logged in, your session will be saved permanently in this profile.');
      console.log('Waiting for you to complete login (up to 2 minutes)...');
      console.log('======================================================\n');
      
      try {
        await page.waitForURL(url => !url.href.includes('authwall') && !url.href.includes('/login') && url.href.includes('linkedin.com/feed') || url.href.includes('linkedin.com/search'), { timeout: 120000 });
        console.log('✓ Login detected! Resuming search...');
        await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await page.waitForTimeout(4000);
      } catch (e) {
        console.log('Login timeout or skipped. Please run `start_browser.bat` to log in first.');
        await page.close();
        return [];
      }
    }

    // Scroll down 4 times to dynamically load recent posts
    for (let i = 0; i < 4; i++) {
      await page.evaluate(() => window.scrollBy(0, 1000));
      await page.waitForTimeout(1500);
    }

    // Expand "see more" buttons on posts to reveal hidden email addresses
    await page.evaluate(() => {
      const seeMoreButtons = document.querySelectorAll('button.feed-shared-inline-show-more-text__see-more-less-toggle, button[aria-label*="see more"], .see-more');
      seeMoreButtons.forEach(btn => btn.click());
    });
    await page.waitForTimeout(1000);

    // Extract post data
    const posts = await page.evaluate(() => {
      const results = [];
      const postElements = document.querySelectorAll('div[data-urn*="activity"], div.feed-shared-update-v2');

      postElements.forEach(el => {
        const textEl = el.querySelector('.update-components-text, .feed-shared-update-v2__description, .feed-shared-text');
        const actorEl = el.querySelector('.update-components-actor__name, .feed-shared-actor__name, span.visually-hidden');
        const linkEl = el.querySelector('a[href*="/feed/update/urn:li:activity:"], a.app-aware-link');

        const postText = textEl ? textEl.innerText.trim() : '';
        const actorName = actorEl ? actorEl.innerText.trim() : 'Recruiter';
        const postUrl = linkEl ? linkEl.href : '';

        if (postText.length > 20) {
          results.push({
            postText,
            actorName,
            postUrl
          });
        }
      });

      return results;
    });

    console.log(`Found ${posts.length} raw posts on feed.`);

    // Filter only posts containing valid recruiter emails
    const postsWithEmails = [];
    for (const post of posts) {
      const emails = extractEmails(post.postText);
      if (emails.length > 0) {
        postsWithEmails.push({
          ...post,
          emails
        });
      }
    }

    console.log(`Found ${postsWithEmails.length} posts with valid contact emails.`);
    await page.close();
    return postsWithEmails;
  } catch (err) {
    console.error(`Error during search for "${query}":`, err.message);
    try { await page.close(); } catch (e) {}
    return [];
  }
}
