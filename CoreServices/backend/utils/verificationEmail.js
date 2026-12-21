import { sendEmail } from './emailService.js';

export const VERIFICATION_SUBJECT = 'Your Muqayyim verification code';

// The verification email: short plain text plus simple HTML. Returns true when sent.
// The code is only ever put in the message itself, never logged.
export const sendVerificationCodeEmail = (email, code) => {
  const text = [
    `Your Muqayyim verification code is ${code}.`,
    '',
    'It expires in 10 minutes.',
    "If you didn't sign up for Muqayyim, you can ignore this email.",
  ].join('\n');
  const html = `
    <p>Your Muqayyim verification code is:</p>
    <p style="font-size: 24px; font-weight: bold; letter-spacing: 4px;">${code}</p>
    <p>It expires in 10 minutes.</p>
    <p>If you didn't sign up for Muqayyim, you can ignore this email.</p>
  `;
  return sendEmail(email, VERIFICATION_SUBJECT, html, text);
};
