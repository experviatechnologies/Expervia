-- ============================================================================
-- ETEN - 77 - Career & Development: role requirements + draft starter content
--             (TI-2) (15 Dec 2026)
-- ----------------------------------------------------------------------------
-- Run AFTER 76. Idempotent (safe to re-run). Content rows are only inserted
-- when missing (keyed on slug / role + label), so re-running never overwrites
-- edits made in /admin/careers.
--
-- 1. Requirements replace per-skill competencies.
--    ETEN skills are vendor-specific (Azure Networking, AWS VPC, GCP VPC) but
--    a role such as Cloud Engineer needs "cloud networking" on any vendor. So a
--    role now lists REQUIREMENTS ("Cloud networking, level 2"), and each
--    requirement is met by ANY ONE of its linked skills.
--      career_role_requirements   id, role, label, required level, required
--                                 or optional, sort
--      career_requirement_skills  the skills that can meet a requirement
--    career_role_competencies (created empty in 76) is dropped. The drop is
--    refused if it somehow holds rows.
--
-- 2. Draft starter content for the first three career areas (decision D1):
--    Cloud Engineering, Cybersecurity, DevOps & Platform Engineering.
--    Written by engineering as a starting point. EVERYTHING IS DRAFT: members
--    see nothing until an admin reviews and publishes it in /admin/careers
--    (decision D2). It must be reviewed by a subject-matter owner first.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Requirements model
-- ---------------------------------------------------------------------------
do $$
begin
  -- Nested on purpose: the table may already be gone on a re-run, and an
  -- "and" would still make Postgres read it.
  if to_regclass('public.career_role_competencies') is not null then
    if exists (select 1 from public.career_role_competencies) then
      raise exception 'career_role_competencies has rows; migrate them before running 77';
    end if;
  end if;
end $$;

drop table if exists public.career_role_competencies;

create table if not exists public.career_role_requirements (
  id             uuid primary key default gen_random_uuid(),
  role_id        uuid not null references public.career_roles (id) on delete cascade,
  label          text not null
                 constraint career_role_requirements_label_check
                 check (char_length(btrim(label)) between 2 and 80),
  required_level smallint not null
                 constraint career_role_requirements_level_check
                 check (required_level between 1 and 4),
  importance     text not null default 'required'
                 constraint career_role_requirements_importance_check
                 check (importance in ('required','optional')),
  sort           int not null default 0,
  created_at     timestamptz not null default now(),
  unique (role_id, label)
);

create index if not exists career_role_requirements_role_idx
  on public.career_role_requirements (role_id, sort);

create table if not exists public.career_requirement_skills (
  requirement_id uuid not null
                 references public.career_role_requirements (id) on delete cascade,
  skill_id       uuid not null references public.skills (id) on delete cascade,
  primary key (requirement_id, skill_id)
);

create index if not exists career_requirement_skills_skill_idx
  on public.career_requirement_skills (skill_id);

alter table public.career_role_requirements enable row level security;
alter table public.career_requirement_skills enable row level security;
revoke all on public.career_role_requirements from anon, authenticated;
revoke all on public.career_requirement_skills from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Draft starter content
-- ---------------------------------------------------------------------------
-- Seed helpers, dropped again at the end of this file.

-- A requirement on a role, met by any of the listed skill slugs. Unknown
-- slugs are skipped, so a renamed skill never breaks the seed.
create or replace function public.career_seed_req(
  p_role text, p_label text, p_level int, p_importance text, p_sort int,
  p_skills text[]
) returns void language plpgsql as $$
declare
  v_role uuid;
  v_req uuid;
begin
  select id into v_role from public.career_roles where slug = p_role;
  if v_role is null then return; end if;

  insert into public.career_role_requirements
    (role_id, label, required_level, importance, sort)
  values (v_role, p_label, p_level, p_importance, p_sort)
  on conflict (role_id, label) do nothing;

  select id into v_req from public.career_role_requirements
  where role_id = v_role and label = p_label;

  insert into public.career_requirement_skills (requirement_id, skill_id)
  select v_req, s.id from public.skills s where s.slug = any (p_skills)
  on conflict do nothing;
