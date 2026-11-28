import { fetchWithTimeout } from './network';

export async function submitMerchInterest(endpoint: string, payload: Record<string, FormDataEntryValue>): Promise<void> {
  if (!/^https:\/\/submit-form\.com\/[a-zA-Z0-9]+$/.test(endpoint)) {
    throw new Error('Merch submissions aren’t open yet. Please try again shortly.');
  }
  const response = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ form: 'Vocal U merch interest', ...payload }),
  }, 30000);
  if (!response.ok) {
    throw new Error('We couldn’t send your form. Please try again. Your choices are still here.');
  }
}

// November 12, 2026 at 11:59:59 p.m. in Minneapolis (CST).
const merchClosesAt = Date.parse('2026-11-13T06:00:00Z');
export const merchIsOpen = () => Date.now() < merchClosesAt;
