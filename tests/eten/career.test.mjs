// Career & Development foundation (TI-1, 15 Dec 2026): scales, slugs, skill gap.
// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const {
  toProficiencyLevel,
  proficiencyLabel,
  seniorityLabel,
  isContentStatus,
  careerSlug,
  skillGap,
  linesToList,
  rolePublishProblems,
  domainPublishProblems,
} = await jiti.import("../../src/lib/eten/career.ts");

test("proficiency levels accept 1-4 only", () => {
  assert.equal(toProficiencyLevel(1), 1);
  assert.equal(toProficiencyLevel("4"), 4);
  for (const bad of [0, 5, "", "two", null, undefined, 2.5, "3x"]) {
    assert.equal(toProficiencyLevel(bad), null, String(bad));
  }
  assert.equal(proficiencyLabel(3), "Advanced");
  assert.equal(proficiencyLabel(null), "Not rated");
  assert.equal(seniorityLabel(4), "Lead");
});

test("content status", () => {
  assert.ok(isContentStatus("published"));
  assert.ok(!isContentStatus("live"));
});

test("career slugs", () => {
  assert.equal(
    careerSlug("Cloud Security Engineer"),
    "cloud-security-engineer",
  );
  assert.equal(
    careerSlug("  DevOps & Platform Engineering "),
    "devops-and-platform-engineering",
  );
  assert.equal(careerSlug("SOC Analyst (Tier 1)"), "soc-analyst-tier-1");
  assert.ok(careerSlug("a".repeat(80)).length <= 48);
});

const req = (id, label, requiredLevel, importance, skills) => ({
  id,
  label,
  requiredLevel,
  importance,
  skills: skills.map((s) => ({ skillId: s, skillName: s })),
});

const reqs = [
  req("r-net", "Cloud networking", 2, "required", [
    "azure-net",
    "aws-net",
    "gcp-net",
  ]),
  req("r-iac", "Infrastructure as code", 3, "required", ["bicep", "terraform"]),
  req("r-mon", "Monitoring", 2, "required", ["azure-mon"]),
  req("r-sec", "Security", 2, "required", ["sec"]),
  req("r-arch", "Architecture", 2, "required", ["arch"]),
  req("r-cost", "Cost management", 1, "optional", ["cost"]),
];

test("skill gap statuses", () => {
  const gap = skillGap(reqs, [
    { skillId: "aws-net", declaredLevel: 3 },
    { skillId: "terraform", declaredLevel: 1 },
    { skillId: "azure-mon", declaredLevel: null },
    { skillId: "arch", declaredLevel: 1, validatedLevel: 2 },
  ]);
  const by = Object.fromEntries(gap.items.map((i) => [i.id, i]));
  assert.equal(by["r-net"].status, "met_declared");
  assert.equal(by["r-net"].matchedSkillId, "aws-net");
  assert.equal(by["r-iac"].status, "below");
  assert.equal(by["r-iac"].shortBy, 2);
  assert.equal(by["r-mon"].status, "unrated");
  assert.equal(by["r-sec"].status, "missing");
  assert.equal(by["r-sec"].matchedSkillId, null);
  assert.equal(by["r-sec"].shortBy, 2);
  assert.equal(by["r-arch"].status, "met_validated");
  assert.equal(by["r-cost"].status, "missing");
  assert.equal(gap.requiredTotal, 5);
  assert.equal(gap.requiredMet, 2);
  assert.equal(gap.requiredValidated, 1);
});

test("any one matching skill meets a requirement; the best one is used", () => {
  const gap = skillGap(reqs, [
    { skillId: "azure-net", declaredLevel: 1 },
    { skillId: "gcp-net", declaredLevel: 2 },
    { skillId: "bicep", declaredLevel: 1 },
    { skillId: "terraform", declaredLevel: 2 },
  ]);
  const net = gap.items.find((i) => i.id === "r-net");
  assert.equal(net.status, "met_declared");
  assert.equal(net.matchedSkillId, "gcp-net");
  const iac = gap.items.find((i) => i.id === "r-iac");
  assert.equal(iac.status, "below");
  assert.equal(iac.matchedSkillId, "terraform");
  assert.equal(iac.shortBy, 1);
});