end $$;

create or replace function public.career_seed_next(
  p_from text, p_to text, p_note text
) returns void language sql as $$
  insert into public.career_role_transitions (from_role_id, to_role_id, note)
  select f.id, t.id, p_note
  from public.career_roles f, public.career_roles t
  where f.slug = p_from and t.slug = p_to
  on conflict do nothing;
$$;

-- Areas -----------------------------------------------------------------------
insert into public.career_domains (slug, name, summary, sort)
values
  ('cloud-engineering', 'Cloud Engineering',
   'Design, build and run infrastructure on Azure, AWS and Google Cloud: from supporting cloud workloads to architecting whole platforms.',
   1),
  ('cybersecurity', 'Cybersecurity',
   'Protect people, systems and data: monitor and respond to threats, engineer secure systems, and manage risk and compliance.',
   2),
  ('devops-platform-engineering', 'DevOps & Platform Engineering',
   'Help teams ship software quickly and safely: automate delivery, run reliable systems and build the platforms engineers rely on.',
   3)
on conflict (slug) do nothing;

insert into public.career_domain_pods (domain_id, pod_id)
select d.id, p.id
from (values
  ('cloud-engineering', 'azure-infra'),
  ('cloud-engineering', 'aws'),
  ('cloud-engineering', 'gcp'),
  ('cybersecurity', 'security'),
  ('cybersecurity', 'isc2-cybersecurity'),
  ('cybersecurity', 'isaca-cybersecurity'),
  ('devops-platform-engineering', 'devops'),
  ('devops-platform-engineering', 'dev-tools')
) as v(domain_slug, pod_slug)
join public.career_domains d on d.slug = v.domain_slug
join public.pods p on p.slug = v.pod_slug
on conflict do nothing;

-- Roles -----------------------------------------------------------------------
insert into public.career_roles
  (domain_id, slug, title, seniority, sort, summary, responsibilities,
   entry_expectations, evidence_examples)
select d.id, v.slug, v.title, v.seniority, v.sort, v.summary,
       v.responsibilities, v.entry, v.evidence
