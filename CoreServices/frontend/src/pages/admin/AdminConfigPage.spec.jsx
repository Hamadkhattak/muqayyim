import React from 'react';
import fs from 'fs';
import path from 'path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

// Module 10 batch 2: the Configuration page — ranges and defaults shown, client-side checks (range, weights sum),
// old → new confirm before saving, "Revert to previous" and "Reset to defaults" with confirm, history.

vi.mock('../../services/adminService.js', () => ({
  adminService: { getSettings: vi.fn(), saveSettings: vi.fn(), revertSettings: vi.fn(), resetSettings: vi.fn() },
}));
vi.mock('../../components/admin/AdminLayout.jsx', () => ({
  default: ({ children, title }) => (<div><h1>{title}</h1>{children}</div>),
}));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const { adminService } = await import('../../services/adminService.js');
const { default: AdminConfigPage, fieldError, formatValue } = await import('./AdminConfigPage.jsx');

const def = (key, group, label, type, min, max, dflt, value = dflt, extra = {}) => ({ key, group, label, type, min, max,
  default: dflt, value, ...extra });
const SETTINGS = [
  def('readiness.weights.proof', 'readiness', 'Readiness weight: proof', 'integer', 0, 60, 40, 40, { unit: '%' }),
  def('readiness.weights.match', 'readiness', 'Readiness weight: career match', 'integer', 0, 60, 20, 20, { unit: '%' }),
  def('readiness.weights.interview', 'readiness', 'Readiness weight: mock interviews', 'integer', 0, 60, 25, 25, { unit: '%' }),
  def('readiness.weights.learning', 'readiness', 'Readiness weight: learning path', 'integer', 0, 60, 15, 15, { unit: '%' }),
  def('quiz.passMark', 'quiz', 'Quiz pass mark (verifies a skill)', 'integer', 50, 90, 70, 70, { unit: '%' }),
  def('matching.relatedThreshold', 'matching', 'Career match related-skill threshold', 'number', 0.6, 0.85, 0.73, 0.73, { step: 0.01 }),
  def('interview.topicMinutes.standard', 'interview', 'Minutes per topic: standard (behavioural)', 'integer', 2, 10, 4, 4, { unit: 'min' }),
  def('interview.maxPerDay', 'interview', 'Mock interviews per user per day', 'integer', 1, 10, 3, 5),
  def('interview.voiceMode', 'interview', 'Voice mode', 'boolean', undefined, undefined, true),
];
const VIEW = { settings: SETTINGS, weightSum: 100, version: 2,
  versions: [{ version: 2, action: 'save', revertOf: null, at: '2026-12-05T10:00:00Z', by: { name: 'Admin A' },
    changes: [{ key: 'interview.maxPerDay', old: 3, new: 5 }] }] };

const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const rows = () => within(screen.getByTestId('confirm-changes')).getAllByTestId('confirm-row').map((r) => r.textContent);

beforeEach(() => {
  vi.clearAllMocks();
  adminService.getSettings.mockResolvedValue(VIEW);
});
afterEach(cleanup);

test('each setting shows its value, range and default; the history lists who changed what', async () => {
  render(<AdminConfigPage />);
  const pass = await screen.findByTestId('setting-quiz.passMark');
  expect(within(pass).getByTestId('setting-range').textContent).toBe('Range 50 % – 90 % · Default 70 %');
  expect(within(screen.getByTestId('setting-matching.relatedThreshold')).getByTestId('setting-range').textContent)
    .toBe('Range 0.60 – 0.85 · Default 0.73');
  expect(within(screen.getByTestId('setting-interview.voiceMode')).getByTestId('setting-range').textContent).toBe('On or off · Default On');
  expect(screen.getByLabelText('Mock interviews per user per day').value).toBe('5');
  expect(screen.getByTestId('weights-sum').textContent).toBe('Total: 100 / 100');
  expect(screen.getByTestId('settings-version').textContent).toMatch(/Version 2 · save · Admin A.*Mock interviews per user per day: 3 → 5/);
  expect(screen.getByTestId('save-settings').disabled).toBe(true); // nothing changed yet
});

test('saving shows old → new for every changed value and saves only after the confirm', async () => {
  adminService.saveSettings.mockResolvedValue({ ...VIEW, version: 3 });
  render(<AdminConfigPage />);
  await screen.findByTestId('setting-quiz.passMark');
  type('Quiz pass mark (verifies a skill)', '80');
  type('Career match related-skill threshold', '0.7');
  fireEvent.click(screen.getByLabelText('Voice mode'));
  fireEvent.click(screen.getByTestId('save-settings'));
  expect(rows()).toEqual(['Quiz pass mark (verifies a skill)70 %→80 %', 'Career match related-skill threshold0.73→0.70',
    'Voice modeOn→Off']);
  expect(adminService.saveSettings).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('confirm-button'));
  await waitFor(() => expect(adminService.saveSettings).toHaveBeenCalledWith(
    { 'quiz.passMark': 80, 'matching.relatedThreshold': 0.7, 'interview.voiceMode': false }, 2));
  await waitFor(() => expect(screen.queryByTestId('confirm-dialog')).toBeNull());
});

