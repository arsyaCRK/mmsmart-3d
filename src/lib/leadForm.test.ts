import { describe, expect, it } from 'vitest';
import { generateRequestId, hasLeadErrors, validateLeadForm } from './leadForm';

describe('leadForm', () => {
  it('rejects empty, whitespace-only, and 1-char names', () => {
    const emptyErrors = validateLeadForm({
      name: '',
      contact: '+7 (903) 968-59-11',
      comment: '',
    });
    expect(emptyErrors.name).toBe('required');
    expect(hasLeadErrors(emptyErrors)).toBe(true);

    const spacesErrors = validateLeadForm({
      name: '    ',
      contact: '+7 (903) 968-59-11',
      comment: '',
    });
    expect(spacesErrors.name).toBe('required');

    const shortErrors = validateLeadForm({
      name: 'А',
      contact: '+7 (903) 968-59-11',
      comment: '',
    });
    expect(shortErrors.name).toBe('tooShort');
  });

  it('rejects empty or invalid contacts like "123" and "@a"', () => {
    expect(
      validateLeadForm({ name: 'Арслан', contact: '   ', comment: '' }).contact,
    ).toBe('required');

    for (const invalidContact of ['123', '@a', '@ab', 'hello', '+7 (903) 12', '@bad-handle']) {
      const errors = validateLeadForm({
        name: 'Арслан',
        contact: invalidContact,
        comment: '',
      });
      expect(errors.contact).toBe('invalid');
      expect(hasLeadErrors(errors)).toBe(true);
    }
  });

  it('accepts valid RU phone numbers and Telegram handles', () => {
    for (const validContact of [
      '+7 (903) 968-59-11',
      '89039685911',
      '8 (800) 505-20-53',
      '@mimismart_dev',
      '@abc',
    ]) {
      const errors = validateLeadForm({
        name: 'Алексей',
        contact: validContact,
        comment: 'ЖК Фестивальный',
      });
      expect(errors).toEqual({});
      expect(hasLeadErrors(errors)).toBe(false);
    }
  });

  it('generates request IDs matching MM-2026-XXXX format', () => {
    expect(generateRequestId(() => 0.4829)).toBe('MM-2026-4829');
    expect(generateRequestId(() => 0.0007)).toBe('MM-2026-0007');
    expect(generateRequestId()).toMatch(/^MM-2026-\d{4}$/);
  });
});