from (values
  -- Cloud Engineering
  ('cloud-engineering', 'cloud-support-associate', 'Cloud Support Associate', 1, 1,
   'Keeps cloud workloads healthy day to day: handles tickets, monitors resources and fixes common problems with guidance.',
   array['Respond to cloud support tickets and escalate complex issues',
         'Monitor virtual machines, storage and network health',
         'Manage user access requests following agreed procedures',
         'Document fixes and keep runbooks up to date'],
   'IT support or systems administration background, or a recognised cloud fundamentals certification.',
   array['A fundamentals certification such as AZ-900, AWS Cloud Practitioner or Google Cloud Digital Leader',
         'A home lab: a virtual machine, storage account and virtual network you deployed and secured',
         'A runbook you wrote for a common support task']),
  ('cloud-engineering', 'cloud-administrator', 'Cloud Administrator', 2, 2,
   'Runs the cloud environment for an organisation: provisions resources, manages identity and access, controls cost and keeps backups and monitoring in place.',
   array['Provision and configure compute, storage and networking',
         'Manage identities, roles and access policies',
         'Set up monitoring, alerts and backups',
         'Track and optimise cloud spending'],
   'About a year supporting cloud or on-premises infrastructure.',
   array['An administrator certification such as AZ-104 or AWS SysOps Administrator',
         'A monitored environment with alerts and a tested backup and restore',
         'A cost report with savings you identified']),
  ('cloud-engineering', 'cloud-engineer', 'Cloud Engineer', 2, 3,
   'Builds cloud infrastructure as code and automates deployments so environments are repeatable, secure and well monitored.',
   array['Build infrastructure with Terraform, Bicep or CloudFormation',
         'Design networks, identity and storage for new workloads',
         'Automate deployments and routine operations',
         'Improve reliability, security and cost of existing environments'],
   'Hands-on experience administering cloud resources and writing scripts.',
   array['A public repository with infrastructure as code for a multi-tier application',
         'A migration or automation project you led, with before and after results',
         'An associate-level engineering certification']),
  ('cloud-engineering', 'cloud-architect', 'Cloud Architect', 3, 4,
   'Designs cloud solutions that meet business, security and cost goals, and guides engineering teams through delivery.',
   array['Translate business requirements into cloud architectures',
         'Set standards for networking, identity, security and resilience',
         'Review designs and weigh cost, performance and risk trade-offs',
         'Mentor engineers and present designs to stakeholders'],
   'Several years building cloud solutions, including at least one large design you owned.',
   array['An architecture design document with the trade-offs you made',
         'An expert-level certification such as AZ-305 or AWS Solutions Architect Professional',
         'A well-architected review you carried out, with the improvements that followed']),
  -- Cybersecurity
  ('cybersecurity', 'soc-analyst', 'SOC Analyst', 1, 1,
   'Watches for threats in a security operations centre: triages alerts, investigates suspicious activity and escalates real incidents.',
   array['Monitor security alerts in the SIEM and triage them',
         'Investigate suspicious sign-ins, endpoints and network traffic',
         'Escalate and document confirmed incidents',
         'Tune detection rules to reduce false positives'],
   'IT support, networking or a security fundamentals certification.',
   array['A security fundamentals certification such as ISC2 CC, Security+ or SC-900',
         'Write-ups of investigations from a lab or capture-the-flag platform',
         'Detection rules or queries you wrote and tested']),
  ('cybersecurity', 'security-engineer', 'Security Engineer', 2, 2,
   'Builds and maintains security controls: hardens systems, manages identity and endpoint protection and supports incident response.',
   array['Deploy and tune endpoint, identity and network security controls',
         'Harden systems against agreed baselines',
         'Support incident response and root-cause analysis',
         'Automate security checks and reporting'],
   'Experience in security operations, systems administration or networking.',
   array['A hardening project with measurable results',
         'An engineer-level certification such as SC-200, SC-300 or CySA+',
         'An incident you helped contain, with the lessons learned']),
  ('cybersecurity', 'cloud-security-engineer', 'Cloud Security Engineer', 3, 3,
   'Secures cloud environments: identity, network segmentation, workload protection and compliance across Azure, AWS or Google Cloud.',
   array['Design secure identity and access for cloud workloads',
         'Segment cloud networks and protect workloads',
         'Apply Zero Trust principles across cloud services',
         'Monitor cloud security posture and fix findings'],
   'Security engineering experience plus hands-on cloud administration.',
   array['A cloud security posture review with the fixes you made',
         'A certification such as AZ-500, AWS Security Specialty or Google Professional Cloud Security Engineer',
         'Infrastructure as code with security controls built in']),
  ('cybersecurity', 'grc-analyst', 'GRC Analyst', 2, 4,
   'Manages governance, risk and compliance: maintains policies, assesses risks and prepares the organisation for audits.',
   array['Maintain security policies and control frameworks',
         'Run risk assessments and track treatment plans',
         'Prepare evidence for internal and external audits',
         'Advise teams on compliance requirements such as NDPA, ISO 27001 and PCI DSS'],
   'Background in IT, audit, risk or compliance.',
   array['A risk register or control assessment you produced',
         'A certification such as ISACA CISA, CRISC or ISO 27001 Lead Implementer',
         'An audit you helped prepare for']),
  ('cybersecurity', 'security-architect', 'Security Architect', 4, 5,
   'Sets the security direction for systems and the organisation: designs secure architectures and balances risk, cost and usability.',
   array['Define security architecture and standards',
         'Review solution designs for security risk',
         'Lead Zero Trust and identity strategy',
         'Advise leadership on security risk and investment'],
   'Many years across security engineering, cloud and risk, including leading teams or programmes.',
   array['A security architecture you designed and the risks it addressed',
         'A senior certification such as CISSP, CISM or SC-100',
         'A security strategy or roadmap you led']),
  -- DevOps & Platform Engineering
  ('devops-platform-engineering', 'junior-devops-engineer', 'Junior DevOps Engineer', 1, 1,
   'Supports delivery pipelines and environments: maintains builds, containers and scripts under the guidance of senior engineers.',
   array['Maintain CI/CD pipelines and fix failing builds',
         'Package applications in containers',
         'Write scripts to automate routine tasks',
         'Keep environments and documentation up to date'],
   'Basic programming or scripting and familiarity with Git.',
   array['A repository with a working CI pipeline you built',
         'A containerised application you deployed',
         'Automation scripts you wrote']),
  ('devops-platform-engineering', 'devops-engineer', 'DevOps Engineer', 2, 2,
   'Automates how software is built, tested and released, and runs the infrastructure it lives on.',
   array['Design and run CI/CD pipelines',
         'Manage infrastructure as code',
         'Run containers in production',
         'Set up monitoring and respond to incidents'],
   'Experience with scripting, Git, containers and at least one cloud provider.',
   array['A pipeline that builds, tests and deploys to a cloud environment',
         'Infrastructure as code for a full environment',
         'A certification such as AZ-400 or AWS DevOps Engineer']),
  ('devops-platform-engineering', 'site-reliability-engineer', 'Site Reliability Engineer', 3, 3,
   'Keeps production reliable: defines service levels, improves observability and leads incident response and post-incident reviews.',
   array['Define and track service level objectives',
         'Build observability: metrics, logs, traces and alerts',
         'Lead incident response and blameless reviews',
         'Remove toil through automation'],
   'Several years running production systems as a DevOps, systems or software engineer.',
   array['SLOs and dashboards you defined for a real service',
         'A post-incident review you led',
         'Automation that removed repetitive operational work']),
  ('devops-platform-engineering', 'platform-engineer', 'Platform Engineer', 3, 4,
   'Builds the internal platform engineering teams use to ship: Kubernetes, paved-road pipelines and self-service infrastructure.',
   array['Build and run Kubernetes platforms',
         'Offer self-service templates for pipelines and infrastructure',
         'Standardise security and observability across teams',
         'Measure and improve developer experience'],
   'Strong DevOps experience including Kubernetes and infrastructure as code.',
   array['A Kubernetes platform or cluster setup you built',
         'Reusable pipeline or infrastructure templates adopted by other teams',
         'A certification such as CKA or CKAD'])
) as v(domain_slug, slug, title, seniority, sort, summary, responsibilities,
       entry, evidence)
