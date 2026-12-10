import { del, get, set } from 'idb-keyval';
import type { EventVerdictValue } from '../types/events';
import { ApiError, getStoredToken, NetworkOfflineError } from './apiClient';
import {
  getCurrentSessionUserId,
  patchEvent,
  postEventAttachment,
  postEventVerdict,
} from './eventsService';

const OUTBOX_KEY = 'vd_offline_outbox';
const DROPPED_KEY = 'vd_offline_dropped';

export type OutboxItemKind = 'VERIFYING' | 'VERDICT' | 'ATTACHMENT';

export interface OutboxBaseItem {
  clientId: string;
  userId: string;
  eventId: string;
  offlineCreatedAt: string;
  seq: number;
}

export interface OutboxVerifyingItem extends OutboxBaseItem {
  kind: 'VERIFYING';
}

export interface OutboxVerdictItem extends OutboxBaseItem {
  kind: 'VERDICT';
  verdict: EventVerdictValue;
  note: string;
}

export interface OutboxAttachmentItem extends OutboxBaseItem {
  kind: 'ATTACHMENT';
  attachmentKind: 'PHOTO' | 'VOICE';
  mime: string;
  dataBase64: string;
  durationSeconds: number | null;
  verdictClientId: string | null;
}

export type OutboxItem = OutboxVerifyingItem | OutboxVerdictItem | OutboxAttachmentItem;

export interface DroppedOutboxNotice {
  clientId: string;
  eventId: string;
  kind: OutboxItemKind;
  reason: string;
  at: string;
}

export interface OutboxSnapshot {
  items: OutboxItem[];
  dropped: DroppedOutboxNotice[];
  flushing: boolean;
}

const KIND_ORDER: Record<OutboxItemKind, number> = {
  VERIFYING: 0,
  VERDICT: 1,
  ATTACHMENT: 2,
};

let seqCounter = Date.now();
let flushing = false;
let initialized = false;
let cachedItems: OutboxItem[] = [];
let cachedDropped: DroppedOutboxNotice[] = [];
const listeners = new Set<(snap: OutboxSnapshot) => void>();

function notify(): void {
  const snap: OutboxSnapshot = {
    items: [...cachedItems],
    dropped: [...cachedDropped],
    flushing,
  };
  listeners.forEach((cb) => cb(snap));
}

async function loadState(): Promise<void> {
  try {
    const [items, dropped] = await Promise.all([
      get<OutboxItem[]>(OUTBOX_KEY),
      get<DroppedOutboxNotice[]>(DROPPED_KEY),
    ]);
    cachedItems = Array.isArray(items) ? items : [];
    cachedDropped = Array.isArray(dropped) ? dropped : [];
  } catch {
    cachedItems = [];
    cachedDropped = [];
  }
  notify();
}

async function saveItems(items: OutboxItem[]): Promise<void> {
  cachedItems = [...items].sort((a, b) => {
    const seqDiff = a.seq - b.seq;
    if (seqDiff !== 0) return seqDiff;
    return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
  });
  await set(OUTBOX_KEY, cachedItems);
  notify();
}

async function saveDropped(dropped: DroppedOutboxNotice[]): Promise<void> {
  cachedDropped = dropped.slice(-10);
  await set(DROPPED_KEY, cachedDropped);
  notify();
}

export function subscribeOutbox(cb: (snap: OutboxSnapshot) => void): () => void {
  listeners.add(cb);
  cb({
    items: [...cachedItems],
    dropped: [...cachedDropped],
    flushing,
  });
  return () => {
    listeners.delete(cb);
  };
}

export async function dismissDroppedNotice(clientId: string): Promise<void> {
  await saveDropped(cachedDropped.filter((d) => d.clientId !== clientId));
}

export async function clearDroppedNotices(): Promise<void> {
  cachedDropped = [];
  try {
    await del(DROPPED_KEY);
  } catch {
    // ignore storage errors
  }
  notify();
}

export async function enqueueVerifying(eventId: string): Promise<OutboxVerifyingItem> {
  const userId = getCurrentSessionUserId();
  if (!userId) throw new Error('Sign in required to queue offline actions.');
  await loadState();
  const item: OutboxVerifyingItem = {
    clientId: crypto.randomUUID(),
    userId,
    kind: 'VERIFYING',
    eventId,
    offlineCreatedAt: new Date().toISOString(),
    seq: ++seqCounter,
  };
  await saveItems([...cachedItems, item]);
  void flushOutbox();
  return item;
}

