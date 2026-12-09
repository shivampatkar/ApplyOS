import fs from 'fs';
import path from 'path';
import { chromium } from 'playwright';
import { CONFIG } from './config.js';

export async function generateTailoredResume({ roleType = 'full_stack', detectedSkills = [], identifier = 'tailored' }) {
  // Ensure output directory exists
  const sanitizedId = identifier.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 30);
  const outDir = path.resolve(CONFIG.resumes.tailoredDir, sanitizedId);
  fs.mkdirSync(outDir, { recursive: true });

  const outputPath = path.resolve(outDir, 'shivam_patkar_resume.pdf');

  // Base skills categorization
  const languages = ['JavaScript (ES6+)', 'TypeScript', 'Java'];
  let frontend = ['React Native', 'Expo', 'React.js', 'NativeWind', 'Tailwind CSS', 'Zustand', 'TanStack Query', 'Vite', 'HTML5', 'CSS3'];
  let backend = ['Node.js', 'Express.js', 'REST API Design', 'WebSockets (Socket.IO)', 'JWT Authentication', 'Webhooks', 'Axios'];
  let databases = ['MongoDB', 'MySQL', 'Redis (Caching)', 'Firebase Realtime Database'];
  let devops = ['Git', 'GitHub', 'GitHub Actions', 'Docker', 'Render', 'Postman'];

  if (roleType === 'react_native') {
    devops.unshift('EAS Build (CI/CD)', 'EAS Update (OTA)', 'Google Play Console');
    frontend.unshift('React Navigation', 'React Native Reanimated');
  }

  // Dynamically inject any detected skills from the job post
  for (const skill of detectedSkills) {
    if (skill === 'Next.js' && !frontend.includes('Next.js')) frontend.push('Next.js');
    if (skill === 'PostgreSQL' && !databases.includes('PostgreSQL')) databases.push('PostgreSQL');
    if (skill === 'GraphQL' && !backend.includes('GraphQL')) backend.push('GraphQL');
    if (skill === 'AWS' && !devops.includes('AWS')) devops.push('AWS');
    if (skill === 'Docker' && !devops.includes('Docker')) devops.push('Docker');
    if (skill === 'Prisma' && !backend.includes('Prisma')) backend.push('Prisma');
    if (skill === 'Redux' && !frontend.includes('Redux Toolkit')) frontend.push('Redux Toolkit');
  }

  const titleHeader = roleType === 'react_native' 
    ? 'Full Stack Developer | React Native | MERN Stack'
    : 'Full Stack Developer | MERN Stack | React Native';

  const objectiveText = roleType === 'react_native'
    ? 'Results-driven Full Stack Developer with 1+ year of hands-on experience in React Native, React.js, Node.js, and MongoDB, passionate about turning real-world problems into fast, reliable products. Experienced in cross-platform mobile development, OTA updates, push notifications, and Play Store releases via Expo EAS. Looking to join a growth-oriented engineering team where I can take on bigger technical challenges, keep learning, and deliver impactful software that users love.'
    : 'Results-driven Full Stack Developer with 1+ year of hands-on experience in React Native, React.js, Node.js, and MongoDB, passionate about turning real-world problems into fast, reliable products. Experienced in full-stack architecture, high-throughput REST APIs, responsive UIs, and cloud deployments. Looking to join a growth-oriented engineering team where I can take on bigger technical challenges, keep learning, and deliver impactful software that users love.';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: 'Times New Roman', Times, serif;
    color: #111;
    line-height: 1.25;
    font-size: 9.8pt;
    padding: 24px 30px;
    background: #fff;
  }
  .header { text-align: center; margin-bottom: 6px; }
  .name { font-size: 19pt; font-weight: bold; letter-spacing: 0.5px; }
  .sub-title { font-size: 10.5pt; font-weight: 600; margin: 2px 0 3px 0; color: #222; }
  .contact { font-size: 8.8pt; color: #333; }
  .contact a { color: #000; text-decoration: none; }
  
  .section-title {
    font-size: 9.8pt;
    font-weight: bold;
    text-transform: uppercase;
    letter-spacing: 0.6px;
    border-bottom: 1px solid #111;
    margin-top: 6px;
    margin-bottom: 3px;
    padding-bottom: 1px;
  }

  .skills-row { margin-bottom: 1.5px; font-size: 8.8pt; }
  .skills-row b { color: #000; }

  .job-header { display: flex; justify-content: space-between; font-weight: bold; font-size: 9.2pt; }
  .job-sub { display: flex; justify-content: space-between; font-style: italic; font-size: 8.8pt; margin-bottom: 2px; }
  
  ul { padding-left: 15px; margin-top: 1px; margin-bottom: 4px; }
  li { margin-bottom: 1.5px; font-size: 8.8pt; text-align: justify; }

  .project-title { font-weight: bold; font-size: 9.2pt; margin-top: 3px; }
  .project-tech { font-style: italic; font-size: 8.4pt; color: #333; margin-bottom: 1.5px; }
</style>
</head>
<body>

<div class="header">
  <div class="name">SHIVAM PATKAR</div>
  <div class="sub-title">${titleHeader}</div>
  <div class="contact">
    Jabalpur, India | +91 9302386929 | shivampatkar2601@gmail.com | linkedin.com/in/shivam-patkar-26s01 | github.com/shivampatkar
  </div>
</div>

<div class="section-title">Career Objective</div>
<p style="font-size: 8.8pt; text-align: justify; margin-bottom: 4px;">${objectiveText}</p>

<div class="section-title">Technical Skills</div>
<div class="skills-row"><b>Languages:</b> ${languages.join(', ')}</div>
<div class="skills-row"><b>Frontend & Mobile:</b> ${frontend.join(', ')}</div>
<div class="skills-row"><b>Backend & APIs:</b> ${backend.join(', ')}</div>
<div class="skills-row"><b>Databases:</b> ${databases.join(', ')}</div>
<div class="skills-row"><b>DevOps & Tools:</b> ${devops.join(', ')}</div>
<div class="skills-row"><b>Concepts:</b> Role-Based Access Control (RBAC), Real-Time Systems, Payment Gateway Integration, Workflow Automation, Agile/Scrum</div>

<div class="section-title">Education</div>
<div class="job-header">
  <span>Shri Ram Institute of Technology (SRIT), Jabalpur</span>
  <span>2022 &ndash; 2026</span>
</div>
<div class="job-sub">
  <span>B.Tech in Computer Science and Engineering (CGPA: 7.73)</span>
  <span></span>
</div>

<div class="section-title">Experience</div>
<div class="job-header">
  <span>Full Stack Developer</span>
  <span>Apr 2025 &ndash; Present</span>
</div>
<div class="job-sub">
  <span>Ouranos Robotics Pvt. Ltd. (KrishiVerse)</span>
  <span>India</span>
</div>
<ul>
  <li>Fast-tracked from intern to full-time developer; single-handedly designed and launched Admin Operations Portal and B2B Vendor Portal from scratch, owning UI/UX, frontend, REST APIs, and database schemas.</li>
  <li>Co-developed and maintained the production KrishiVerse React Native app on Google Play, managing production EAS builds and sustaining 99.9% uptime for core IoT motor and irrigation workflows.</li>
  <li>Built real-time two-way WebRTC audio/video tele-consultation (Stream.io SDK, InCallManager) connecting farmers with agri-experts, with live appointment slot scheduling.</li>
  <li>Cut device lookup and pairing latency to under 20 ms using an in-memory Redis search index (180s TTL) with dual Serial Number and IMEI resolution.</li>
  <li>Automated manual operations across warranty claims, courier bookings (Delhivery/iCarry), and invoicing, resulting in faster turnaround and improved customer support.</li>
  <li>Boosted sprint velocity by 30%+ using AI tools (Cursor, Copilot, Claude); mentored junior developers on clean architecture and state management.</li>
</ul>

<div class="section-title">Projects</div>
<div class="project-title">KrishiVerse: Smart Farming & IoT Mobile App <span style="float: right; font-weight: normal; font-size: 8.4pt;">Google Play</span></div>
<div class="project-tech">React Native, Expo, NativeWind, Zustand, Axios, Stream.io, Razorpay, FCM, Express.js, MongoDB</div>
<ul>
  <li>Co-developed a production app on Google Play that lets farmers across India remotely control irrigation motors, monitor real-time soil telemetry, and receive timely alerts via FCM Push Notifications.</li>
  <li>Integrated Soil Doctor (Parth AI engine) with multi-step diagnosis flows, dynamic fertilizer reports, and in-app store with Razorpay checkout.</li>
</ul>

<div class="project-title">KrishiVerse: Admin Operations Portal & B2B Seller Portal <span style="float: right; font-weight: normal; font-size: 8.4pt;">Live Portal</span></div>
<div class="project-tech">React.js, Vite, TanStack Query, Tailwind CSS, Axios, Socket.IO, Stream Video SDK, jsPDF, Express.js, MongoDB</div>
<ul>
  <li>Single-handedly built the internal command center to manage users, IoT devices, orders, and sales, replacing manual dispatch coordination.</li>
  <li>Engineered virtualized TanStack Table grids for inventory, technician RMA queues, with one-click PDF invoices (jsPDF) and bulk ZIP downloads.</li>
</ul>

<div class="project-title">ChatSphere: Real-Time Messaging App <span style="float: right; font-weight: normal; font-size: 8.4pt;">GitHub | APK</span></div>
<div class="project-tech">React Native, Expo, Socket.IO, Zustand, NativeWind, Node.js, Express.js, MongoDB, JWT</div>
<ul>
  <li>Built a cross-platform chat app using Socket.IO and Zustand featuring bi-directional real-time messaging, persistent MongoDB history, and dynamic connection state banners.</li>
</ul>

<div class="section-title">Achievements</div>
<ul>
  <li><b>Employee of the Quarter (2x)</b> at Ouranos Robotics for automating manual processes and solo-shipping two enterprise web portals.</li>
</ul>

</body>
</html>`;

  // Render to PDF using system Google Chrome headless
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true });
  } catch (e) {
    browser = await chromium.launch({ headless: true });
  }
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  await page.pdf({
    path: outputPath,
    format: 'A4',
    printBackground: true,
    margin: { top: '8mm', right: '10mm', bottom: '8mm', left: '10mm' }
  });
  await browser.close();

  return outputPath;
}
