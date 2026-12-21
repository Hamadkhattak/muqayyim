import React from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

// Admin Users page: Verified / Unverified badge (tooltip = how it was verified), a verification filter,
// and "Resend code" / "Mark verified" (with a confirm) only for unverified users.

vi.mock('../../services/adminService.js', () => ({
  adminService: {
    getUsers: vi.fn(), getPendingDeletions: vi.fn(), resendVerification: vi.fn(), verifyUserEmail: vi.fn(),
    retryPendingDeletions: vi.fn(), toggleUserStatus: vi.fn(), unlockUser: vi.fn(), updateUserRole: vi.fn(), deleteUser: vi.fn(),
  },
}));
vi.mock('../../components/admin/AdminLayout.jsx', () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock('../../components/admin/UserProfileDialog.jsx', () => ({ default: () => null }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const { adminService } = await import('../../services/adminService.js');
const toast = (await import('react-hot-toast')).default;
const { default: AdminUsersPage } = await import('./AdminUsersPage.jsx');

const user = (id, email, extra = {}) => ({
  _id: id, name: email.split('@')[0], email, role: 'JobSeeker', cvStatus: 'not_uploaded', isActive: true,
  createdAt: '2026-12-01T10:00:00Z', ...extra,
});
const USERS = [
  user('u1', 'waiting@example.com', { emailVerified: false }),
  user('u2', 'legacy@example.com', { emailVerified: true, verifiedVia: 'legacy' }),
  user('u3', 'coded@example.com', { emailVerified: true, verifiedVia: 'code' }),
  user('u4', 'unmigrated@example.com'),
];

const row = (email) => screen.getByText(email).closest('tr');

beforeEach(() => {
  vi.clearAllMocks();
  adminService.getUsers.mockResolvedValue({ data: USERS, pagination: { total: 4, page: 1, limit: 15, pages: 1 } });
  adminService.getPendingDeletions.mockResolvedValue({ count: 0 });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('email verification on the Users page', () => {
  test('badges: Unverified, Verified with how (Legacy, code), no field → Verified (legacy, not migrated)', async () => {
    render(<AdminUsersPage />);
    await screen.findByText('waiting@example.com');
    const badge = (email) => within(row(email)).getByTestId('email-badge');
    expect(badge('waiting@example.com').textContent).toBe('Unverified');
    expect(badge('legacy@example.com').textContent).toBe('Verified');
    expect(badge('legacy@example.com').title).toMatch(/^Legacy/);
    expect(badge('coded@example.com').title).toBe('Verified with the emailed code');
    expect(badge('unmigrated@example.com').title).toMatch(/Legacy.*not migrated/);
  });

  test('CV status column: "Confirmed" with its tooltip, "Ready to review" (shared labels)', async () => {
    adminService.getUsers.mockResolvedValue({ data: [
      user('c1', 'confirmed@example.com', { cvStatus: 'verified' }),
      user('c2', 'review@example.com', { cvStatus: 'parsed' }),
    ], pagination: { total: 2, page: 1, limit: 15, pages: 1 } });
    render(<AdminUsersPage />);
    await screen.findByText('confirmed@example.com');
    const cv = (email) => within(row(email)).getByTestId('cv-status');
    expect(cv('confirmed@example.com').textContent).toBe('Confirmed');
    expect(cv('confirmed@example.com').title).toBe('User reviewed and saved the data extracted from their CV');
    expect(cv('review@example.com').textContent).toBe('Ready to review');
  });

  test('actions only for unverified users', async () => {
    render(<AdminUsersPage />);
    await screen.findByText('waiting@example.com');
    expect(within(row('waiting@example.com')).getByRole('button', { name: /Resend code to/ })).toBeTruthy();
    expect(within(row('waiting@example.com')).getByRole('button', { name: /Mark .* verified/ })).toBeTruthy();
    for (const email of ['legacy@example.com', 'coded@example.com', 'unmigrated@example.com']) {
      expect(within(row(email)).queryByRole('button', { name: /Resend code to|Mark .* verified/ })).toBeNull();
    }
  });

  test('the filter asks the server for unverified users', async () => {
    render(<AdminUsersPage />);
    await screen.findByText('waiting@example.com');
    fireEvent.change(screen.getByLabelText('Email verification'), { target: { value: 'false' } });
    await waitFor(() => expect(adminService.getUsers).toHaveBeenLastCalledWith(expect.objectContaining({ verified: 'false' })));
  });

  test('Resend code: confirm first; cancel sends nothing; a cooldown refusal is shown', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    adminService.resendVerification.mockResolvedValueOnce({ success: true })
      .mockRejectedValueOnce({ response: { status: 429, data: { message: 'A code was sent recently. Try again in 42 s.' } } });
    render(<AdminUsersPage />);
    await screen.findByText('waiting@example.com');
    const button = within(row('waiting@example.com')).getByRole('button', { name: /Resend code to/ });

    fireEvent.click(button);
    expect(adminService.resendVerification).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(adminService.resendVerification).toHaveBeenCalledWith('u1'));
    expect(confirm).toHaveBeenLastCalledWith('Send a new verification code to waiting@example.com?');
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Verification code sent to waiting@example.com'));

    fireEvent.click(button);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('A code was sent recently. Try again in 42 s.'));
  });

  test('Mark verified: confirm, then the list reloads', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    adminService.verifyUserEmail.mockResolvedValue({ success: true });
    render(<AdminUsersPage />);
    await screen.findByText('waiting@example.com');
    const loads = adminService.getUsers.mock.calls.length;
    fireEvent.click(within(row('waiting@example.com')).getByRole('button', { name: /Mark .* verified/ }));
    await waitFor(() => expect(adminService.verifyUserEmail).toHaveBeenCalledWith('u1'));
    await waitFor(() => expect(adminService.getUsers.mock.calls.length).toBeGreaterThan(loads));
    expect(window.confirm.mock.calls[0][0]).toMatch(/Mark waiting@example.com as verified without a code/);
  });
});
