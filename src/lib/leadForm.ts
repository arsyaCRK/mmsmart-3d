import type { LeadFormErrors, LeadFormInput } from '../types/domain';

const TELEGRAM_HANDLE_RE = /^@[a-zA-Z0-9_]{3,32}$/;
const PHONE_ALLOWED_CHARS_RE = /^[+\d\s\-()]+$/;

function isValidContact(raw: string): boolean {
  if (TELEGRAM_HANDLE_RE.test(raw)) {
    return true;
  }
  if (!PHONE_ALLOWED_CHARS_RE.test(raw)) {
    return false;
  }
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 15;
}

export function validateLeadForm(input: LeadFormInput): LeadFormErrors {
  const errors: LeadFormErrors = {};

  const trimmedName = input.name.trim();
  if (trimmedName.length === 0) {
    errors.name = 'required';
  } else if (trimmedName.length < 2) {
    errors.name = 'tooShort';
  }

  const trimmedContact = input.contact.trim();
  if (trimmedContact.length === 0) {
    errors.contact = 'required';
  } else if (!isValidContact(trimmedContact)) {
    errors.contact = 'invalid';
  }

  return errors;
}

export function hasLeadErrors(errors: LeadFormErrors): boolean {
  return Boolean(errors.name || errors.contact);
}

export function generateRequestId(rng: () => number = Math.random): string {
  const raw = rng();
  const safe = Number.isFinite(raw) ? Math.min(0.999999, Math.max(0, raw)) : 0;
  const digits = Math.floor(safe * 10_000);
  return `MM-2026-${String(digits).padStart(4, '0')}`;
}
