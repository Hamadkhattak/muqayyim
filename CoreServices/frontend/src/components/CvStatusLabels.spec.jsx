import React from 'react';
import { afterEach, expect, test } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import CVStatusBadge, { CVStatusStepper } from './CVStatusBadge.jsx';
import { CV_STATUS, CV_STATUS_TEXT, CV_STATUS_LABELS, cvStatusLabel, cvStatusAdminTitle } from '../constants/cvStatus.js';

// CV status wording (display only): "verified" → "Confirmed by you" (user) / "Confirmed" (admin, with a
// tooltip); "parsed" → "Ready to review". One shared map for user and admin pages; stored values unchanged.
afterEach(cleanup);

test('one shared map: user and admin labels, admin tooltip; stored values unchanged', () => {
  expect(CV_STATUS.VERIFIED).toBe('verified');
  expect(CV_STATUS.PARSED).toBe('parsed');
  expect(cvStatusLabel('verified')).toBe('Confirmed by you');
  expect(cvStatusLabel('verified', 'admin')).toBe('Confirmed');
  expect(cvStatusLabel('parsed')).toBe('Ready to review');
  expect(cvStatusLabel('parsed', 'admin')).toBe('Ready to review');
  expect(cvStatusAdminTitle('verified')).toBe('User reviewed and saved the data extracted from their CV');
  expect(cvStatusAdminTitle('parsed')).toBeUndefined();
  expect(cvStatusLabel(undefined)).toBe('Not Uploaded');
  expect(Object.keys(CV_STATUS_TEXT).sort()).toEqual(Object.values(CV_STATUS).sort());
  expect(Object.values(CV_STATUS_LABELS)).not.toContain('Verified');
  expect(Object.values(CV_STATUS_LABELS)).not.toContain('Parsed');
});

test('badge and stepper use the user labels', () => {
  render(<CVStatusBadge status="verified" size="lg" />);
  expect(screen.getByText('Confirmed by you')).toBeTruthy();
  cleanup();
  render(<CVStatusStepper status="parsed" />);
  expect(screen.getByText('Ready to review')).toBeTruthy();
  expect(screen.getByText('Confirmed by you')).toBeTruthy();
  expect(screen.queryByText('Parsed')).toBeNull();
  expect(screen.queryByText('Verified')).toBeNull();
});
