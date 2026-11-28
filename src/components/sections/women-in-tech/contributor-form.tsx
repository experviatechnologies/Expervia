"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2 } from "lucide-react";
import { HONEYPOT_FIELD } from "@/lib/eten/honeypot";
import { trackEvent } from "@/lib/analytics";
import { siteConfig } from "@/config/site";
import { witContributionInterests } from "@/config/women-in-tech";
import { normalizePhone } from "@/lib/eten/member-details";
import {
  TurnstileWidget,
  TURNSTILE_ENABLED,
} from "@/components/shared/turnstile-widget";

const PRIVACY_HREF =
  siteConfig.footerNav.legal.find((l) => l.title === "Privacy Policy")?.href ??
  "/contact";

const fieldClass =
  "w-full rounded-xl border border-brand-100 bg-white px-4 py-3 text-ink placeholder:text-ink/40 outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-100 aria-invalid:border-red-500 aria-invalid:focus:ring-red-100";
const labelClass = "text-brand-950 mb-2 block text-sm font-semibold";

type Errors = Partial<
  Record<
    | "fullName"
    | "email"
    | "phone"
    | "role"
    | "interests"
    | "profile"
    | "privacy",
    string
  >
>;

function validate(fd: FormData, interests: string[]): Errors {
  const errors: Errors = {};
  const val = (k: string) => String(fd.get(k) ?? "").trim();
  if (val("fullName").length < 2)
    errors.fullName = "Please enter your full name.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val("email")))
    errors.email = "Please enter a valid email address.";
  if (!normalizePhone(val("phone")))
    errors.phone = "Enter a valid phone number, for example +234 803 123 4567.";
  if (val("role").length < 2)
    errors.role = "Please tell us your role or area of expertise.";
  if (!interests.length)
    errors.interests = "Choose at least one way you would like to contribute.";
  const profile = val("profile");
  if (profile && !/^https?:\/\/\S+$/i.test(profile))
    errors.profile = "Use a full link starting with https://";
  if (fd.get("privacy") !== "on")
    errors.privacy = "Please confirm you have read the privacy notice.";
  return errors;
}

function ErrorText({ name, errors }: { name: keyof Errors; errors: Errors }) {
  return errors[name] ? (
    <p id={`${name}-error`} className="mt-1.5 text-sm text-red-700">
      {errors[name]}
    </p>
  ) : null;
}

