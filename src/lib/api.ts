import type { CollectionName, LumadDatabase } from '../types/lumad';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
    },
    ...options,
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const errBody = (await response.json()) as { error?: string };
      if (errBody?.error) {
        message = errBody.error;
      }
    } catch {
      // Ignore JSON parse errors on non-JSON error responses
    }
    throw new Error(message);
  }

  return response.json() as Promise<T>;
}

export const api = {
  getSnapshot(): Promise<LumadDatabase> {
    return request<LumadDatabase>('/api/snapshot');
  },

  resetSeed(): Promise<LumadDatabase> {
    return request<LumadDatabase>('/api/reset-seed', { method: 'POST' });
  },

  importSnapshot(data: LumadDatabase): Promise<LumadDatabase> {
    return request<LumadDatabase>('/api/import', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  createItem<K extends CollectionName>(
    collection: K,
    payload: LumadDatabase[K][number]
  ): Promise<LumadDatabase[K][number]> {
    return request<LumadDatabase[K][number]>(`/api/${collection}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateItem<K extends CollectionName>(
    collection: K,
    id: string,
    payload: Partial<LumadDatabase[K][number]>
  ): Promise<LumadDatabase[K][number]> {
    return request<LumadDatabase[K][number]>(`/api/${collection}/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  deleteItem(collection: CollectionName, id: string): Promise<{ deletedId: string; cascaded: number }> {
    return request<{ deletedId: string; cascaded: number }>(
      `/api/${collection}/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
  },
};
