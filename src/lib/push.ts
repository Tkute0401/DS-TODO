import { setVapidDetails, sendNotification } from 'web-push';
import type { PushSubscriptionRecord } from '@/types';

export interface WebPushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

let vapidConfigured = false;

function ensureVapidConfigured(): boolean {
  if (vapidConfigured) return true;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@digitalsupremacy.in';

  if (!publicKey || !privateKey) return false;
  setVapidDetails(subject, publicKey, privateKey);
  vapidConfigured = true;
  return true;
}

export function isWebPushConfigured(): boolean {
  return ensureVapidConfigured();
}

export async function dispatchWebPush(
  subscriptions: PushSubscriptionRecord[],
  payload: WebPushPayload,
  onExpired: (endpoint: string) => Promise<unknown>
): Promise<void> {
  if (!subscriptions.length || !ensureVapidConfigured()) return;

  const encoded = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url || '/',
    tag: payload.tag,
  });

  await Promise.allSettled(
    subscriptions.map(async (sub) => {
      try {
        await sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          encoded
        );
      } catch (err: unknown) {
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await onExpired(sub.endpoint).catch(() => {});
        }
      }
    })
  );
}
