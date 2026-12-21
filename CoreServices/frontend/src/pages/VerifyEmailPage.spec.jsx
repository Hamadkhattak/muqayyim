import React from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

// Email verification page: 6-digit code (paste works), Verify → token stored by AuthContext and the
// normal first page; clear errors; "Resend code" with a 60 s countdown and the hourly limit.

const verifyEmail = vi.fn();
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ verifyEmail }) }));
vi.mock('../services/authService.js', () => ({ authService: { resendCode: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const { authService } = await import('../services/authService.js');
const { default: VerifyEmailPage } = await import('./VerifyEmailPage.jsx');

const Where = () => {
  const loc = useLocation();
  return <p data-testid="where">{loc.pathname}</p>;
};

const renderPage = (search = '?email=ayesha%40example.com', state = { cooldown: 60 }) =>
  render(
    <MemoryRouter initialEntries={[{ pathname: '/verify-email', search, state }]}>
      <Routes>
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );

const codeField = () => screen.getByLabelText('Verification code');
const verifyButton = () => screen.getByRole('button', { name: /Verify/ });

beforeEach(() => {
  vi.clearAllMocks();
  authService.resendCode.mockResolvedValue({ success: true, message: 'If this email has an account waiting for verification, a new code has been sent.', cooldownSeconds: 60 });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('verify page', () => {
  test('shows where the code went; pasting "123 456" fills the code; Verify signs in and opens the dashboard', async () => {
    verifyEmail.mockResolvedValue({ token: 't', user: { role: 'JobSeeker', email: 'ayesha@example.com' } });
    renderPage();
    expect(screen.getByTestId('verify-intro').textContent).toContain('ayesha@example.com');
    expect(verifyButton().disabled).toBe(true);

    fireEvent.paste(codeField(), { clipboardData: { getData: () => 'Your code: 123 456' } });
    expect(codeField().value).toBe('123456');
    fireEvent.click(verifyButton());

    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/dashboard'));
    expect(verifyEmail).toHaveBeenCalledWith('ayesha@example.com', '123456');
  });

  test('admins continue to the admin dashboard', async () => {
    verifyEmail.mockResolvedValue({ token: 't', user: { role: 'Admin' } });
    renderPage();
    fireEvent.change(codeField(), { target: { value: '654321' } });
    fireEvent.click(verifyButton());
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/admin/dashboard'));
  });

  test('a wrong, expired or used-up code shows one clear message that points to a new code', async () => {
    verifyEmail.mockRejectedValue({ response: { status: 400, data: { code: 'INVALID_CODE' } } });
    renderPage();
    fireEvent.change(codeField(), { target: { value: '111111' } });
    fireEvent.click(verifyButton());
    expect((await screen.findByRole('alert')).textContent).toMatch(/wrong or has expired.*5 wrong tries.*request a new one/);
  });

  test('Resend shows a countdown, then sends a new code and starts the countdown again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    renderPage();
    const resend = screen.getByTestId('resend-code');
    expect(resend.textContent).toBe('Resend code in 60 s');
    expect(resend.disabled).toBe(true);
    expect(screen.getByText(/up to 5 codes an hour/)).toBeTruthy();

    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(resend.textContent).toBe('Resend code');
    expect(resend.disabled).toBe(false);

    await act(async () => { fireEvent.click(resend); });
    expect(authService.resendCode).toHaveBeenCalledWith('ayesha@example.com');
    expect(screen.getByTestId('resend-info').textContent).toMatch(/new code has been sent/);
    expect(screen.getByTestId('resend-code').textContent).toBe('Resend code in 60 s');
  });

  test('too many codes (429) explains the limit', async () => {
    authService.resendCode.mockRejectedValue({ response: { status: 429, data: { message: 'Too many requests. Please try again in 9 minutes.', retryAfterSeconds: 540 } } });
    renderPage('?email=ayesha%40example.com', {});
    fireEvent.click(screen.getByTestId('resend-code'));
    expect((await screen.findByRole('alert')).textContent).toMatch(/too many codes.*9 minutes/);
    expect(screen.getByTestId('resend-code').textContent).toMatch(/Resend code in \d+ s/);
  });

  test('from login: the reason is shown and Resend is available at once; without an email the field is shown', () => {
    renderPage('?email=ayesha%40example.com', { reason: 'login' });
    expect(screen.getByTestId('verify-reason').textContent).toMatch(/isn't verified yet/);
    expect(screen.getByTestId('resend-code').disabled).toBe(false);
    cleanup();
    renderPage('', {});
    expect(screen.getByLabelText('Email address')).toBeTruthy();
  });
});
