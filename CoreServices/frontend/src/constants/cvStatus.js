// CV processing status — same enum as CoreServices/AIServices. The server owns
// the value (AIServices pushes it); the UI only maps it to labels.
export const CV_STATUS = Object.freeze({
  NOT_UPLOADED: 'not_uploaded',
  UPLOADED: 'uploaded',
  PROCESSING: 'processing',
  PARSED: 'parsed',
  VERIFIED: 'verified',
  FAILED: 'failed',
});

// The one place for CV status wording, so user and admin pages can't drift. Display only: the stored values
// stay as above. 'verified' means the user reviewed and saved the data extracted from their CV — worded as
// "confirmed" so it isn't confused with verified skills or a verified email.
export const CV_STATUS_TEXT = {
  not_uploaded: { user: 'Not Uploaded', admin: 'Not Uploaded' },
  uploaded: { user: 'Uploaded', admin: 'Uploaded' },
  processing: { user: 'Processing', admin: 'Processing' },
  parsed: { user: 'Ready to review', admin: 'Ready to review' },
  verified: {
    user: 'Confirmed by you',
    admin: 'Confirmed',
    adminTitle: 'User reviewed and saved the data extracted from their CV',
  },
  failed: { user: 'Failed', admin: 'Failed' },
};

// User-side labels (badge, stepper, profile).
export const CV_STATUS_LABELS = Object.fromEntries(Object.entries(CV_STATUS_TEXT).map(([k, v]) => [k, v.user]));

// `audience`: 'user' (default) or 'admin'.
export const cvStatusLabel = (status, audience = 'user') =>
  CV_STATUS_TEXT[status]?.[audience] || status || CV_STATUS_TEXT.not_uploaded[audience];

// Tooltip for the admin label (only "Confirmed" has one).
export const cvStatusAdminTitle = (status) => CV_STATUS_TEXT[status]?.adminTitle;
