import type { DeviceBindResponse, SyncPullResponse, SyncPushRequest, SyncPushResponse } from './syncTypes';

export class CloudflareSyncClient {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string
  ) {}

  async push(request: SyncPushRequest): Promise<SyncPushResponse> {
    return this.post('/sync/push', request);
  }

  async pull(cursor: string | null): Promise<SyncPullResponse> {
    return this.post('/sync/pull', { cursor });
  }

  async bindDevice(syncKey: string): Promise<DeviceBindResponse> {
    return this.post('/devices/bind', { syncKey });
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      throw new Error(`Sync request failed: ${response.status}`);
    }

    return response.json() as Promise<T>;
  }
}
