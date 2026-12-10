import test from "node:test";
import assert from "node:assert/strict";
import { preview, defaults, duplicate, reviewImportedDestination } from "../app/matching.ts";

const parse = (post, settings = {}) =>
  preview(post, { ...defaults, ...settings }, "2026-12-09");
const post =
  "Company: Orbit\nSenior Backend Engineer 5–7 years\nJunior Frontend Developer 0-2 years\nPlease email jobs@orbit.test";
test("shared recruiter, different openings and experience", () => {
  const rows = parse(post);
  assert.deepEqual(
    rows.map((r) => r.decision),
    ["Outside rules", "Match"],
  );
  const [senior, junior] = rows.map((r) => r.fields);
  assert.equal(junior.post, post);
  assert.equal(junior.destination, senior.destination);
  assert.equal(duplicate(junior, senior), false);
  assert.ok(duplicate(junior, parse(post)[1].fields));
});
test("skill gaps and please do not block or invent a role", () => {
  const [row, ...other] = parse(
    "SDE I - 1-3 years\nSkills: Rust, Java, Python\nPlease apply via form only: https://jobs.test/form\nhr@jobs.test",
  );
  assert.equal(row.decision, "Match");
  assert.equal(row.fields.role, "SDE I");
  assert.equal(row.fields.channel, "Form");
  assert.equal(other.length, 0);
  assert.equal(parse("Please apply today")[0].fields.role, "");
});
test("one batch can contain a source, several emails and a DM", () => {
  const rows = parse(
    "React Native Developer 0-2 years\nhttps://www.linkedin.com/posts/123\njobs@team.test or hi@team.test\n---\nMobile Developer fresher\nDM me https://linkedin.com/in/abc",
  );
  assert.equal(rows[0].fields.source, "https://www.linkedin.com/posts/123");
  assert.equal(rows[0].fields.destination, "");
  assert.equal(rows[0].decision, "Review");
  assert.equal(rows[1].fields.channel, "DM");
  assert.equal(rows[1].decision, "Match");
});
test("custom roles and ranges can change a decision", () => {
  const raw = "QA Analyst 3+ years jobs@team.test";
  assert.equal(parse(raw)[0].decision, "Outside rules");
  assert.equal(
    parse(raw, { max: 4, aliases: "QA Analyst" })[0].decision,
    "Match",
  );
  assert.equal(
    parse(raw, { max: 4, aliases: "QA Analyst", actual: "2" })[0].decision,
    "Review",
  );
  assert.equal(
    parse("Java Developer 1 year hr@java.test")[0].decision,
    "Outside rules",
  );
});
test("conflicting methods, missing years, fees, expired or broken destinations need review", () => {
  for (const text of [
    "0-2 years https://jobs.test/apply jobs@team.test",
    "jobs@team.test",
    "1 year registration fee jobs@team.test",
    "1 year deadline: 2025-01-01 jobs@team.test",
    "1 year https://broken",
  ]) {
    assert.equal(
      parse("Full Stack Developer " + text)[0].decision,
      "Review",
      text,
    );
  }
});
test("different inline roles use their own contacts", () => {
  const rows = parse(
    "Backend Engineer 0-2 years jobs@one.test | Android Developer 5-7 years jobs@two.test",
  );
  assert.deepEqual(
    rows.map((r) => r.fields.destination),
    ["jobs@one.test", "jobs@two.test"],
  );
});

test("a sibling's destination never makes a contactless opening ready", () => {
  const front = "Frontend Developer — 0-2 years";
  for (const contact of ["backend@acme.test", "DM https://linkedin.com/in/backend", "Apply https://jobs.test/backend"]) {
    const back = "Backend Developer — 0-2 years — " + contact;
    for (const raw of [front + "\n" + back, back + "\n" + front, front + " | " + back]) {
      const rows = parse(raw);
      const missing = rows.find(row => row.fields.role === "Frontend Developer");
      const owner = rows.find(row => row.fields.role === "Backend Developer");
      assert.equal(missing.fields.destination, "");
      assert.equal(missing.decision, "Review");
      assert.equal(owner.fields.destination, contact.split(" ").at(-1));
      const legacy = { ...missing.fields, destination: owner.fields.destination,
        status: "Ready", events: [{label:"Imported from hiring post"}] };
      assert.equal(reviewImportedDestination(legacy).destination, "");
      assert.equal(reviewImportedDestination({...legacy,status:"Applied"}).destination, legacy.destination);
      assert.equal(reviewImportedDestination({...legacy,events:[{label:"Added to queue"}]}).destination, legacy.destination);
    }
  }
});
