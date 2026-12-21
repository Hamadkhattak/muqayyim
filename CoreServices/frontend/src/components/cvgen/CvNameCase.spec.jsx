import React from 'react';
import { afterEach, expect, test } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import CvDocument from './CvDocument.jsx';
import { domPrimitives } from './domPrimitives.jsx';
import { DEFAULT_SETTINGS } from './cvModel.js';

// The CV shows the name with a capital at the start of each word (the same CvDocument tree is used for
// the preview and the PDF export); the CV data itself is not changed.
afterEach(cleanup);

test('the preview capitalises "muhammad umar khan" and keeps "O\'Brien" / "McKay" intact; data unchanged', () => {
  const data = { personal: { fullName: 'muhammad umar khan' } };
  render(<CvDocument P={domPrimitives} data={data} settings={DEFAULT_SETTINGS} template="classic" />);
  expect(screen.getByText('Muhammad Umar Khan')).toBeTruthy();
  expect(data.personal.fullName).toBe('muhammad umar khan');
  cleanup();
  render(<CvDocument P={domPrimitives} data={{ personal: { fullName: "sean o'brien-mcKay" } }} settings={DEFAULT_SETTINGS} template="classic" />);
  expect(screen.getByText("Sean O'Brien-McKay")).toBeTruthy();
});
