import { ApiError, DecisionView } from '@/contracts';

/**
 * A small client for the JSON API, for the demo scripts. They talk to a running app
 * over HTTP rather than opening the database, so they work against `npm run dev`
 * (whose embedded database only one process may open), a docker Postgres, or a deploy.
 */

export class DemoError extends Error {
  override name = 'DemoError';
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type Created = { view: DecisionView; hostToken: string };

export class DemoClient {
  constructor(
    readonly baseUrl: string,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  private async call(
    method: 'GET' | 'POST',
    path: string,
    { body, cookie }: { body?: unknown; cookie?: string } = {},
  ): Promise<{ view: DecisionView; response: Response }> {
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers: {
          ...(body !== undefined && { 'content-type': 'application/json' }),
          ...(cookie && { cookie }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new DemoError(
        `Couldn't reach ${this.baseUrl}. Start the app (npm run dev) or pass --url.`,
      );
    }
    const data: unknown = await response.json().catch(() => null);
    if (!response.ok) {
      const error = ApiError.safeParse(data);
      throw new DemoError(
        error.success
          ? `${error.data.error.message} (${error.data.error.code})`
          : `${method} ${path} failed with ${response.status}.`,
      );
    }
    return { view: DecisionView.parse(data), response };
  }

  /** Creates a decision. The host token comes back once, in the `gd_host_{slug}` cookie. */
  async create(body: unknown): Promise<Created> {
    const { view, response } = await this.call('POST', '/api/decisions', { body });
    const header = response.headers
      .getSetCookie()
      .find((cookie) => cookie.startsWith(`gd_host_${view.slug}=`));
    const hostToken = header?.split(';')[0]?.split('=')[1];
    if (!hostToken) throw new DemoError('The server did not issue a host cookie.');
    return { view, hostToken };
  }

  async get(slug: string): Promise<DecisionView> {
    return (await this.call('GET', `/api/decisions/${slug}`)).view;
  }

  /** Each call is a new voter: no cookie is sent, so the API issues a fresh voter token. */
  async ballot(slug: string, body: unknown): Promise<DecisionView> {
    return (await this.call('POST', `/api/decisions/${slug}/ballot`, { body })).view;
  }

  async decide(slug: string, hostToken: string): Promise<DecisionView> {
    const cookie = `gd_host_${slug}=${hostToken}`;
    return (await this.call('POST', `/api/decisions/${slug}/decide`, { cookie })).view;
  }
}

/** `--name value` and `--flag` arguments. Unknown flags are an error, not silently ignored. */
export function parseArgs<const Spec extends Record<string, 'value' | 'flag'>>(
  argv: readonly string[],
  spec: Spec,
): { [Key in keyof Spec]?: Spec[Key] extends 'flag' ? true : string } {
  const out: Record<string, string | true> = {};
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index] as string;
    const name = arg.startsWith('--') ? arg.slice(2) : '';
    const kind = Object.hasOwn(spec, name) ? spec[name] : undefined;
    if (kind === 'flag') out[name] = true;
    else if (kind === 'value') {
      const value = argv[++index];
      if (value === undefined || value.startsWith('--'))
        throw new DemoError(`--${name} needs a value.`);
      out[name] = value;
    } else {
      throw new DemoError(`Unknown argument "${arg}".`);
    }
  }
  return out as never;
}

/** Where the app is running: --url, else APP_URL, else the dev server's default. */
export const baseUrlFrom = (url: string | undefined) =>
  (url ?? process.env.APP_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