test('cancel keeps the edit and saves nothing', async () => {
  render(<AdminConfigPage />);
  await screen.findByTestId('setting-quiz.passMark');
  type('Quiz pass mark (verifies a skill)', '75');
  fireEvent.click(screen.getByTestId('save-settings'));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByTestId('confirm-dialog')).toBeNull();
  expect(adminService.saveSettings).not.toHaveBeenCalled();
});

test('weights that do not add up to 100, or a value out of range, disable Save', async () => {
  render(<AdminConfigPage />);
  await screen.findByTestId('setting-quiz.passMark');
  type('Readiness weight: proof', '45');
  expect(screen.getByTestId('weights-sum').textContent).toBe('Total: 105 / 100 — the weights must add up to 100');
  expect(screen.getByTestId('save-settings').disabled).toBe(true);
  type('Readiness weight: learning path', '10'); // 45 + 20 + 25 + 10 = 100
  expect(screen.getByTestId('save-settings').disabled).toBe(false);
  type('Quiz pass mark (verifies a skill)', '95');
  expect(within(screen.getByTestId('setting-quiz.passMark')).getByRole('alert').textContent).toBe('Between 50 and 90');
  expect(screen.getByTestId('save-settings').disabled).toBe(true);
});

test('a server refusal is shown and the dialog stays open', async () => {
  const toast = (await import('react-hot-toast')).default;
  adminService.saveSettings.mockRejectedValue({ response: { status: 400, data: { message: 'quiz.passMark must be between 50 and 90' } } });
  render(<AdminConfigPage />);
  await screen.findByTestId('setting-quiz.passMark');
  type('Quiz pass mark (verifies a skill)', '80');
  fireEvent.click(screen.getByTestId('save-settings'));
  fireEvent.click(screen.getByTestId('confirm-button'));
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith('quiz.passMark must be between 50 and 90'));
  expect(screen.getByTestId('confirm-dialog')).toBeTruthy();
});

describe('revert and reset', () => {
  test('"Revert to previous" shows what goes back and confirms first', async () => {
    adminService.revertSettings.mockResolvedValue({ ...VIEW, version: 3 });
    render(<AdminConfigPage />);
    fireEvent.click(await screen.findByTestId('revert-settings'));
    expect(rows()).toEqual(['Mock interviews per user per day5→3']);
    expect(screen.getByText('Undoes version 2.')).toBeTruthy();
    fireEvent.click(screen.getByTestId('confirm-button'));
    await waitFor(() => expect(adminService.revertSettings).toHaveBeenCalledWith(2));
  });

  test('"Reset to defaults" lists every value that changes and confirms first', async () => {
    adminService.resetSettings.mockResolvedValue({ ...VIEW, version: 3 });
    render(<AdminConfigPage />);
    fireEvent.click(await screen.findByTestId('reset-settings'));
    expect(rows()).toEqual(['Mock interviews per user per day5→3']);
    expect(adminService.resetSettings).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('confirm-button'));
    await waitFor(() => expect(adminService.resetSettings).toHaveBeenCalledWith(2));
  });

  test('no history → Revert disabled; all defaults → Reset disabled', async () => {
    adminService.getSettings.mockResolvedValue({ ...VIEW, versions: [], settings: SETTINGS.map((s) => ({ ...s, value: s.default })) });
    render(<AdminConfigPage />);
    expect((await screen.findByTestId('revert-settings')).disabled).toBe(true);
    expect(screen.getByTestId('reset-settings').disabled).toBe(true);
  });
});

test('helpers: formats and checks', () => {
  expect(formatValue({ type: 'number' }, 0.7)).toBe('0.70');
  expect(formatValue({ type: 'boolean' }, false)).toBe('Off');
  expect(fieldError({ type: 'integer', min: 2, max: 10 }, 2.5)).toBe('Whole numbers only');
  expect(fieldError({ type: 'integer', min: 2, max: 10 }, NaN)).toBe('Enter a number');
  expect(fieldError({ type: 'number', min: 0.6, max: 0.85 }, 0.85)).toBeNull();
});

test('the nav item is live (no "soon") and the route exists', () => {
  const nav = fs.readFileSync(path.join(process.cwd(), 'src/components/admin/adminNav.js'), 'utf8');
  expect(nav).toContain("to: '/admin/config'");
  expect(nav).not.toMatch(/soon/i);
  expect(fs.readFileSync(path.join(process.cwd(), 'src/App.jsx'), 'utf8')).toContain('path="/admin/config"');
});
