import React from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// Profile email change: after saving a new email → "We sent a code to <new email>", a code field, resend and
// cancel; the old email stays shown as current until the code is entered.

const updateUser = vi.fn();
let currentUser;
vi.mock('../context/AuthContext.jsx', () => ({
  useAuth: () => ({ user: currentUser, logout: vi.fn(), updateUser }),
}));
vi.mock('../services/authService.js', () => ({
  authService: {
    updateProfile: vi.fn(), verifyEmailChange: vi.fn(), resendEmailChange: vi.fn(), cancelEmailChange: vi.fn(), changePassword: vi.fn(),
  },
}));
vi.mock('../components/Navbar.jsx', () => ({ default: () => null }));
vi.mock('../components/embeddings/SkillEmbeddingsCard.jsx', () => ({ default: () => null }));
vi.mock('../components/ai/AiConsentCard.jsx', () => ({ default: () => null }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const { authService } = await import('../services/authService.js');
const { default: ProfilePage } = await import('./ProfilePage.jsx');

const OLD = 'ayesha@example.com';
const NEW = 'ayesha.k@example.org';
const renderPage = () => render(<MemoryRouter><ProfilePage /></MemoryRouter>);

const requestChange = async () => {
  authService.updateProfile.mockResolvedValue({
    success: true, emailChangePending: true, pendingEmail: NEW, codeSent: true,
    user: { id: 'u1', name: 'Ayesha Khan', email: OLD, role: 'JobSeeker' },
  });
  renderPage();
  fireEvent.click(screen.getByRole('button', { name: /Edit/ }));
  fireEvent.change(screen.getByDisplayValue(OLD), { target: { value: NEW } });
  fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
  return screen.findByTestId('email-change-panel');
};

beforeEach(() => {
  vi.clearAllMocks();
  currentUser = { id: 'u1', name: 'Ayesha Khan', email: OLD, role: 'JobSeeker', cvStatus: 'not_uploaded' };
});
afterEach(cleanup);

describe('profile email change', () => {
  test('after saving: the code was sent to the new email, the old one is still the current email, resend waits 60 s', async () => {
    const panel = await requestChange();
    expect(authService.updateProfile).toHaveBeenCalledWith('Ayesha Khan', NEW);
    expect(within(panel).getByTestId('pending-email').textContent).toBe(NEW);
    expect(screen.getByText('Email address (current)')).toBeTruthy();
    expect(screen.getAllByText(OLD).length).toBeGreaterThan(0);
    expect(within(panel).getByTestId('resend-code').textContent).toBe('Resend code in 60 s');
  });

  test('the right code switches the email and closes the panel', async () => {
    authService.verifyEmailChange.mockResolvedValue({ success: true, user: { id: 'u1', name: 'Ayesha Khan', email: NEW, role: 'JobSeeker' } });
    const panel = await requestChange();
    fireEvent.change(within(panel).getByLabelText('Verification code'), { target: { value: '123456' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Verify new email' }));
    await waitFor(() => expect(screen.queryByTestId('email-change-panel')).toBeNull());
    expect(authService.verifyEmailChange).toHaveBeenCalledWith('123456');
    expect(updateUser).toHaveBeenLastCalledWith(expect.objectContaining({ email: NEW, pendingEmail: undefined }));
  });

  test('a wrong code shows the error and keeps the panel', async () => {
    authService.verifyEmailChange.mockRejectedValue({ response: { status: 400, data: { code: 'INVALID_CODE' } } });
    const panel = await requestChange();
    fireEvent.change(within(panel).getByLabelText('Verification code'), { target: { value: '000000' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Verify new email' }));
    expect((await within(panel).findByRole('alert')).textContent).toMatch(/wrong or has expired/);
    expect(screen.getByTestId('email-change-panel')).toBeTruthy();
  });

  test('cancel drops the pending email and keeps the current one', async () => {
    authService.cancelEmailChange.mockResolvedValue({ success: true, user: { id: 'u1', name: 'Ayesha Khan', email: OLD, role: 'JobSeeker' } });
    const panel = await requestChange();
    fireEvent.click(within(panel).getByTestId('cancel-email-change'));
    await waitFor(() => expect(screen.queryByTestId('email-change-panel')).toBeNull());
    expect(authService.cancelEmailChange).toHaveBeenCalled();
    expect(updateUser).toHaveBeenLastCalledWith(expect.objectContaining({ email: OLD, pendingEmail: undefined }));
    expect(screen.getByText('Email address')).toBeTruthy();
  });

  test('a pending change from the server shows the panel on load', () => {
    currentUser = { ...currentUser, pendingEmail: NEW };
    renderPage();
    expect(screen.getByTestId('pending-email').textContent).toBe(NEW);
    expect(screen.getByTestId('resend-code').disabled).toBe(false);
  });

  test('an email domain that cannot receive mail → message under the email field, no panel', async () => {
    authService.updateProfile.mockRejectedValue({ response: { status: 400, data: { field: 'email', code: 'EMAIL_DOMAIN', message: 'x' } } });
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /Edit/ }));
    fireEvent.change(screen.getByDisplayValue(OLD), { target: { value: 'a@exampel.com' } });
    fireEvent.click(screen.getByRole('button', { name: /Save changes/ }));
    expect(await screen.findByText(/This email domain can't receive mail/)).toBeTruthy();
    expect(screen.queryByTestId('email-change-panel')).toBeNull();
  });
});
