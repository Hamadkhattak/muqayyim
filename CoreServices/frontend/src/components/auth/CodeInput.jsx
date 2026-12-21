import React from 'react';
import { CODE_LENGTH, sanitizeCode } from '../../auth/verification.js';

// One field for the 6-digit code: digits only, pasting "123 456" works, and phones offer the code
// from the email/SMS (autocomplete one-time-code).
export default function CodeInput({ value, onChange, id = 'verification-code', label = 'Verification code', error, disabled, autoFocus }) {
  return (
    <div>
      <label htmlFor={id} className="label">{label}</label>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={CODE_LENGTH + 4}
        placeholder="123456"
        value={value}
        onChange={(e) => onChange(sanitizeCode(e.target.value))}
        onPaste={(e) => {
          const pasted = e.clipboardData?.getData('text');
          if (pasted) {
            e.preventDefault();
            onChange(sanitizeCode(pasted));
          }
        }}
        disabled={disabled}
        autoFocus={autoFocus}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`input-field text-center text-xl font-semibold tracking-[0.5em] ${error ? 'error' : ''}`}
      />
      {error && <p id={`${id}-error`} role="alert" className="mt-1 text-xs text-red-500">{error}</p>}
    </div>
  );
}