join public.career_domains d on d.slug = v.domain_slug
on conflict (slug) do nothing;

-- Requirements: label, level, required/optional, sort, any of these skills ---
-- Cloud Support Associate
select public.career_seed_req('cloud-support-associate', 'Cloud compute', 1, 'required', 1,
  array['azure-infra-compute','aws-compute','gcp-compute']);
select public.career_seed_req('cloud-support-associate', 'Cloud networking', 1, 'required', 2,
  array['azure-infra-networking','aws-networking','gcp-networking']);
select public.career_seed_req('cloud-support-associate', 'Cloud storage and backup', 1, 'required', 3,
  array['azure-infra-storage','aws-storage','gcp-storage']);
select public.career_seed_req('cloud-support-associate', 'Cloud identity and access', 1, 'required', 4,
  array['security-identity','aws-iam','gcp-iam']);
select public.career_seed_req('cloud-support-associate', 'Monitoring', 1, 'optional', 5,
  array['azure-infra-monitoring','devops-observability']);

-- Cloud Administrator
select public.career_seed_req('cloud-administrator', 'Cloud compute', 2, 'required', 1,
  array['azure-infra-compute','aws-compute','gcp-compute']);
select public.career_seed_req('cloud-administrator', 'Cloud networking', 2, 'required', 2,
  array['azure-infra-networking','aws-networking','gcp-networking']);
select public.career_seed_req('cloud-administrator', 'Cloud storage and backup', 2, 'required', 3,
  array['azure-infra-storage','aws-storage','gcp-storage']);
select public.career_seed_req('cloud-administrator', 'Cloud identity and access', 2, 'required', 4,
  array['security-identity','aws-iam','gcp-iam']);
