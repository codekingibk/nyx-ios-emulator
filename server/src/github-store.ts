/**
 * Tiny GitHub-backed blob store used for durable encrypted database snapshots
 * when a managed Postgres instance is not available (see ARCHITECTURE.md §
 * Persistence). Every upload writes an orphan commit (no parents) and
 * force-moves the branch, so the repository holds only the latest snapshot and
 * old objects become unreachable and are garbage-collected by GitHub.
 */
export interface SnapshotStore {
  download(): Promise<Buffer | null>;
  upload(data: Buffer, message: string): Promise<void>;
}

export class GitHubSnapshotStore implements SnapshotStore {
  constructor(
    private token: string,
    private repo: string,
    private filePath = 'snapshot.enc',
    private branch = 'main',
    private apiBase = 'https://api.github.com',
  ) {}

  private async request(method: string, path: string, body?: unknown, allow404 = false): Promise<any> {
    const res = await fetch(`${this.apiBase}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'nyxos-server',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
    if (allow404 && res.status === 404) return null;
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`GitHub ${method} ${path} failed: ${res.status} ${text.slice(0, 200)}`);
    }
    if (res.status === 204) return null;
    return res.json();
  }

  async download(): Promise<Buffer | null> {
    const data = await this.request('GET', `/repos/${this.repo}/contents/${encodeURIComponent(this.filePath)}?ref=${this.branch}`, undefined, true);
    if (!data || !data.content) return null;
    return Buffer.from(data.content.replace(/\s+/g, ''), 'base64');
  }

  async upload(data: Buffer, message: string): Promise<void> {
    const blob = await this.request('POST', `/repos/${this.repo}/git/blobs`, {
      content: data.toString('base64'),
      encoding: 'base64',
    });
    const tree = await this.request('POST', `/repos/${this.repo}/git/trees`, {
      tree: [{ path: this.filePath, mode: '100644', type: 'blob', sha: blob.sha }],
    });
    const commit = await this.request('POST', `/repos/${this.repo}/git/commits`, {
      message,
      tree: tree.sha,
      parents: [],
    });
    await this.request('PATCH', `/repos/${this.repo}/git/refs/heads/${this.branch}`, {
      sha: commit.sha,
      force: true,
    });
  }
}
