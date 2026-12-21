import React from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

// Sign-up and sign-in with email verification: 201 { verificationRequired } → verify page (no token);
// email check errors under the email field; login 403 EMAIL_NOT_VERIFIED → verify page with the email.

const register = vi.fn();
const login = vi.fn();
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ register, login }) }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const { default: RegisterPage } = await import('./RegisterPage.jsx');
const { default: LoginPage } = await import('./LoginPage.jsx');

const Where = () => {
  const loc = useLocation();
  return <p data-testid="where">{`${loc.pathname}${loc.search}|${JSON.stringify(loc.state || {})}`}</p>;
};

const renderAt = (path, element) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path={path} element={element} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );

const fillRegister = (email = 'Ayesha@Example.com') => {
  fireEvent.change(screen.getByPlaceholderText('Ahmed Ali'), { target: { value: 'Ayesha Khan' } });
  fireEvent.change(screen.getByPlaceholderText('you@example.com'), { target: { value: email } });
  const [pw, confirm] = screen.getAllByPlaceholderText(/••••/);
  fireEvent.change(pw, { target: { value: 'abcd1234' } });
  fireEvent.change(confirm, { target: { value: 'abcd1234' } });
  fireEvent.click(screen.getByRole('button', { name: /create account|sign up/i }));
};

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe('sign-up', () => {
  test('201 verificationRequired → the verify page for that email, with the resend countdown running', async () => {
    register.mockResolvedValue({ success: true, verificationRequired: true, email: 'ayesha@example.com', codeSent: true });
    renderAt('/register', <RegisterPage />);
    fillRegister();
    await waitFor(() => expect(screen.getByTestId('where').textContent)
      .toBe('/verify-email?email=ayesha%40example.com|{"cooldown":60}'));
    expect(register).toHaveBeenCalledWith('Ayesha Khan', 'ayesha@example.com', 'abcd1234', 'abcd1234');
  });

  test('an email domain that cannot receive mail → a clear message under the email field', async () => {
    register.mockRejectedValue({ response: { status: 400, data: { field: 'email', code: 'EMAIL_DOMAIN', message: 'The domain "exampel.com" has no mail server configured' } } });
    renderAt('/register', <RegisterPage />);
    fillRegister('ayesha@exampel.com');
    expect(await screen.findByText(/This email domain can't receive mail/)).toBeTruthy();
    expect(screen.queryByTestId('where')).toBeNull();
  });

  test('a disposable address → its own message under the email field', async () => {
    register.mockRejectedValue({ response: { status: 400, data: { field: 'email', code: 'EMAIL_DISPOSABLE', message: 'x' } } });
    renderAt('/register', <RegisterPage />);
    fillRegister('a@mailinator.com');
    expect(await screen.findByText(/Disposable or temporary email addresses can't be used/)).toBeTruthy();
  });
});

describe('sign-in', () => {
  test('403 EMAIL_NOT_VERIFIED → the verify page with the email filled in (reason "login")', async () => {
    login.mockRejectedValue({ response: { status: 403, data: { code: 'EMAIL_NOT_VERIFIED', email: 'ayesha@example.com' } } });
    renderAt('/login', <LoginPage />);
    fireEvent.change(screen.getByPlaceholderText('you@example.com'), { target: { value: 'Ayesha@example.com' } });
    fireEvent.change(screen.getByPlaceholderText('••••••••'), { target: { value: 'abcd1234' } });
    fireEvent.click(screen.getByRole('button', { name: /Sign in/ }));
    await waitFor(() => expect(screen.getByTestId('where').textContent)
      .toBe('/verify-email?email=ayesha%40example.com|{"reason":"login"}'));
  });
});
