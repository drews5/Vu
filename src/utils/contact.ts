import { fetchWithTimeout } from './network';
import formConfig from '../data/merch.json';

export const contactEmail = 'vocalu@umn.edu';

export async function submitContactMessage(payload: {
  name: string;
  email: string;
  subject?: string;
  message: string;
}): Promise<void> {
  const name = payload.name.trim();
  const email = payload.email.trim();
  const subject = payload.subject?.trim() || 'New message from the Vocal U website';
  const message = payload.message.trim();

  if (!name || !email || !message) {
    throw new Error('Please complete all required fields.');
  }

  const form = window.location.pathname.replace(/\/+$/, '') === '/birthday'
    ? 'Vocal U birthday request'
    : 'Vocal U contact';
  // Reuse the existing Formspark endpoint already receiving Vocal U merch mail.
  // The form label keeps inquiries separate from merch in dashboard exports.
  const response = await fetchWithTimeout(formConfig.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      form,
      name,
      email,
      subject,
      message,
      page: window.location.pathname,
      _email: { subject: `Vocal U website: ${subject.replace(/[\r\n]/g, ' ')}` },
    }),
  }, 30000);

  // Formspark returns HTTP 200 and echoes submitted fields upon acceptance.
  // Do not report success on a redirect, HTML response, or rejected submission.
  if (!response.ok) {
    throw new Error(`Contact submission failed with status ${response.status}.`);
  }
  const result = await response.json().catch(() => null);
  if (!result || result.email !== email || result.message !== message || result.form !== form) {
    throw new Error('The form service did not confirm the submission.');
  }
}
