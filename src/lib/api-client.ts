import {
  ApiError,
  DecisionView,
  SuggestionsView,
  type AddOptionInput,
  type ApiErrorCode,
  type CreateDecisionInput,
  type SubmitBallotInput,
  type SuggestRequestInput,
  type TrackEventInput,
} from '@/contracts';

/**
 * Browser-side calls to the JSON API (src/app/api/decisions). Every call resolves to a
 * result, never throws: screens show `message` as it is (the API writes plain
 * sentences) and branch on `code` where a failure needs its own handling.
 *
 * Request bodies are typed with the same input contracts the API validates, so a field
 * the server doesn't know is a type error here, not a silent 400; and every response is
 * parsed with its view contract before a screen sees it (DEBUG_LOG.md, BUG-4).
 */

type Failure = { ok: false; code: ApiErrorCode | 'network'; message: string };
export type ApiResult = { ok: true; view: DecisionView } | Failure;
export type SuggestResult = { ok: true; suggestions: SuggestionsView } | Failure;

const NETWORK_MESSAGE = "Couldn't reach the server. Check your connection and try again.";
const GENERIC_MESSAGE = 'Something went wrong. Please try again.';

/** POSTs a JSON body (or none); resolves to the 2xx body or a Failure. */
async function send(path: string, body?: unknown): Promise<{ ok: true; data: unknown } | Failure> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    return { ok: false, code: 'network', message: NETWORK_MESSAGE };
  }

  const data: unknown = await response.json().catch(() => null);
  if (response.ok) return { ok: true, data };

  const error = ApiError.safeParse(data);
  return error.success
    ? { ok: false, code: error.data.error.code, message: error.data.error.message }
    : { ok: false, code: 'internal', message: GENERIC_MESSAGE };
}

async function sendForView(path: string, body?: unknown): Promise<ApiResult> {
  const result = await send(path, body);
  if (!result.ok) return result;
  const view = DecisionView.safeParse(result.data);
  return view.success
    ? { ok: true, view: view.data }
    : { ok: false, code: 'internal', message: GENERIC_MESSAGE };
}

async function sendForSuggestions(path: string, body?: unknown): Promise<SuggestResult> {
  const result = await send(path, body);
  if (!result.ok) return result;
  const parsed = SuggestionsView.safeParse(result.data);
  return parsed.success
    ? { ok: true, suggestions: parsed.data }
    : { ok: false, code: 'internal', message: GENERIC_MESSAGE };
}

/** The JSON API, one typed function per endpoint the browser calls. */
export const api = {
  createDecision: (body: CreateDecisionInput) => sendForView('/api/decisions', body),
  addOption: (slug: string, body: AddOptionInput) =>
    sendForView(`/api/decisions/${slug}/options`, body),
  submitBallot: (slug: string, body: SubmitBallotInput) =>
    sendForView(`/api/decisions/${slug}/ballot`, body),
  decide: (slug: string) => sendForView(`/api/decisions/${slug}/decide`),
  /** ✨ Suggest for a saved decision (host or voter). */
  suggestFor: (slug: string) => sendForSuggestions(`/api/decisions/${slug}/suggest`),
  /** ✨ Suggest on /new, before the decision exists. */
  suggestDraft: (body: SuggestRequestInput) => sendForSuggestions('/api/suggest', body),
};

/** Reads a decision as this browser sees it; throws when it can't (offline, HTTP error, bad body). */
export async function getDecision(slug: string, signal?: AbortSignal): Promise<DecisionView> {
  const response = await fetch(`/api/decisions/${slug}`, { cache: 'no-store', signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return DecisionView.parse(await response.json());
}

/** The message people share: "Help us pick: Friday dinner → https://…/d/k7x2pqmz". */
export const shareText = (title: string, link: string) => `Help us pick: ${title} → ${link}`;

/** Copies text, with a fallback for pages the Clipboard API refuses (plain http on a LAN). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.append(field);
    field.select();
    const copied = document.execCommand('copy');
    field.remove();
    return copied;
  }
}

/**
 * Logs one of the browser-reported events (receipt viewed/shared/downloaded, Start your
 * own). Fire and forget: `keepalive` lets it finish even if the page navigates away, and
 * a failure never gets in the way of what the person was doing.
 */
export function trackEvent(slug: string, event: TrackEventInput) {
  fetch(`/api/decisions/${slug}/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(event),
    keepalive: true,
  }).catch(() => {});
}
