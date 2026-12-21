import React from 'react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import AiConsentDialog from './AiConsentDialog.jsx';

// One consent for all AI features (2026-12-03): the dialog is not CV-only any more; it shows the server's notice
// exactly and states the protections in plain words.
afterEach(cleanup);

describe('AI consent dialog — one consent for every AI feature', () => {
  test('general title, the server text as given, and the four protections', () => {
    const text = 'One agreement covers all of Muqayyim\'s AI features. …';
    render(<AiConsentDialog consent={{ text, currentVersion: '2026-12-03' }} onAgree={vi.fn()} onNotNow={vi.fn()} />);
    const dialog = screen.getByTestId('ai-consent-dialog');
    expect(screen.getByRole('heading').textContent).toMatch(/Use Muqayyim's AI features\?/);
    expect(dialog.textContent).toMatch(/CV writing help, learning paths and skill quizzes/);
    expect(screen.getByTestId('ai-consent-text').textContent.trim()).toBe(text);
    for (const line of [/Only what each feature needs is sent, with a hashed reference/,
      /name, e-mail, phone number, address, links and photo are never sent/,
      /see every AI suggestion for your CV first/, /withdraw this at any time on your Account page/]) {
      expect(dialog.textContent).toMatch(line);
    }
    expect(screen.getByRole('button', { name: 'Agree' }).disabled).toBe(false);
  });
});