select public.career_seed_req('cloud-administrator', 'Monitoring', 2, 'required', 5,
  array['azure-infra-monitoring','devops-observability']);
select public.career_seed_req('cloud-administrator', 'Infrastructure as code', 1, 'optional', 6,
  array['azure-infra-iac','devops-terraform']);

-- Cloud Engineer
select public.career_seed_req('cloud-engineer', 'Infrastructure as code', 3, 'required', 1,
  array['azure-infra-iac','devops-terraform']);
select public.career_seed_req('cloud-engineer', 'Cloud compute', 3, 'required', 2,
  array['azure-infra-compute','aws-compute','gcp-compute']);
select public.career_seed_req('cloud-engineer', 'Cloud networking', 3, 'required', 3,
  array['azure-infra-networking','aws-networking','gcp-networking']);
select public.career_seed_req('cloud-engineer', 'Cloud identity and access', 2, 'required', 4,
  array['security-identity','aws-iam','gcp-iam']);
select public.career_seed_req('cloud-engineer', 'CI/CD automation', 2, 'required', 5,
  array['devops-cicd','dev-tools-cicd']);
select public.career_seed_req('cloud-engineer', 'Containers', 2, 'optional', 6,
  array['devops-docker','dev-tools-containers']);
select public.career_seed_req('cloud-engineer', 'Serverless', 2, 'optional', 7,
  array['aws-serverless','gcp-functions']);

-- Cloud Architect
select public.career_seed_req('cloud-architect', 'Cloud architecture', 4, 'required', 1,
  array['azure-infra-architecture','aws-well-architected']);
select public.career_seed_req('cloud-architect', 'Cloud networking', 3, 'required', 2,
  array['azure-infra-networking','aws-networking','gcp-networking']);
select public.career_seed_req('cloud-architect', 'Cloud identity and access', 3, 'required', 3,
  array['security-identity','aws-iam','gcp-iam']);
select public.career_seed_req('cloud-architect', 'Infrastructure as code', 3, 'required', 4,
  array['azure-infra-iac','devops-terraform']);
select public.career_seed_req('cloud-architect', 'Zero Trust security', 2, 'required', 5,
  array['security-zero-trust']);
select public.career_seed_req('cloud-architect', 'Data platforms', 2, 'optional', 6,
  array['gcp-bigquery','data-ai-engineering']);

-- SOC Analyst
select public.career_seed_req('soc-analyst', 'Security operations and SIEM', 2, 'required', 1,
  array['isc2-secops','security-sentinel']);
select public.career_seed_req('soc-analyst', 'Incident response', 1, 'required', 2,
  array['isc2-incident-response']);
select public.career_seed_req('soc-analyst', 'Threat protection', 1, 'required', 3,
  array['security-defender','security-threat']);
select public.career_seed_req('soc-analyst', 'Network security', 1, 'required', 4,
  array['isc2-network-security']);
select public.career_seed_req('soc-analyst', 'Identity and access management', 1, 'optional', 5,
  array['isc2-iam','security-identity']);

-- Security Engineer
select public.career_seed_req('security-engineer', 'Network security', 3, 'required', 1,
  array['isc2-network-security']);
select public.career_seed_req('security-engineer', 'Threat protection', 2, 'required', 2,
  array['security-defender','security-threat']);
select public.career_seed_req('security-engineer', 'Identity and access management', 2, 'required', 3,
  array['isc2-iam','security-identity']);
select public.career_seed_req('security-engineer', 'Security operations and SIEM', 2, 'required', 4,
  array['isc2-secops','security-sentinel']);
select public.career_seed_req('security-engineer', 'Cryptography', 2, 'required', 5,
  array['isc2-cryptography']);
select public.career_seed_req('security-engineer', 'Zero Trust security', 1, 'optional', 6,
  array['security-zero-trust']);

-- Cloud Security Engineer
select public.career_seed_req('cloud-security-engineer', 'Cloud identity and access', 3, 'required', 1,
  array['security-identity','aws-iam','gcp-iam']);