test("validated beats self-declared when both meet the level", () => {
  const gap = skillGap(reqs, [
    { skillId: "azure-net", declaredLevel: 4 },
    { skillId: "aws-net", declaredLevel: null, validatedLevel: 2 },
  ]);
  const net = gap.items.find((i) => i.id === "r-net");
  assert.equal(net.status, "met_validated");
  assert.equal(net.matchedSkillId, "aws-net");
});

test("a self-declared rating is never counted as validated", () => {
  const gap = skillGap(reqs, [{ skillId: "azure-net", declaredLevel: 4 }]);
  const net = gap.items.find((i) => i.id === "r-net");
  assert.equal(net.status, "met_declared");
  assert.equal(net.validatedLevel, null);
  assert.equal(gap.requiredValidated, 0);
});

test("validated below required still counts as a gap", () => {
  const gap = skillGap(reqs, [
    { skillId: "terraform", declaredLevel: null, validatedLevel: 2 },
  ]);
  const iac = gap.items.find((i) => i.id === "r-iac");
  assert.equal(iac.status, "below");
  assert.equal(iac.shortBy, 1);
});

test("order: required first, biggest gaps first, optional last", () => {
  const gap = skillGap(reqs, [
    { skillId: "aws-net", declaredLevel: 3 },
    { skillId: "terraform", declaredLevel: 1 },
  ]);
  // missing (short by 2, alphabetical), then below, then met, then optional
  assert.deepEqual(
    gap.items.map((i) => i.id),
    ["r-arch", "r-mon", "r-sec", "r-iac", "r-net", "r-cost"],
  );
});

test("empty role has no gaps", () => {
  const gap = skillGap([], [{ skillId: "aws-net", declaredLevel: 2 }]);
  assert.deepEqual(
    [gap.requiredTotal, gap.requiredMet, gap.items.length],
    [0, 0, 0],
  );
});

test("lines to list", () => {
  assert.deepEqual(linesToList("- One\n\n  * Two  \r\n• Three\n"), [
    "One",
    "Two",
    "Three",
  ]);
  assert.equal(linesToList(Array(20).fill("x").join("\n")).length, 12);
});

test("publish checks", () => {
  const ok = {
    summary: "A role",
    responsibilities: ["a", "b"],
    requirements: [
      { importance: "required", skillCount: 1 },
      { importance: "required", skillCount: 2 },
    ],
  };
  assert.deepEqual(rolePublishProblems(ok), []);
  assert.equal(rolePublishProblems({ ...ok, summary: " " }).length, 1);
  assert.equal(
    rolePublishProblems({
      ...ok,
      requirements: [{ importance: "required", skillCount: 0 }],
    }).length,
    2,
  );
  assert.deepEqual(
    domainPublishProblems({ summary: "x", publishedRoles: 1 }),
    [],
  );
  assert.equal(
    domainPublishProblems({ summary: "", publishedRoles: 0 }).length,
    2,
  );
});

test("review dates", async () => {
  const { toReviewDate, isUuid } = await jiti.import(
    "../../src/lib/eten/career.ts",
  );
  const today = new Date("2026-12-15T12:00:00Z");
  assert.equal(toReviewDate("2026-12-01", today), "2026-12-01");
  assert.equal(toReviewDate("2026-12-15", today), "2026-12-15");
  assert.equal(toReviewDate("2026-12-16", today), null); // future
  assert.equal(toReviewDate("2026-02-30", today), null); // not a real day
  assert.equal(toReviewDate("15/12/2026", today), null);
  assert.ok(isUuid("6f1c2d3e-4b5a-4c6d-8e7f-0a1b2c3d4e5f"));
  assert.ok(!isUuid("not-a-uuid"));
});
