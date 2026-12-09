export function extractEmails(text) {
  if (!text) return [];

  // Normalize obfuscated emails like name [at] domain [dot] com or name(at)domain.com
  let normalized = text
    .replace(/\s*(\[at\]|\(at\))\s*/gi, '@')
    .replace(/\s*(\[dot\]|\(dot\))\s*/gi, '.');

  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  const matches = normalized.match(emailRegex) || [];

  const ignoreDomains = [
    'example.com',
    'domain.com',
    'yourcompany.com',
    'linkedin.com',
    'company.com',
    'email.com'
  ];

  const uniqueEmails = [...new Set(matches.map(e => e.toLowerCase().trim()))].filter(email => {
    const domain = email.split('@')[1];
    if (!domain) return false;
    if (ignoreDomains.includes(domain)) return false;
    if (email.endsWith('.png') || email.endsWith('.jpg') || email.endsWith('.jpeg')) return false;
    return true;
  });

  return uniqueEmails;
}

export function isSeniorRole(postText) {
  const lower = postText.toLowerCase();

  // Exclude high-seniority roles (5+ years, Lead, Principal, Architect)
  const seniorPatterns = [
    /\bsenior\b/,
    /\bsr\.\s*(developer|engineer|full stack|react)/,
    /\btech\s*lead\b/,
    /\bteam\s*lead\b/,
    /\bprincipal\b/,
    /\barchitect\b/,
    /[4-9]\s*\+\s*years?/,
    /[5-9]\s*to\s*[6-9]\s*years?/,
    /10\s*\+\s*years?/
  ];

  for (const pattern of seniorPatterns) {
    if (pattern.test(lower)) {
      // Check if it says "junior to senior" or "fresher or experienced"
      if (lower.includes('fresher') || lower.includes('junior') || lower.includes('0-1') || lower.includes('1-2')) {
        return false;
      }
      return true;
    }
  }

  return false;
}

export function analyzeJobPost(postText) {
  const lower = postText.toLowerCase();

  const isSenior = isSeniorRole(postText);

  const reactNativeKeywords = ['react native', 'react-native', 'expo', 'mobile app', 'ios', 'android', 'eas', 'reanimated'];
  const fullStackKeywords = ['full stack', 'fullstack', 'mern', 'node.js', 'nodejs', 'express', 'mongodb', 'backend', 'frontend', 'react.js', 'reactjs'];
  const generalSoftwareKeywords = ['software engineer', 'software developer', 'sde', 'javascript', 'typescript', 'java', 'web developer'];

  const foundRN = reactNativeKeywords.filter(k => lower.includes(k));
  const foundFS = fullStackKeywords.filter(k => lower.includes(k));
  const foundGeneral = generalSoftwareKeywords.filter(k => lower.includes(k));

  let roleType = 'general_software';
  if (foundRN.length > 0 && foundRN.length >= foundFS.length) {
    roleType = 'react_native';
  } else if (foundFS.length > 0) {
    roleType = 'full_stack';
  }

  // Detect specific tech skills mentioned in post
  const skillCatalog = [
    { name: 'Next.js', pattern: /\bnext(\.js)?\b/i },
    { name: 'TypeScript', pattern: /\btypescript\b|\bts\b/i },
    { name: 'React Native', pattern: /\breact[\s-]native\b/i },
    { name: 'React.js', pattern: /\breact(\.js)?\b/i },
    { name: 'Node.js', pattern: /\bnode(\.js)?\b/i },
    { name: 'Express.js', pattern: /\bexpress(\.js)?\b/i },
    { name: 'MongoDB', pattern: /\bmongodb?\b/i },
    { name: 'PostgreSQL', pattern: /\bpostgres(ql)?\b/i },
    { name: 'MySQL', pattern: /\bmysql\b/i },
    { name: 'Redis', pattern: /\bredis\b/i },
    { name: 'Docker', pattern: /\bdocker\b/i },
    { name: 'AWS', pattern: /\baws\b|\bamazon web services\b/i },
    { name: 'GraphQL', pattern: /\bgraphql\b/i },
    { name: 'WebSockets', pattern: /\bwebsocket(s)?\b|\bsocket\.io\b/i },
    { name: 'Tailwind CSS', pattern: /\btailwind(css)?\b/i },
    { name: 'Redux', pattern: /\bredux\b|\bredux toolkit\b/i },
    { name: 'Zustand', pattern: /\bzustand\b/i },
    { name: 'Prisma', pattern: /\bprisma\b/i }
  ];

  const detectedSkills = [];
  for (const item of skillCatalog) {
    if (item.pattern.test(lower)) {
      detectedSkills.push(item.name);
    }
  }

  return {
    roleType,
    isSenior,
    matchedKeywords: [...new Set([...foundRN, ...foundFS, ...foundGeneral])],
    detectedSkills
  };
}
