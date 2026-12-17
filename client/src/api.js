const BASE = '/api';

async function request(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    ...options,
  });
  // The employee/trainer portal has its own sign-in and handles its own 401s (pages/Portal.jsx).
  if (res.status === 401 && !path.startsWith('/auth/') && !path.startsWith('/public/') && !path.startsWith('/portal/')) {
    // Session expired/invalid - reload so the app re-checks auth and falls back to the login screen.
    window.location.reload();
    throw new Error('Your session expired. Reloading...');
  }
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      message = body.error || message;
    } catch {
      /* ignore parse failure */
    }
    throw new Error(message);
  }
  if (res.status === 204) return null;
  return res.json();
}

export const api = {
  // Auth
  login: (username, password, rememberMe = true) => request('/auth/login', { method: 'POST', body: JSON.stringify({ username, password, rememberMe }) }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  me: () => request('/auth/me'),

  // Two-factor authentication (self-service enrollment + the second login step)
  verifyMfaLogin: (mfaToken, code, trustDevice = true) => request('/auth/mfa/verify-login', { method: 'POST', body: JSON.stringify({ mfaToken, code, trustDevice }) }),
  getMfaStatus: () => request('/auth/mfa/status'),
  startMfaSetup: () => request('/auth/mfa/setup', { method: 'POST' }),
  enableMfa: (setupToken, code) => request('/auth/mfa/enable', { method: 'POST', body: JSON.stringify({ setupToken, code }) }),
  disableMfa: (password) => request('/auth/mfa/disable', { method: 'POST', body: JSON.stringify({ password }) }),

  // Self-service email (needed on file for "forgot password" to work) + the forgot/reset flow
  getMyEmail: () => request('/auth/email'),
  updateMyEmail: (email) => request('/auth/email', { method: 'PUT', body: JSON.stringify({ email }) }),
  forgotPassword: (username) => request('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ username }) }),
  checkResetToken: (token) => request(`/auth/reset-password/check?token=${encodeURIComponent(token)}`),
  resetPassword: (token, newPassword, username) =>
    request('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, newPassword, username }) }),

  // User management (Manage Users admin screen)
  listUsers: () => request('/users'),
  createUser: (data) => request('/users', { method: 'POST', body: JSON.stringify(data) }),
  resetUserPassword: (userId, password) => request(`/users/${userId}/password`, { method: 'PUT', body: JSON.stringify({ password }) }),
  resendInvite: (userId) => request(`/users/${userId}/resend-invite`, { method: 'POST' }),
  updateUserRole: (userId, role) => request(`/users/${userId}/role`, { method: 'PUT', body: JSON.stringify({ role }) }),
  deleteUser: (userId) => request(`/users/${userId}`, { method: 'DELETE' }),
  adminDisableMfa: (userId) => request(`/users/${userId}/mfa`, { method: 'DELETE' }),
  adminUpdateUserEmail: (userId, email) => request(`/users/${userId}/email`, { method: 'PUT', body: JSON.stringify({ email }) }),
  adminUpdateUserFullName: (userId, full_name) => request(`/users/${userId}/full-name`, { method: 'PUT', body: JSON.stringify({ full_name }) }),

  // Security / login audit (Super Admin only screen)
  getLoginAttempts: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/audit/login-attempts${suffix}`);
  },
  getAccountChanges: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/audit/account-changes${suffix}`);
  },
  getAccessRoster: () => request('/audit/access-roster'),
  getActivityLog: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/audit/activity-log${suffix}`);
  },

  // Clients
  listClients: () => request('/clients'),
  getClient: (id) => request(`/clients/${id}`),
  createClient: (data) => request('/clients', { method: 'POST', body: JSON.stringify(data) }),
  updateClient: (id, data) => request(`/clients/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  uploadClientLogo: (id, dataUrl) => request(`/clients/${id}/logo`, { method: 'PUT', body: JSON.stringify({ data_url: dataUrl }) }),
  removeClientLogo: (id) => request(`/clients/${id}/logo`, { method: 'DELETE' }),
  deleteClient: (id) => request(`/clients/${id}`, { method: 'DELETE' }),
  getPossibleDuplicateClients: () => request('/clients/duplicates'),
  mergeClients: (winnerId, loserIds) => request('/clients/merge', { method: 'POST', body: JSON.stringify({ winner_id: winnerId, loser_ids: loserIds }) }),
  ignoreDuplicateClients: (memberIds) => request('/clients/duplicates/ignore', { method: 'POST', body: JSON.stringify({ member_ids: memberIds }) }),

  // Trainers (tracked separately from client employees)
  listTrainers: () => request('/trainers'),
  getPossibleDuplicateTrainers: () => request('/trainers/duplicates'),
  createTrainer: (data) => request('/trainers', { method: 'POST', body: JSON.stringify(data) }),
  ignoreDuplicateTrainers: (memberIds) => request('/trainers/duplicates/ignore', { method: 'POST', body: JSON.stringify({ member_ids: memberIds }) }),
  getTrainerEmployeeCrossMatches: () => request('/trainers/cross-matches'),
  ignoreTrainerEmployeeCrossMatch: (trainerId, employeeId) =>
    request('/trainers/cross-matches/ignore', { method: 'POST', body: JSON.stringify({ trainer_id: trainerId, employee_id: employeeId }) }),

  // Master Trainings
  listMasterTrainings: (activeOnly = false) => request(`/master-trainings${activeOnly ? '?activeOnly=true' : ''}`),
  getTrainingDetail: (id, clientId) => request(`/master-trainings/${id}/detail${clientId ? `?client_id=${clientId}` : ''}`),
  createMasterTraining: (data) => request('/master-trainings', { method: 'POST', body: JSON.stringify(data) }),
  updateMasterTraining: (id, data) => request(`/master-trainings/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteMasterTraining: (id) => request(`/master-trainings/${id}`, { method: 'DELETE' }),

  // Employees
  listEmployees: (params = {}) => request(`/employees?${new URLSearchParams(params).toString()}`),
  getEmployee: (id) => request(`/employees/${id}`),
  getEmployeeFullDetail: (id) => request(`/employees/${id}/full-detail`),
  createEmployee: (data) => request('/employees', { method: 'POST', body: JSON.stringify(data) }),
  updateEmployee: (id, data) => request(`/employees/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteEmployee: (id) => request(`/employees/${id}`, { method: 'DELETE' }),
  getPossibleDuplicateEmployees: () => request('/employees/duplicates'),
  mergeEmployees: (winnerId, loserIds) => request('/employees/merge', { method: 'POST', body: JSON.stringify({ winner_id: winnerId, loser_ids: loserIds }) }),
  ignoreDuplicateEmployees: (memberIds) => request('/employees/duplicates/ignore', { method: 'POST', body: JSON.stringify({ member_ids: memberIds }) }),
  getEmployeeFacets: (clientId) => request(`/employees/facets/list${clientId ? `?client_id=${clientId}` : ''}`),
  searchAnyEmployee: (q, excludeId) => request(`/employees/search-any?${new URLSearchParams({ q, ...(excludeId ? { exclude_id: excludeId } : {}) }).toString()}`),

  // General supporting documents on an employee's own record (Keeley's request, 2026-09-22) -
  // an existing OSHA/CPR card, a medical eval, etc., not tied to one specific training record.
  listEmployeeDocuments: (employeeId) => request(`/employees/${employeeId}/documents`),
  uploadEmployeeDocument: (employeeId, file, label, trainingId) => {
    const formData = new FormData();
    formData.append('document', file);
    formData.append('label', label);
    if (trainingId) formData.append('training_id', trainingId);
    return fetch(`${BASE}/employees/${employeeId}/documents`, { method: 'POST', body: formData, credentials: 'include' }).then(async (res) => {
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Document upload failed (${res.status})`);
      }
      return res.json();
    });
  },
  getEmployeeDocumentUrl: (employeeId, documentId) => `${BASE}/employees/${employeeId}/documents/${documentId}`,
  deleteEmployeeDocument: (employeeId, documentId) => request(`/employees/${employeeId}/documents/${documentId}`, { method: 'DELETE' }),

  // Training Requirements (Client Settings)
  getClientRequirements: (clientId) => request(`/training-requirements/client/${clientId}`),
  getRequirementSuggestions: (clientId) => request(`/training-requirements/client/${clientId}/suggestions`),
  setClientRequirement: (clientId, trainingId, data) =>
    request(`/training-requirements/client/${clientId}/training/${trainingId}`, { method: 'PUT', body: JSON.stringify(data) }),

  // Training Records
  saveTrainingRecord: (data) => request('/training-records', { method: 'POST', body: JSON.stringify(data) }),
  deleteTrainingRecord: (id) => request(`/training-records/${id}`, { method: 'DELETE' }),
  setRecordInactive: (recordId, isInactive) =>
    request(`/training-records/${recordId}/inactive`, { method: 'PUT', body: JSON.stringify({ is_inactive: isInactive }) }),
  getInactiveRecords: (employeeId) => request(`/training-records/employee/${employeeId}/inactive`),

  // Certificate of completion (optional, attachable at creation or later)
  uploadCertificate: (recordId, file) => {
    const formData = new FormData();
    formData.append('certificate', file);
    return fetch(`${BASE}/training-records/${recordId}/certificate`, { method: 'POST', body: formData, credentials: 'include' }).then(async (res) => {
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Certificate upload failed (${res.status})`);
      }
      return res.json();
    });
  },
  getCertificateUrl: (recordId) => `${BASE}/training-records/${recordId}/certificate`,

  // Several attendee documents at once from a session page - `items`: [{ file, attendee_id, label, training_id }].
  uploadAttendeeDocuments: (sessionId, items) => {
    const formData = new FormData();
    items.forEach((it) => formData.append('documents', it.file));
    formData.append('assignments', JSON.stringify(items.map(({ attendee_id, label, training_id }) => ({ attendee_id, label, training_id }))));
    return fetch(`${BASE}/training-sessions/${sessionId}/attendee-documents`, { method: 'POST', body: formData, credentials: 'include' }).then(async (res) => {
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Upload failed (${res.status})`);
      return body;
    });
  },
  // -> { attendee_id, name_as_written, quarter_turns }; throws with .notSetUp when there's no API key.
  readCardName: (sessionId, image) => fetch(`${BASE}/training-sessions/${sessionId}/read-card-name`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'include', body: JSON.stringify({ image }),
  }).then(async (res) => {
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(body.error || `Reading the card failed (${res.status})`), { notSetUp: Boolean(body.not_set_up) });
    return body;
  }),

  // Matrix
  getMatrix: (params = {}) => request(`/matrix?${new URLSearchParams(params).toString()}`),

  // Dashboard
  getDashboard: (clientId) => request(`/dashboard${clientId ? `?client_id=${clientId}` : ''}`),
  getActionItems: (clientId) => request(`/dashboard/action-items?client_id=${clientId}`),
  ignoreComplianceGap: (employeeId, trainingId) =>
    request('/dashboard/action-items/ignore', { method: 'POST', body: JSON.stringify({ employee_id: employeeId, training_id: trainingId }) }),
  getIgnoredActionItems: (clientId) => request(`/dashboard/action-items/ignored?client_id=${clientId}`),

  // Import
  importTemplateUrl: `${BASE}/import/template.csv`,
  previewImport: (file) => {
    const formData = new FormData();
    formData.append('file', file);
    return fetch(`${BASE}/import/preview`, { method: 'POST', body: formData, credentials: 'include' }).then(async (res) => {
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Import preview failed (${res.status})`);
      }
      return res.json();
    });
  },
  getImportBatch: (batchId) => request(`/import/batches/${batchId}`),
  resolveImportColumn: (batchId, mapId, data) =>
    request(`/import/batches/${batchId}/column-map/${mapId}`, { method: 'PUT', body: JSON.stringify(data) }),
  resolveImportClient: (batchId, data) =>
    request(`/import/batches/${batchId}/resolve-client`, { method: 'PUT', body: JSON.stringify(data) }),
  resolveImportEmployeeMatch: (batchId, matchId, decision) =>
    request(`/import/batches/${batchId}/employee-matches/${matchId}`, { method: 'PUT', body: JSON.stringify({ decision }) }),
  commitImport: (batchId) => request(`/import/batches/${batchId}/commit`, { method: 'POST' }),
  cancelImport: (batchId) => request(`/import/batches/${batchId}`, { method: 'DELETE' }),

  // Reports - single unified "trainings actually completed" report (2026-08-18 rebuild)
  getCompletedTrainingsReport: (params = {}) => {
    const filtered = Object.fromEntries(Object.entries(params).filter(([, v]) => v));
    const qs = new URLSearchParams(filtered).toString();
    return request(`/reports/completed-trainings${qs ? `?${qs}` : ''}`);
  },
  // Follow-ups: additional training requests + trainer notes (2026-11-10)
  getFollowUpsReport: (params = {}) => {
    const qs = new URLSearchParams(Object.fromEntries(Object.entries(params).filter(([, v]) => v))).toString();
    return request(`/reports/follow-ups${qs ? `?${qs}` : ''}`);
  },
  // Trainer Reviews: every trainee rating/comment per trainer (2026-12-02)
  getTrainerReviews: (params = {}) => {
    const qs = new URLSearchParams(Object.fromEntries(Object.entries(params).filter(([, v]) => v))).toString();
    return request(`/reports/trainer-reviews${qs ? `?${qs}` : ''}`);
  },
  // Expiring & Expired: latest record per employee + training (2026-12-11)
  getExpiringReport: (params = {}) => {
    const qs = new URLSearchParams(Object.fromEntries(Object.entries(params).filter(([, v]) => v))).toString();
    return request(`/reports/expiring${qs ? `?${qs}` : ''}`);
  },
  // Training Gaps: Required trainings employees are missing (2026-12-14)
  getGapsReport: (params = {}) => {
    const qs = new URLSearchParams(Object.fromEntries(Object.entries(params).filter(([, v]) => v))).toString();
    return request(`/reports/gaps${qs ? `?${qs}` : ''}`);
  },
  logReportDownload: (report_name, details) => request('/reports/log-download', { method: 'POST', body: JSON.stringify({ report_name, details }) }),

  // Training Sessions (merged in from the Training Sign-In app, 2026-08-19) - admin/staff side,
  // same login as everything else above.
  listTrainingSessions: (params = {}) => {
    const filtered = Object.fromEntries(Object.entries(params).filter(([, v]) => v));
    const qs = new URLSearchParams(filtered).toString();
    return request(`/training-sessions${qs ? `?${qs}` : ''}`);
  },
  getTrainingSession: (id) => request(`/training-sessions/${id}`),
  createTrainingSession: (payload) => request('/training-sessions', { method: 'POST', body: JSON.stringify(payload) }),
  updateTrainingSession: (id, payload) => request(`/training-sessions/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteTrainingSession: (id) => request(`/training-sessions/${id}`, { method: 'DELETE' }),
  updateSessionFulfillment: (id, payload) =>
    request(`/training-sessions/${id}/fulfillment`, { method: 'PATCH', body: JSON.stringify(payload) }),
  // eCards Ordered step - `fields` plus an optional receipt File, sent as one form.
  updateSessionEcards: (id, fields, receipt) => {
    const formData = new FormData();
    Object.entries(fields).forEach(([k, v]) => formData.append(k, v === null || v === undefined ? '' : String(v)));
    if (receipt) formData.append('receipt', receipt);
    return fetch(`${BASE}/training-sessions/${id}/ecards`, { method: 'PATCH', body: formData, credentials: 'include' }).then(async (res) => {
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Save failed (${res.status})`);
      return body;
    });
  },
  ecardsReceiptUrl: (id) => `${BASE}/training-sessions/${id}/ecards/receipt`,
  updateSessionNeeds: (id, payload) =>
    request(`/training-sessions/${id}/needs`, { method: 'PATCH', body: JSON.stringify(payload) }),
  requestClassNeeds: (id) => request(`/training-sessions/${id}/needs/request`, { method: 'POST' }),
  logSessionLinkCopied: (id, linkType) => request(`/training-sessions/${id}/log-link-copied`, { method: 'POST', body: JSON.stringify({ link_type: linkType }) }),
  // Manually add a missed attendee - works whether the session is open or already closed
  // (Keeley's request, 2026-09-22); when closed, immediately generates their certificate/
  // training record and regenerates the roster the same way close-out itself does.
  addSessionAttendee: (sessionId, payload) =>
    request(`/training-sessions/${sessionId}/attendees`, { method: 'POST', body: JSON.stringify(payload) }),
  updateSessionAttendee: (sessionId, attendeeId, payload) =>
    request(`/training-sessions/${sessionId}/attendees/${attendeeId}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  // Works on a closed session too (Keeley's request, 2026-09-24) - also deletes the certificate and
  // training record that sign-in produced, and rebuilds the rosters.
  deleteSessionAttendee: (sessionId, attendeeId) =>
    request(`/training-sessions/${sessionId}/attendees/${attendeeId}`, { method: 'DELETE' }),
  markAttendanceDay: (sessionId, attendeeId, day) =>
    request(`/training-sessions/${sessionId}/attendees/${attendeeId}/days/${day}`, { method: 'POST' }),
  unmarkAttendanceDay: (sessionId, attendeeId, day) =>
    request(`/training-sessions/${sessionId}/attendees/${attendeeId}/days/${day}`, { method: 'DELETE' }),
  getSessionEditLink: (sessionId) => request(`/training-sessions/${sessionId}/edit-link`, { method: 'POST' }),
  rebuildSessionRosters: (sessionId) => request(`/training-sessions/${sessionId}/rebuild-rosters`, { method: 'POST' }),
  officeCloseSession: (sessionId) => request(`/training-sessions/${sessionId}/office-close`, { method: 'POST' }),
  // Re-send the class summary (details, links, QR codes) to every trainer on an open session.
  sendTrainerSummary: (sessionId) => request(`/training-sessions/${sessionId}/trainer-summary`, { method: 'POST' }),
  // TEMPORARY (Keeley, 2026-10-14) - scheduled class summary emails.
  listScheduledSummaries: (sessionId) => request(`/training-sessions/${sessionId}/scheduled-summaries`),
  scheduleSummary: (sessionId, sendAtLocal) => request(`/training-sessions/${sessionId}/scheduled-summaries`, { method: 'POST', body: JSON.stringify({ send_at_local: sendAtLocal }) }),
  cancelScheduledSummary: (sessionId, scheduleId) => request(`/training-sessions/${sessionId}/scheduled-summaries/${scheduleId}`, { method: 'DELETE' }),
  getCertificateEmailOptions: (sessionId) => request(`/training-sessions/${sessionId}/certificate-emails`),
  emailCertificatesToAttendees: (sessionId, recipients) => request(`/training-sessions/${sessionId}/certificate-emails/attendees`, { method: 'POST', body: JSON.stringify({ recipients }) }),
  emailCertificatesToCompany: (sessionId, data) => request(`/training-sessions/${sessionId}/certificate-emails/company`, { method: 'POST', body: JSON.stringify(data) }),
  emailEmployeeCertificates: (employeeId, data) => request(`/employees/${employeeId}/email-certificates`, { method: 'POST', body: JSON.stringify(data) }),
  retryAttendeeProcessing: (sessionId, attendeeId) =>
    request(`/training-sessions/${sessionId}/attendees/${attendeeId}/process`, { method: 'POST' }),
  advanceSessionDay: (sessionId) => request(`/training-sessions/${sessionId}/advance-day`, { method: 'POST' }),
  previousSessionDay: (sessionId) => request(`/training-sessions/${sessionId}/previous-day`, { method: 'POST' }),
  getTrainingSessionsSummaryByTraining: () => request('/training-sessions/summary-by-training'),
  getSessionsByTraining: (trainingId, params = {}) => {
    const filtered = Object.fromEntries(Object.entries(params).filter(([, v]) => v));
    const qs = new URLSearchParams(filtered).toString();
    return request(`/training-sessions/by-training/${trainingId}${qs ? `?${qs}` : ''}`);
  },

  // Public sign-in (no auth) - reached only via a session's QR code at /s/:token.
  publicSessionInfo: (token) => request(`/public/${token}`),
  // Public class interest sign-up (no auth) - /register/:token, and the office side on the session page.
  publicSignupInfo: (token) => request(`/register/${token}`),
  publicSignup: (token, payload) => request(`/register/${token}`, { method: 'POST', body: JSON.stringify(payload) }),
  getPublicSignup: (sessionId) => request(`/training-sessions/${sessionId}/public-signup`),
  savePublicSignup: (sessionId, payload) => request(`/training-sessions/${sessionId}/public-signup`, { method: 'PUT', body: JSON.stringify(payload) }),
  deletePublicRegistration: (sessionId, registrationId) =>
    request(`/training-sessions/${sessionId}/public-registrations/${registrationId}`, { method: 'DELETE' }),
  // Employee/trainer portal (its own email + code sign-in) - /portal.
  portalRequestCode: (email) => request('/portal/request-code', { method: 'POST', body: JSON.stringify({ email }) }),
  portalVerify: (email, code) => request('/portal/verify', { method: 'POST', body: JSON.stringify({ email, code }) }),
  portalMe: () => request('/portal/me'),
  // The class summary pop-up on Upcoming Trainings to Teach (2026-10-14).
  portalSessionSummary: (sessionId) => request(`/portal/sessions/${sessionId}/summary`),
  portalLogout: () => request('/portal/logout', { method: 'POST' }),
  portalUpdatePhone: (employeeId, phone) => request(`/portal/profiles/${employeeId}/phone`, { method: 'PUT', body: JSON.stringify({ phone }) }),
  portalRequestEmailChange: (newEmail) => request('/portal/email-change', { method: 'POST', body: JSON.stringify({ new_email: newEmail }) }),
  portalConfirmEmailChange: (code) => request('/portal/email-change/confirm', { method: 'POST', body: JSON.stringify({ code }) }),
  // Live roster of a session the trainer is teaching today (no PIN - the portal login covers it).
  portalSessionRoster: (sessionId) => request(`/portal/sessions/${sessionId}/roster`),
  // Office side: invite someone to the portal, or remove their access.
  invitePortal: (employeeId) => request(`/employees/${employeeId}/portal-invite`, { method: 'POST' }),
  removePortal: (employeeId) => request(`/employees/${employeeId}/portal-invite`, { method: 'DELETE' }),
  // An employee's QR-code training record (no login) - /r/:token.
  publicRecord: (token) => request(`/public-record/${token}`),
  getEmployeeRecordLink: (employeeId) => request(`/employees/${employeeId}/record-link`),
  resetEmployeeRecordToken: (employeeId) => request(`/employees/${employeeId}/record-token/reset`, { method: 'POST' }),
  publicSignIn: (token, payload) => request(`/public/${token}/attendees`, { method: 'POST', body: JSON.stringify(payload) }),
  publicCloseSession: (token, payload) => request(`/public/${token}/close`, { method: 'POST', body: JSON.stringify(payload) }),
  // A multi-day session's trainer signs off their day (no certificates until the final day closes).
  publicSignOffDay: (token, day, payload) => request(`/public/${token}/days/${day}/signoff`, { method: 'POST', body: JSON.stringify(payload) }),
  // Multi Training Day: the trainer opens the next training for check-in (PIN only).
  publicNextTraining: (token, payload) => request(`/public/${token}/next-training`, { method: 'POST', body: JSON.stringify(payload) }),
  // The trainer's live roster - who has signed in so far (PIN-gated, names and times only).
  // Respirator Fit Test Records on a closed Respiratory Fit Testing session (2026-12-08).
  saveFitTests: (id, payload) => request(`/training-sessions/${id}/fit-tests`, { method: 'PUT', body: JSON.stringify(payload) }),
  publicRoster: (token, pin) => request(`/public/${token}/roster`, { method: 'POST', body: JSON.stringify({ pin }) }),
  // "Find your name" returning-attendee check-in on a multi-day session (Keeley's request,
  // 2026-09-21/22) - no auth, same as the rest of the public sign-in surface.
  publicSearchAttendees: (token, q) => request(`/public/${token}/attendees/search?q=${encodeURIComponent(q)}`),
  publicCheckinAttendee: (token, attendeeId, payload) =>
    request(`/public/${token}/attendees/${attendeeId}/checkin`, { method: 'POST', body: JSON.stringify(payload) }),

  // Trainer's post-close edit page (no login, PIN-gated) - reached from the close-out email's
  // link at /session-edit/:editToken.
  sessionEditInfo: (editToken) => request(`/session-edit/${editToken}`),
  sessionEditUnlock: (editToken, pin) => request(`/session-edit/${editToken}/unlock`, { method: 'POST', body: JSON.stringify({ pin }) }),
  sessionEditSave: (editToken, payload) => request(`/session-edit/${editToken}/save`, { method: 'POST', body: JSON.stringify(payload) }),

  // Public post-training feedback (no auth) - reached only via a closed session's second QR
  // code at /feedback/:token.
  publicFeedbackInfo: (token) => request(`/public/${token}/feedback`),
  publicSubmitFeedback: (token, payload) => request(`/public/${token}/feedback`, { method: 'POST', body: JSON.stringify(payload) }),

  // Feedback form question text, admin-editable, shared by every session's feedback form.
  getFeedbackSettings: () => request('/feedback-settings'),
  updateFeedbackSettings: (data) => request('/feedback-settings', { method: 'PUT', body: JSON.stringify(data) }),
  getTrainerClosePinSettings: () => request('/trainer-close-pin-settings'),
  setUserSessionEmails: (userId, enabled) => request(`/users/${userId}/session-emails`, { method: 'PUT', body: JSON.stringify({ enabled }) }),
  setUserClassNeedsRequests: (userId, enabled) => request(`/users/${userId}/class-needs-requests`, { method: 'PUT', body: JSON.stringify({ enabled }) }),
  updateTrainerClosePinSettings: (data) => request('/trainer-close-pin-settings', { method: 'PUT', body: JSON.stringify(data) }),

  // Notification bell (top bar) - broadcast to every account, e.g. when a training session closes.
  listNotifications: () => request('/notifications'),
  markNotificationRead: (id) => request(`/notifications/${id}/read`, { method: 'POST' }),
  // `group` ('attention' | 'completed' | 'updates') marks just that tab read (2026-10-14).
  markAllNotificationsRead: (group) => request('/notifications/mark-all-read', { method: 'POST', body: JSON.stringify(group ? { group } : {}) }),

  // Requests page - changes and updates the office would find useful (2026-10-12).
  listChangeRequests: () => request('/change-requests'),
  createChangeRequest: (data) => request('/change-requests', { method: 'POST', body: JSON.stringify(data) }),
  updateChangeRequest: (id, data) => request(`/change-requests/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  setChangeRequestStatus: (id, data) => request(`/change-requests/${id}/status`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteChangeRequest: (id) => request(`/change-requests/${id}`, { method: 'DELETE' }),

  // Content page - the PowerPoint library (2026-11-06). Uploads report progress (decks are big).
  listDecks: () => request('/content/decks'),
  getDeck: (id) => request(`/content/decks/${id}`),
  getDeckTransitions: () => request('/content/transitions'),
  createDeck: (file, { name, trainingIds } = {}, onProgress) => uploadWithProgress('/content/decks', file, { name, training_ids: JSON.stringify(trainingIds || []) }, onProgress),
  uploadDeckVersion: (id, file, onProgress) => uploadWithProgress(`/content/decks/${id}/file`, file, {}, onProgress),
  updateDeck: (id, data) => request(`/content/decks/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  saveDeckSlides: (id, slides) => request(`/content/decks/${id}/slides`, { method: 'PUT', body: JSON.stringify({ slides }) }),
  restorePreviousDeck: (id) => request(`/content/decks/${id}/restore-previous`, { method: 'POST' }),
  removePreviousDeck: (id) => request(`/content/decks/${id}/previous`, { method: 'DELETE' }),
  deleteDeck: (id) => request(`/content/decks/${id}`, { method: 'DELETE' }),
  deckDownloadUrl: (id) => `${BASE}/content/decks/${id}/download`,
  deckSlidePictureUrl: (id, slideId) => `${BASE}/content/decks/${id}/slides/${slideId}/picture`,
  remakeSlidePictures: (id) => request(`/content/decks/${id}/slides-pictures`, { method: 'POST' }),
  getSessionPowerpoints: (sessionId) => request(`/content/sessions/${sessionId}/powerpoints`),
  // One class's own PowerPoints (2026-12-16): upload a file (this class only) or pick a Content page
  // deck; `replaces` = the slot of the standard one it stands in for, none = added. Returns the new plan.
  addSessionPowerpoint: (sessionId, { file, deckId, day, replaces }, onProgress) => (file
    ? uploadWithProgress(`/content/sessions/${sessionId}/powerpoints`, file, { day, replaces }, onProgress)
    : request(`/content/sessions/${sessionId}/powerpoints`, { method: 'POST', body: JSON.stringify({ deck_id: deckId, day, replaces }) })),
  removeSessionPowerpoint: (sessionId, changeId) => request(`/content/sessions/${sessionId}/powerpoints/${changeId}`, { method: 'DELETE' }),
};

// A file upload that reports how far along it is (0-100) - fetch can't.
function uploadWithProgress(path, file, fields, onProgress) {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    Object.entries(fields || {}).forEach(([k, v]) => { if (v != null) formData.append(k, v); });
    formData.append('file', file);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${BASE}${path}`);
    xhr.withCredentials = true;
    if (onProgress) xhr.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(Math.round((e.loaded / e.total) * 100)); };
    xhr.onload = () => {
      let body = {};
      try { body = JSON.parse(xhr.responseText || '{}'); } catch { /* not JSON */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(body);
      else reject(new Error(body.error || `Upload failed (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("The upload didn't go through - check your connection and try again."));
    xhr.send(formData);
  });
}
