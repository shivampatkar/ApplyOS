import { CONFIG } from './config.js';
import { analyzeJobPost } from './parser.js';

export function generateApplicationEmail({ postText, recruiterName, companyName }) {
  const analysis = analyzeJobPost(postText);
  const { roleType, detectedSkills } = analysis;

  let subject = '';
  let opener = '';
  let hook = '';
  let defaultResumePath = '';

  const topSkills = detectedSkills.slice(0, 3).join(', ');

  if (roleType === 'react_native') {
    subject = 'React Native Developer - Shivam Patkar';
    opener = "I'm a Mobile & Full Stack Developer with 1+ year of production experience shipping React Native applications on Google Play with 99.9% uptime.";
    
    if (topSkills) {
      hook = `Saw your post hiring for a mobile developer with experience in ${topSkills} — in my current role at Ouranos Robotics, I built our core React Native app and managed end-to-end OTA updates.`;
    } else {
      hook = 'Saw your post hiring for an entry/1+ year React Native developer — in my current role at Ouranos Robotics, I co-developed our production app and automated builds via EAS.';
    }
    
    defaultResumePath = CONFIG.resumes.reactNative;
  } else if (roleType === 'full_stack') {
    subject = 'Full Stack Developer - Shivam Patkar';
    opener = "I'm a Full Stack Developer with 1+ year of production experience engineering React, Node.js, and MongoDB platforms serving active users.";
    
    if (topSkills) {
      hook = `Saw your post seeking a developer skilled in ${topSkills} — in my current position, I single-handedly architected our Admin and B2B portals with high-throughput REST APIs.`;
    } else {
      hook = 'Saw your post looking for a Full Stack developer — in my current position, I engineered enterprise web portals and cut database latency to under 20ms using Redis.';
    }
    
    defaultResumePath = CONFIG.resumes.fullStack;
  } else {
    subject = 'Software Engineer Application - Shivam Patkar';
    opener = "I'm a Software Engineer with 1+ year of hands-on production experience building full-stack web and mobile systems at Ouranos Robotics.";
    hook = topSkills
      ? `Saw your post looking for an engineer with skills in ${topSkills} — I specialize in JavaScript/TypeScript, scalable REST APIs, and modern component architectures.`
      : 'Saw your post hiring for a software developer — I specialize in JavaScript/TypeScript, scalable REST APIs, and modern frontend architectures.';
    defaultResumePath = CONFIG.resumes.fullStack;
  }

  const smallAsk = 'Would it be okay if I shared my resume with you?';

  // Strict 3-4 sentence body (zero pleasantries, maximum impact)
  const bodyParagraph = `${opener} ${hook} ${smallAsk}`;

  const signature = 
`Best regards,
Shivam Patkar
Full Stack Developer | React Native
Phone: ${CONFIG.profile.phone}
GitHub: ${CONFIG.profile.github}
LinkedIn: ${CONFIG.profile.linkedin}`;

  const fullEmailBody = `${bodyParagraph}\n\n${signature}`;

  return {
    subject,
    body: fullEmailBody,
    bodyParagraph,
    defaultResumePath,
    roleType,
    analysis
  };
}
