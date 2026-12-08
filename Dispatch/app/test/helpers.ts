import { Engine } from '../src/core/engine';
import { MemoryPersistence, Store } from '../src/core/store';
import { MockProvider, MockServer } from '../src/core/providers/mock';
import { seedMailbox } from '../src/core/fixtures';
import type { Account } from '../src/core/model';

let n = 0;
export async function setup(opts: { multiLabel?: boolean; count?: number; persistence?: MemoryPersistence } = {}) {
  const server = new MockServer('acc1', 'me@example.com', !!opts.multiLabel);
  seedMailbox(server, opts.count ?? 60, 3);
  const db = opts.persistence ?? new MemoryPersistence();
  const store = new Store(db);
  await store.load();
  const engine = new Engine(store, () => new MockProvider(server, 20), { id: () => `id${++n}` });
  const account: Account = { id: 'acc1', provider: 'mock', email: 'me@example.com', displayName: 'Test', color: '#000', status: 'ok' };
  return { server, db, store, engine, account };
}
export const flush = () => new Promise(r => setTimeout(r, 0));