select public.career_seed_req('cloud-security-engineer', 'Cloud networking', 2, 'required', 2,
  array['azure-infra-networking','aws-networking','gcp-networking']);
select public.career_seed_req('cloud-security-engineer', 'Zero Trust security', 2, 'required', 3,
  array['security-zero-trust']);
select public.career_seed_req('cloud-security-engineer', 'Threat protection', 2, 'required', 4,
  array['security-defender','security-threat']);
select public.career_seed_req('cloud-security-engineer', 'Infrastructure as code', 2, 'optional', 5,
  array['azure-infra-iac','devops-terraform']);
select public.career_seed_req('cloud-security-engineer', 'Compliance', 1, 'optional', 6,
  array['security-purview','isaca-compliance']);

-- GRC Analyst
select public.career_seed_req('grc-analyst', 'Risk management', 2, 'required', 1,
  array['isc2-risk','isaca-risk']);
select public.career_seed_req('grc-analyst', 'Governance', 2, 'required', 2,
  array['isaca-governance','isaca-security-mgmt']);
select public.career_seed_req('grc-analyst', 'Compliance', 2, 'required', 3,
  array['isaca-compliance','security-purview']);
select public.career_seed_req('grc-analyst', 'IT audit and assurance', 1, 'required', 4,
  array['isaca-audit','isaca-assurance']);
select public.career_seed_req('grc-analyst', 'Identity and access management', 1, 'optional', 5,
  array['isc2-iam','security-identity']);

-- Security Architect
select public.career_seed_req('security-architect', 'Zero Trust security', 3, 'required', 1,
  array['security-zero-trust']);
select public.career_seed_req('security-architect', 'Identity and access management', 3, 'required', 2,
  array['isc2-iam','security-identity']);
select public.career_seed_req('security-architect', 'Network security', 3, 'required', 3,
  array['isc2-network-security']);
select public.career_seed_req('security-architect', 'Risk management', 3, 'required', 4,
  array['isc2-risk','isaca-risk']);
select public.career_seed_req('security-architect', 'Governance', 2, 'required', 5,
  array['isaca-governance','isaca-security-mgmt']);
select public.career_seed_req('security-architect', 'Cloud architecture', 2, 'optional', 6,
  array['azure-infra-architecture','aws-well-architected']);

-- Junior DevOps Engineer
select public.career_seed_req('junior-devops-engineer', 'Git and version control', 2, 'required', 1,
  array['dev-tools-git']);
select public.career_seed_req('junior-devops-engineer', 'CI/CD pipelines', 1, 'required', 2,
  array['devops-cicd','dev-tools-cicd']);
select public.career_seed_req('junior-devops-engineer', 'Containers', 1, 'required', 3,
  array['devops-docker','dev-tools-containers']);
select public.career_seed_req('junior-devops-engineer', 'Scripting and programming', 1, 'required', 4,
  array['dev-tools-development','swe-fundamentals']);
select public.career_seed_req('junior-devops-engineer', 'Cloud compute', 1, 'optional', 5,
  array['azure-infra-compute','aws-compute','gcp-compute']);

-- DevOps Engineer
select public.career_seed_req('devops-engineer', 'CI/CD pipelines', 3, 'required', 1,
  array['devops-cicd','dev-tools-cicd']);
select public.career_seed_req('devops-engineer', 'Git and version control', 3, 'required', 2,
  array['dev-tools-git']);
select public.career_seed_req('devops-engineer', 'Containers', 2, 'required', 3,
  array['devops-docker','dev-tools-containers']);
select public.career_seed_req('devops-engineer', 'Infrastructure as code', 2, 'required', 4,
  array['devops-terraform','azure-infra-iac']);
select public.career_seed_req('devops-engineer', 'Observability', 2, 'required', 5,
  array['devops-observability','azure-infra-monitoring']);
select public.career_seed_req('devops-engineer', 'Cloud compute', 2, 'required', 6,
  array['azure-infra-compute','aws-compute','gcp-compute']);
select public.career_seed_req('devops-engineer', 'Kubernetes', 1, 'optional', 7,
  array['devops-kubernetes']);
