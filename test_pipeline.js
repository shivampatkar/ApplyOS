import assert from 'assert';
import fs from 'fs';
import { extractEmails, analyzeJobPost } from './parser.js';
import { generateApplicationEmail } from './email_generator.js';
import { CONFIG } from './config.js';

console.log('--- RUNNING PIPELINE UNIT TESTS ---');

// 1. Email Extraction Test
console.log('Test 1: Email Extraction & Filtering');
const sampleText1 = `
We are hiring React Native Freshers!
Send your CV to careers@techstartup.in or hr.team@startup.io.
Do not send to info@example.com or support@linkedin.com.
Also recruiter [at] partner [dot] com is open.
`;
const extracted = extractEmails(sampleText1);
console.log('Extracted emails:', extracted);
assert.strictEqual(extracted.includes('careers@techstartup.in'), true);
assert.strictEqual(extracted.includes('hr.team@startup.io'), true);
assert.strictEqual(extracted.includes('recruiter@partner.com'), true);
assert.strictEqual(extracted.includes('info@example.com'), false, 'Should filter dummy example.com');
assert.strictEqual(extracted.includes('support@linkedin.com'), false, 'Should filter linkedin.com');
console.log('✓ Email extraction test passed!');

// 2. Role Analysis Test
console.log('\nTest 2: Role Classification');
const rnPost = 'Urgent hiring for React Native Developer (0-1 yr exp) with Expo, Zustand, and Mobile App experience.';
const fsPost = 'Looking for Full Stack Developer fresher with Node.js, Express, MongoDB, and React experience.';
const generalPost = 'Hiring Software Engineer Fresher with strong JavaScript and DSA background.';

const rnAnalysis = analyzeJobPost(rnPost);
const fsAnalysis = analyzeJobPost(fsPost);
const genAnalysis = analyzeJobPost(generalPost);

assert.strictEqual(rnAnalysis.roleType, 'react_native');
assert.strictEqual(fsAnalysis.roleType, 'full_stack');
assert.strictEqual(genAnalysis.roleType, 'general_software');
console.log('✓ Role classification test passed!');

// 3. Email Generator & AGENT.md Compliance Test
console.log('\nTest 3: AGENT.md & High Response Email Compliance');
const generatedRN = generateApplicationEmail({ postText: rnPost, recruiterName: 'Aarav' });
const generatedFS = generateApplicationEmail({ postText: fsPost, recruiterName: 'Priya' });

// Check 1: Subject line <= 8 words
const subjectWordsRN = generatedRN.subject.trim().split(/\s+/).length;
const subjectWordsFS = generatedFS.subject.trim().split(/\s+/).length;
assert.ok(subjectWordsRN <= 8, `Subject too long: ${generatedRN.subject}`);
assert.ok(subjectWordsFS <= 8, `Subject too long: ${generatedFS.subject}`);
console.log(`✓ Subject lines verified: "${generatedRN.subject}" (${subjectWordsRN} words), "${generatedFS.subject}" (${subjectWordsFS} words)`);

// Check 2: Zero pleasantries
const pleasantries = ['hope this email finds you well', 'hope you are doing well', 'good day', 'my name is'];
for (const p of pleasantries) {
  assert.strictEqual(generatedRN.body.toLowerCase().includes(p), false, `Forbidden pleasantry found: ${p}`);
  assert.strictEqual(generatedFS.body.toLowerCase().includes(p), false, `Forbidden pleasantry found: ${p}`);
}
console.log('✓ Zero pleasantries verified!');

// Check 3: Sentence count (3 to 5 sentences)
const sentenceCountRN = generatedRN.bodyParagraph.split(/(?<=[.?!])\s+/).filter(s => s.trim().length > 0).length;
const sentenceCountFS = generatedFS.bodyParagraph.split(/(?<=[.?!])\s+/).filter(s => s.trim().length > 0).length;
console.log(`Sentence counts: RN = ${sentenceCountRN}, FS = ${sentenceCountFS}`);
assert.ok(sentenceCountRN >= 3 && sentenceCountRN <= 5, 'RN body must be between 3 and 5 sentences');
assert.ok(sentenceCountFS >= 3 && sentenceCountFS <= 5, 'FS body must be between 3 and 5 sentences');
console.log('✓ 3-5 Sentences rule verified!');

// Check 4: Resume Selection
assert.strictEqual(generatedRN.defaultResumePath, CONFIG.resumes.reactNative);
assert.strictEqual(generatedFS.defaultResumePath, CONFIG.resumes.fullStack);
assert.ok(fs.existsSync(generatedRN.defaultResumePath), 'RN resume file must exist');
assert.ok(fs.existsSync(generatedFS.defaultResumePath), 'FS resume file must exist');
console.log('✓ Resume path mapping and file existence verified!');

console.log('\n========================================');
console.log('ALL PIPELINE UNIT TESTS PASSED (100%)');
console.log('========================================\n');
