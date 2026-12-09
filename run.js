import fs from 'fs';
import { CONFIG } from './config.js';
import { getBrowserContext, searchLinkedInPosts } from './linkedin_scraper.js';
import { generateApplicationEmail } from './email_generator.js';
import { createGmailDraft, isAlreadyDrafted } from './gmail_service.js';
import { generateTailoredResume } from './resume_tailor.js';

async function main() {
  console.log('\n===============================================================');
  console.log('       LINKEDIN JOB HUNTER & GMAIL AUTO-DRAFTER');
  console.log('       Candidate: Shivam Patkar (Full Stack & React Native)');
  console.log('       Scope: 0-3 Years Exp / Dynamic Resume Tailoring');
  console.log('       Directives: AGENT.md & High Response Email Structure');
  console.log('===============================================================\n');

  if (!fs.existsSync('./token.json')) {
    console.error('❌ Error: Gmail API is not authenticated yet. Please run `npm run auth` first.');
    process.exit(1);
  }

  const { browser, context, isCDP } = await getBrowserContext();

  const allDrafted = [];

  try {
    for (const query of CONFIG.searchQueries) {
      const posts = await searchLinkedInPosts(context, query);

      for (const post of posts) {
        for (const email of post.emails) {
          if (isAlreadyDrafted(email, post.postUrl)) {
            console.log(`- Skipping ${email} (already drafted in previous run).`);
            continue;
          }

          const generated = generateApplicationEmail({
            postText: post.postText,
            recruiterName: post.actorName
          });

          // Check Seniority Filter
          if (generated.analysis.isSenior) {
            console.log(`- Skipping post from ${post.actorName} (${email}): Senior/Lead role detected.`);
            continue;
          }

          console.log(`\n🎯 Processing post from: ${post.actorName}`);
          console.log(`Target Email: ${email}`);
          console.log(`Role Classification: ${generated.roleType.toUpperCase()}`);
          console.log(`Detected Skills: ${generated.analysis.detectedSkills.join(', ') || 'Standard stack'}`);

          let finalResumePath = generated.defaultResumePath;

          // If job mentions specific skills, dynamically generate a tailored resume
          if (generated.analysis.detectedSkills.length > 0) {
            const recruiterSlug = `${post.actorName.replace(/\s+/g, '_')}_${email.split('@')[0]}`;
            console.log(`⚡ Tailoring resume with detected skills: [${generated.analysis.detectedSkills.join(', ')}]...`);
            finalResumePath = await generateTailoredResume({
              roleType: generated.roleType,
              detectedSkills: generated.analysis.detectedSkills,
              identifier: recruiterSlug
            });
            console.log(`✓ Tailored PDF compiled: ${finalResumePath}`);
          } else {
            console.log(`Using baseline resume: ${finalResumePath}`);
          }

          console.log(`Subject: "${generated.subject}"`);
          console.log(`\nEmail Draft Body:\n${generated.bodyParagraph}\n`);

          const draft = await createGmailDraft({
            to: email,
            subject: generated.subject,
            body: generated.body,
            attachmentPath: finalResumePath,
            postUrl: post.postUrl
          });

          console.log(`✓ Draft saved in Gmail! (Draft ID: ${draft.id})`);

          allDrafted.push({
            recruiter: post.actorName,
            email,
            role: generated.roleType,
            skills: generated.analysis.detectedSkills.join(', '),
            subject: generated.subject,
            draftId: draft.id
          });
        }
      }
    }
  } catch (err) {
    console.error('Error during execution:', err);
  } finally {
    if (context && !isCDP) {
      await context.close();
    }
    if (browser) {
      await browser.close();
    }
  }

  console.log('\n===============================================================');
  console.log('                      EXECUTION SUMMARY');
  console.log('===============================================================');
  if (allDrafted.length === 0) {
    console.log('No new recruiter hiring posts found to draft at this moment.');
  } else {
    console.log(`Successfully created ${allDrafted.length} new draft(s) in your Gmail:\n`);
    allDrafted.forEach((d, idx) => {
      console.log(`${idx + 1}. [${d.role.toUpperCase()}] ${d.email} | Skills: ${d.skills || 'Standard'} | Subject: "${d.subject}"`);
    });
    console.log('\n👉 Open Gmail > Drafts to review them and click Send!');
  }
  console.log('===============================================================\n');
}

main().catch(console.error);
