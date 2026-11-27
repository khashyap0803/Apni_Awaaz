// Shared helpers for calling cloud providers with plain fetch.

export class ProviderError extends Error {
  constructor(provider, status, message) {
    super(`${provider}: ${message}`);
    this.provider = provider;
    this.status = status;
  }
}

export async function readProviderJson(response) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text.slice(0, 300) };
  }
}

export function providerMessage(data, status) {
  const err = data?.error;
  if (typeof err === 'string') return err;
  if (err?.message) return err.message;
  if (data?.message) return data.message;
  if (data?.detail) return typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail).slice(0, 300);
  return data?.raw || `HTTP ${status}`;
}

export function timeoutSignal(ms) {
  return AbortSignal.timeout(ms);
}

// Accepts a model reply that should be JSON, tolerating code fences or prose around it.
export function extractJson(text) {
  if (!text) throw new Error('Empty model reply');
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1));
    throw new Error('Model reply was not JSON');
  }
}