export async function enqueueVerdict(
  eventId: string,
  verdict: EventVerdictValue,
  note: string,
  clientId?: string
): Promise<OutboxVerdictItem> {
  const userId = getCurrentSessionUserId();
  if (!userId) throw new Error('Sign in required to queue offline actions.');
  await loadState();
  const cid = clientId ?? crypto.randomUUID();
  const existing = cachedItems.find((i) => i.clientId === cid && i.userId === userId);
  if (existing && existing.kind === 'VERDICT') {
    void flushOutbox();
    return existing;
  }
  const item: OutboxVerdictItem = {
    clientId: cid,
    userId,
    kind: 'VERDICT',
    eventId,
    verdict,
    note,
    offlineCreatedAt: new Date().toISOString(),
    seq: ++seqCounter,
  };
  await saveItems([...cachedItems, item]);
  void flushOutbox();
  return item;
}

export async function enqueueAttachment(params: {
  eventId: string;
  attachmentKind: 'PHOTO' | 'VOICE';
  mime: string;
  dataBase64: string;
  durationSeconds?: number | null;
  verdictClientId?: string | null;
  clientId?: string;
}): Promise<OutboxAttachmentItem> {
  const userId = getCurrentSessionUserId();
  if (!userId) throw new Error('Sign in required to queue offline actions.');
  await loadState();
  const cid = params.clientId ?? crypto.randomUUID();
  const item: OutboxAttachmentItem = {
    clientId: cid,
    userId,
    kind: 'ATTACHMENT',
    eventId: params.eventId,
    attachmentKind: params.attachmentKind,
    mime: params.mime,
    dataBase64: params.dataBase64,
    durationSeconds: params.durationSeconds ?? null,
    verdictClientId: params.verdictClientId ?? null,
    offlineCreatedAt: new Date().toISOString(),
    seq: ++seqCounter,
  };
  await saveItems([...cachedItems, item]);
  void flushOutbox();
  return item;
}

async function sendItem(item: OutboxItem): Promise<void> {
  if (item.kind === 'VERIFYING') {
    await patchEvent(item.eventId, { state: 'VERIFYING' });
    return;
  }
  if (item.kind === 'VERDICT') {
    await postEventVerdict(item.eventId, {
      verdict: item.verdict,
      note: item.note,
      clientId: item.clientId,
      offlineCreatedAt: item.offlineCreatedAt,
    });
    return;
  }
  await postEventAttachment(item.eventId, {
    kind: item.attachmentKind,
    mime: item.mime,
    dataBase64: item.dataBase64,
    durationSeconds: item.durationSeconds,
    clientId: item.clientId,
    offlineCreatedAt: item.offlineCreatedAt,
    verdictClientId: item.verdictClientId,
  });
}

export async function flushOutbox(): Promise<{ sent: number; remaining: number }> {
  if (flushing) return { sent: 0, remaining: cachedItems.length };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { sent: 0, remaining: cachedItems.length };
  }
  const currentUserId = getCurrentSessionUserId();
  if (!currentUserId || !getStoredToken()) {
    return { sent: 0, remaining: cachedItems.length };
  }

  flushing = true;
  notify();
  let sentCount = 0;

  try {
    await loadState();
    const queue = cachedItems
      .filter((item) => item.userId === currentUserId)
      .sort((a, b) => {
        const seqDiff = a.seq - b.seq;
        if (seqDiff !== 0) return seqDiff;
        return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
      });

    for (const item of queue) {
      try {
        await sendItem(item);
        sentCount += 1;
        await saveItems(cachedItems.filter((i) => i.clientId !== item.clientId));
      } catch (err) {
        if (err instanceof ApiError) {
          if (err.status === 404 || err.status === 409 || err.status === 422) {
            await saveItems(cachedItems.filter((i) => i.clientId !== item.clientId));
            await saveDropped([
              ...cachedDropped,
              {
                clientId: item.clientId,
                eventId: item.eventId,
                kind: item.kind,
                reason: err.detail || `HTTP ${err.status}`,
                at: new Date().toISOString(),
              },
            ]);
            continue;
          }
          if (err.status === 401 || err.status >= 500) {
            break;
          }
          // Other 4xx: drop with reason
          await saveItems(cachedItems.filter((i) => i.clientId !== item.clientId));
          await saveDropped([
            ...cachedDropped,
            {
              clientId: item.clientId,
              eventId: item.eventId,
              kind: item.kind,
              reason: err.detail || `HTTP ${err.status}`,
              at: new Date().toISOString(),
            },
          ]);
        } else if (err instanceof NetworkOfflineError) {
          break;
        } else {
          break;
        }
      }
    }
    return { sent: sentCount, remaining: cachedItems.length };
  } finally {
    flushing = false;
    notify();
  }
}

export function initOutboxSync(): () => void {
  if (initialized) return () => undefined;
  initialized = true;

  void loadState().then(() => {
    void flushOutbox();
  });

  const onOnline = () => {
    void flushOutbox();
  };
  window.addEventListener('online', onOnline);
  const intervalId = window.setInterval(() => {
    void flushOutbox();
  }, 60_000);

  return () => {
    window.removeEventListener('online', onOnline);
    window.clearInterval(intervalId);
    initialized = false;
  };
}