select public.career_seed_req('devops-engineer', 'Testing and QA', 2, 'optional', 8,
  array['dev-tools-testing','swe-testing']);

-- Site Reliability Engineer
select public.career_seed_req('site-reliability-engineer', 'Site reliability practices', 3, 'required', 1,
  array['devops-sre']);
select public.career_seed_req('site-reliability-engineer', 'Observability', 3, 'required', 2,
  array['devops-observability','azure-infra-monitoring']);
select public.career_seed_req('site-reliability-engineer', 'Scripting and programming', 3, 'required', 3,
  array['dev-tools-development','swe-fundamentals']);
select public.career_seed_req('site-reliability-engineer', 'Kubernetes', 2, 'required', 4,
  array['devops-kubernetes']);
select public.career_seed_req('site-reliability-engineer', 'Infrastructure as code', 2, 'required', 5,
  array['devops-terraform','azure-infra-iac']);
select public.career_seed_req('site-reliability-engineer', 'CI/CD pipelines', 2, 'optional', 6,
  array['devops-cicd','dev-tools-cicd']);

-- Platform Engineer
select public.career_seed_req('platform-engineer', 'Kubernetes', 3, 'required', 1,
  array['devops-kubernetes']);
select public.career_seed_req('platform-engineer', 'Infrastructure as code', 3, 'required', 2,
  array['devops-terraform','azure-infra-iac']);
select public.career_seed_req('platform-engineer', 'CI/CD pipelines', 3, 'required', 3,
  array['devops-cicd','dev-tools-cicd']);
select public.career_seed_req('platform-engineer', 'Containers', 3, 'required', 4,
  array['devops-docker','dev-tools-containers']);
select public.career_seed_req('platform-engineer', 'Observability', 2, 'required', 5,
  array['devops-observability','azure-infra-monitoring']);
select public.career_seed_req('platform-engineer', 'APIs and integration', 2, 'optional', 6,
  array['dev-tools-apis','swe-apis']);

-- Where each role can lead -----------------------------------------------------
select public.career_seed_next('cloud-support-associate', 'cloud-administrator', null);
select public.career_seed_next('cloud-support-associate', 'cloud-engineer', 'With infrastructure as code and scripting');
select public.career_seed_next('cloud-administrator', 'cloud-engineer', null);
select public.career_seed_next('cloud-administrator', 'cloud-security-engineer', 'With a focus on identity and security');
select public.career_seed_next('cloud-engineer', 'cloud-architect', null);
select public.career_seed_next('cloud-engineer', 'devops-engineer', 'With CI/CD and containers');
select public.career_seed_next('soc-analyst', 'security-engineer', null);
select public.career_seed_next('security-engineer', 'cloud-security-engineer', 'With cloud administration experience');
select public.career_seed_next('security-engineer', 'security-architect', null);
select public.career_seed_next('cloud-security-engineer', 'security-architect', null);
select public.career_seed_next('grc-analyst', 'security-architect', 'With hands-on security engineering');
select public.career_seed_next('junior-devops-engineer', 'devops-engineer', null);
select public.career_seed_next('devops-engineer', 'site-reliability-engineer', null);
select public.career_seed_next('devops-engineer', 'platform-engineer', null);
select public.career_seed_next('devops-engineer', 'cloud-engineer', 'With deeper cloud networking and identity');
select public.career_seed_next('site-reliability-engineer', 'platform-engineer', null);
select public.career_seed_next('platform-engineer', 'site-reliability-engineer', null);


drop function if exists public.career_seed_req(text, text, int, text, int, text[]);
drop function if exists public.career_seed_next(text, text, text);

-- ============================================================================
-- ROLLBACK (manual; removes the requirements model and ALL career content,
-- including edits made in the admin):
--
--   drop table if exists public.career_requirement_skills;
--   drop table if exists public.career_role_requirements;
--   delete from public.career_domains
--     where slug in ('cloud-engineering','cybersecurity','devops-platform-engineering');
--   -- then re-run the career_role_competencies block of 76 if needed.
-- ============================================================================