export function ContributorForm() {
  // When the form appeared; bots that submit within seconds are dropped.
  const startedAt = useRef(0);
  useEffect(() => {
    startedAt.current = Date.now();
  }, []);
  const [interests, setInterests] = useState<string[]>([]);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);

  function toggleInterest(value: string) {
    setInterests((cur) =>
      cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value],
    );
    setErrors((e) => ({ ...e, interests: undefined }));
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFormError(null);
    const form = e.currentTarget;
    const fd = new FormData(form);
    const found = validate(fd, interests);
    setErrors(found);
    const firstInvalid = Object.keys(found)[0];
    if (firstInvalid) {
      const target =
        firstInvalid === "interests"
          ? form.querySelector<HTMLInputElement>('input[name="interests"]')
          : form.querySelector<HTMLElement>(`[name="${firstInvalid}"]`);
      target?.focus();
      return;
    }
    if (TURNSTILE_ENABLED && !captchaToken) {
      setFormError("Please complete the verification check.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/community/women-in-tech", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fd.get("fullName"),
          email: fd.get("email"),
          phone: fd.get("phone"),
          role: fd.get("role"),
          interests,
          profile: fd.get("profile"),
          message: fd.get("message"),
          privacy: fd.get("privacy") === "on",
          [HONEYPOT_FIELD]: String(fd.get(HONEYPOT_FIELD) ?? ""),
          elapsedMs: Date.now() - startedAt.current,
          turnstileToken: captchaToken,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setFormError(json?.error ?? "Something went wrong. Please try again.");
        return;
      }
      // Count only; never send form content to analytics.
      trackEvent("women_in_tech_contributor_submit", {
        interest_count: interests.length,
      });
      setSubmitted(true);
    } catch {
      setFormError("Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (submitted) {
    return (
      <div
        role="status"
        className="flex flex-col items-center gap-4 py-12 text-center"
      >
        <CheckCircle2 className="text-brand-600 size-14" aria-hidden />
        <h3 className="font-jakarta text-brand-950 text-2xl font-bold">
          Thank you for your interest.
        </h3>
        <p className="text-ink/75 max-w-md">
          Your expression of interest has reached the ETEN team. We review every
          submission and will be in touch by email about next steps.
        </p>
      </div>
    );
  }

  const describe = (key: keyof Errors) =>
    errors[key] ? `${key}-error` : undefined;

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-6">
      {/* Honeypot: off-screen, real users never fill it. */}
      <div
        aria-hidden="true"
        className="absolute -left-[9999px] size-px overflow-hidden"
      >
        <label htmlFor={HONEYPOT_FIELD}>Company URL</label>
        <input
          id={HONEYPOT_FIELD}
          name={HONEYPOT_FIELD}
          type="text"
          tabIndex={-1}
          autoComplete="off"
          defaultValue=""
        />
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <label htmlFor="wit-fullName" className={labelClass}>
            Full name <span className="text-brand-700">*</span>
          </label>
          <input
            id="wit-fullName"
            name="fullName"
            type="text"
            autoComplete="name"
            maxLength={120}
            required
            aria-invalid={Boolean(errors.fullName)}
            aria-describedby={describe("fullName")}
            className={fieldClass}
          />
          <ErrorText name="fullName" errors={errors} />
        </div>
        <div>
          <label htmlFor="wit-email" className={labelClass}>
            Email address <span className="text-brand-700">*</span>
          </label>
          <input
            id="wit-email"
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
            aria-invalid={Boolean(errors.email)}
            aria-describedby={describe("email")}
            className={fieldClass}
          />
          <ErrorText name="email" errors={errors} />
        </div>
      </div>

      <div>
        <label htmlFor="wit-phone" className={labelClass}>
          Phone number <span className="text-brand-700">*</span>
        </label>
        <input
          id="wit-phone"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          maxLength={40}
          required
          placeholder="+234 803 123 4567"
          aria-invalid={Boolean(errors.phone)}
          aria-describedby={describe("phone")}
          className={fieldClass}
        />
        <ErrorText name="phone" errors={errors} />
      </div>

      <div>
        <label htmlFor="wit-role" className={labelClass}>
          Professional role or area of expertise{" "}
          <span className="text-brand-700">*</span>
        </label>
        <input
          id="wit-role"
          name="role"
          type="text"
          maxLength={160}
          required
          placeholder="e.g. Cloud Security Engineer"
          aria-invalid={Boolean(errors.role)}
          aria-describedby={describe("role")}
          className={fieldClass}
        />
        <ErrorText name="role" errors={errors} />
      </div>

      <fieldset aria-describedby={describe("interests")}>
        <legend className={labelClass}>
          How would you like to contribute?{" "}
          <span className="text-brand-700">*</span>
          <span className="text-ink/60 ml-1 font-normal">(choose any)</span>
        </legend>
        <div className="flex flex-wrap gap-3">
          {witContributionInterests.map((option) => (
            <label
              key={option}
              className="border-brand-100 text-ink/80 has-checked:border-brand-600 has-checked:bg-brand-50 has-checked:text-brand-900 has-focus-visible:ring-brand-200 flex cursor-pointer items-center gap-2 rounded-full border bg-white px-4 py-2 text-sm font-medium transition-colors has-focus-visible:ring-4"
            >
              <input
                type="checkbox"
                name="interests"
                value={option}
                checked={interests.includes(option)}
                onChange={() => toggleInterest(option)}
                className="accent-brand-700"
              />
              {option}
            </label>
          ))}
        </div>
        <ErrorText name="interests" errors={errors} />
      </fieldset>

      <div>
        <label htmlFor="wit-profile" className={labelClass}>
          LinkedIn or professional profile{" "}
          <span className="text-ink/60 font-normal">(optional)</span>
        </label>
        <input
          id="wit-profile"
          name="profile"
          type="url"
          inputMode="url"
          maxLength={300}
          placeholder="https://linkedin.com/in/your-name"
          aria-invalid={Boolean(errors.profile)}
          aria-describedby={describe("profile")}
          className={fieldClass}
        />
        <ErrorText name="profile" errors={errors} />
      </div>

      <div>
        <label htmlFor="wit-message" className={labelClass}>
          A short introduction{" "}
          <span className="text-ink/60 font-normal">(optional)</span>
        </label>
        <textarea
          id="wit-message"
          name="message"
          rows={4}
          maxLength={2000}
          placeholder="Tell us about your experience and how you would like to contribute."
          className={fieldClass}
        />
      </div>

      <div>
        <label className="text-ink/75 flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            name="privacy"
            aria-invalid={Boolean(errors.privacy)}
            aria-describedby={describe("privacy")}
            onChange={() => setErrors((e) => ({ ...e, privacy: undefined }))}
            className="accent-brand-700 mt-0.5 size-4 shrink-0"
          />
          <span>
            I agree that Expervia Technologies may use these details to review
            my interest and contact me about contributing to ETEN Women in Tech,
            as described in the{" "}
            <Link
              href={PRIVACY_HREF}
              className="text-brand-700 font-semibold underline"
            >
              privacy policy
            </Link>
            . <span className="text-brand-700">*</span>
          </span>
        </label>
        <ErrorText name="privacy" errors={errors} />
      </div>

      {TURNSTILE_ENABLED && (
        <TurnstileWidget onToken={setCaptchaToken} theme="light" />
      )}

      {formError && (
        <p role="alert" className="text-sm text-red-700">
          {formError}
        </p>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="bg-brand-700 hover:bg-brand-600 focus-visible:ring-brand-300 flex min-h-12 w-full items-center justify-center gap-2 rounded-full py-3.5 font-semibold text-white shadow-[0_10px_30px_-10px_rgba(100,38,220,0.7)] transition outline-none focus-visible:ring-4 disabled:cursor-not-allowed disabled:opacity-70"
      >
        {submitting && <Loader2 className="size-4 animate-spin" aria-hidden />}
        {submitting ? "Sending…" : "Submit Expression of Interest"}
      </button>
      <p className="text-ink/60 text-center text-xs">
        Submitting is an expression of interest, not an application for a role,
        appointment or paid engagement.
      </p>
    </form>
  );
}
