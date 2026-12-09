import assert from 'assert';
import fs from 'fs';
import { extractEmails, analyzeJobPost, isSeniorRole } from './parser.js';
import { generateApplicationEmail } from './email_generator.js';
import { generateTailoredResume } from './resume_tailor.js';

async function runTests() {
  console.log('--- RUNNING RESUME TAILOR & EXPERIENCE SCOPE TESTS ---');

  // Test 1: Seniority Filtering
  console.log('\nTest 1: Seniority Filter');
  const seniorPost = 'Hiring Senior Full Stack Engineer with 6+ years experience in Java and AWS. Mail to lead@enterprise.com';
  const midJuniorPost = 'Looking for React Native Developer (1-2 years experience) to join immediately. Send CV to hr@startup.in';
  const associatePost = 'We are hiring Associate Software Developer (0-1 yr exp) with Node and React. Email cv@tech.io';

  assert.strictEqual(isSeniorRole(seniorPost), true, 'Should detect senior role');
  assert.strictEqual(isSeniorRole(midJuniorPost), false, 'Should accept 1-2 years role');
  assert.strictEqual(isSeniorRole(associatePost), false, 'Should accept 0-1 yr role');
  console.log('✓ Seniority filter verified!');

  // Test 2: Skill Extraction
  console.log('\nTest 2: Skill Detection');
  const customPost = 'Hiring Full Stack developer (1-2 yrs). Must have hands-on experience in Next.js, PostgreSQL, Docker, and TypeScript. Send CV to recruiter@innovate.co';
  const analysis = analyzeJobPost(customPost);
  console.log('Detected skills:', analysis.detectedSkills);
  assert.ok(analysis.detectedSkills.includes('Next.js'));
  assert.ok(analysis.detectedSkills.includes('PostgreSQL'));
  assert.ok(analysis.detectedSkills.includes('Docker'));
  assert.ok(analysis.detectedSkills.includes('TypeScript'));
  console.log('✓ Skill detection verified!');

  // Test 3: Dynamic Resume Tailoring (PDF Generation via Playwright)
  console.log('\nTest 3: Dynamic Resume Tailoring PDF Generation');
  const tailoredPdfPath = await generateTailoredResume({
    roleType: analysis.roleType,
    detectedSkills: analysis.detectedSkills,
    identifier: 'test_recruiter_innovate'
  });

  console.log('Generated Tailored PDF path:', tailoredPdfPath);
  assert.ok(fs.existsSync(tailoredPdfPath), 'Tailored PDF file must exist on disk');
  const stats = fs.statSync(tailoredPdfPath);
  console.log(`Tailored PDF size: ${stats.size} bytes`);
  assert.ok(stats.size > 10000, 'PDF size should be valid (>10KB)');
  console.log('✓ Dynamic PDF generation verified!');

  // Test 4: Email Generation with Injected Skills
  console.log('\nTest 4: Email Generation with Injected Skills');
  const generated = generateApplicationEmail({
    postText: customPost,
    recruiterName: 'Anjali Sharma'
  });

  console.log('Subject:', generated.subject);
  console.log('Body paragraph:', generated.bodyParagraph);

  // Subject under 8 words
  const words = generated.subject.trim().split(/\s+/).length;
  assert.ok(words <= 8, `Subject must be <= 8 words, got ${words}`);

  // 3 to 5 sentences
  const sentences = generated.bodyParagraph.split(/(?<=[.?!])\s+/).filter(s => s.trim().length > 0).length;
  console.log(`Sentence count: ${sentences}`);
  assert.ok(sentences >= 3 && sentences <= 5, `Sentence count must be 3-5, got ${sentences}`);

  // Zero pleasantries
  assert.strictEqual(generated.body.toLowerCase().includes('hope this finds you'), false);
  assert.strictEqual(generated.body.toLowerCase().includes('hope you are doing well'), false);
  console.log('✓ AGENT.md compliance with injected skills verified!');

  console.log('\n======================================================');
  console.log('ALL ADVANCED PIPELINE TESTS PASSED SUCCESSFULLY (100%)');
  console.log('======================================================\n');
}

runTests().catch(err => {
  console.error('Test failed:', err);
  process.exit(1);
});
