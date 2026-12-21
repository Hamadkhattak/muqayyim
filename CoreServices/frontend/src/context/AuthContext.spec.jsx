import React from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

// An old token of an account that is no longer verified (any API call → 403 EMAIL_NOT_VERIFIED):
// signed out and sent to the verify page with the stored email. Register without a token signs nobody in.

vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const { AuthProvider, useAuth } = await import('./AuthContext.jsx');
const { authService, authAPI } = await import('../services/authService.js');
const { authEvents, SESSION_ENDED, resetAuthErrorState } = await import('../services/apiErrors.js');

const Where = () => {
  const loc = useLocation();
  return <p data-testid="where">{`${loc.pathname}${loc.search}|${loc.state?.reason || ''}`}</p>;
};
const Who = () => {
  const { isAuthenticated } = useAuth();
  return <p data-testid="who">{isAuthenticated ? 'signed-in' : 'signed-out'}</p>;
};

beforeEach(() => {
  localStorage.clear();
  resetAuthErrorState();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

test('EMAIL_NOT_VERIFIED from an old token → signed out and on the verify page with the stored email', async () => {
  localStorage.setItem('token', 'old-token');
  localStorage.setItem('user', JSON.stringify({ name: 'Ayesha', email: 'ayesha@example.com', role: 'JobSeeker' }));
  vi.spyOn(authService, 'getProfile').mockResolvedValue({ user: { name: 'Ayesha', email: 'ayesha@example.com', role: 'JobSeeker' } });

  render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <AuthProvider>
        <Who />
        <Routes><Route path="*" element={<Where />} /></Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.getByTestId('who').textContent).toBe('signed-in'));

  act(() => {
    authEvents.dispatchEvent(new CustomEvent(SESSION_ENDED, { detail: { code: 'EMAIL_NOT_VERIFIED', message: 'Please verify your email first.' } }));
  });
  await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/verify-email?email=ayesha%40example.com|session'));
  expect(screen.getByTestId('who').textContent).toBe('signed-out');
  expect(localStorage.getItem('token')).toBeNull();
});

test('register with { verificationRequired } stores no token and no user', async () => {
  vi.spyOn(authAPI, 'post').mockResolvedValue({ data: { success: true, verificationRequired: true, email: 'new@example.com', user: { id: '1' } } });
  const data = await authService.register('New', 'new@example.com', 'abcd1234', 'abcd1234');
  expect(data.verificationRequired).toBe(true);
  expect(localStorage.getItem('token')).toBeNull();
  expect(localStorage.getItem('user')).toBeNull();
});

test('verifyEmail stores the token and user like login', async () => {
  vi.spyOn(authAPI, 'post').mockResolvedValue({ data: { success: true, token: 'fresh', user: { id: '1', email: 'new@example.com' } } });
  await authService.verifyEmail('new@example.com', '123456');
  expect(authAPI.post).toHaveBeenCalledWith('/verify-email', { email: 'new@example.com', code: '123456' });
  expect(localStorage.getItem('token')).toBe('fresh');
  expect(JSON.parse(localStorage.getItem('user')).email).toBe('new@example.com');
});
