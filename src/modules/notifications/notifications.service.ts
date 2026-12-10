import { supabase } from '../../config/supabase';
import { getApps } from 'firebase-admin/app';
import { getMessaging, MulticastMessage, SendResponse } from 'firebase-admin/messaging';
import { RegisterTokenDTO } from './notifications.schema';
import { DeviceToken } from './notifications.interface';

export const registerToken = async (userId: string, payload: RegisterTokenDTO) => {
  const actualDeviceId = payload.device_id;

  await supabase
    .from('device_tokens')
    .delete()
    .eq('fcm_token', payload.fcm_token)
    .neq('device_id', actualDeviceId);

  await supabase
    .from('device_tokens')
    .delete()
    .eq('device_id', actualDeviceId)
    .neq('user_id', userId);

  const { data: token, error } = await supabase
    .from('device_tokens')
    .upsert(
      {
        user_id: userId,
        device_id: actualDeviceId,
        fcm_token: payload.fcm_token,
        platform: payload.platform,
        is_active: true,
        last_used_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        onConflict: 'user_id,device_id',
      },
    )
    .select()
    .single();

  if (error) {
    throw new Error(`Failed to upsert device token: ${error.message}`);
  }

  return token as DeviceToken;
};

export const unregisterToken = async (userId: string, deviceId: string) => {
  const { error } = await supabase
    .from('device_tokens')
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('device_id', deviceId);

  if (error) {
    throw new Error(`Failed to unregister device token: ${error.message}`);
  }
};

export const sendNotification = async (
  userId: string,
  title: string,
  body: string,
  dataPayload?: Record<string, string>,
) => {
  const { data: tokens, error } = await supabase
    .from('device_tokens')
    .select('fcm_token')
    .eq('user_id', userId)
    .eq('is_active', true);

  if (error) {
    throw new Error(`Failed to fetch active tokens: ${error.message}`);
  }

  if (!tokens || tokens.length === 0) {
    return { successCount: 0, failureCount: 0, staleTokensRemoved: 0 };
  }

  const fcmTokens = tokens.map((t) => t.fcm_token);

  if (!getApps().length) {
    throw new Error('Firebase Admin SDK is not initialized');
  }

  const CHUNK_SIZE = 500;
  const tokenChunks: string[][] = [];
  for (let i = 0; i < fcmTokens.length; i += CHUNK_SIZE) {
    tokenChunks.push(fcmTokens.slice(i, i + CHUNK_SIZE));
  }

  let successCount = 0;
  let failureCount = 0;
  let staleTokensRemoved = 0;
  const tokensToRemove: string[] = [];

  const sendPromises = tokenChunks.map(async (chunk) => {
    const message: MulticastMessage = {
      notification: { title, body },
      data: dataPayload,
      tokens: chunk,
    };

    try {
      const response = await getMessaging().sendEachForMulticast(message);
      successCount += response.successCount;
      failureCount += response.failureCount;

      response.responses.forEach((resp: SendResponse, idx: number) => {
        if (!resp.success && resp.error) {
          const errorCode = resp.error.code;
          if (
            errorCode === 'messaging/invalid-registration-token' ||
            errorCode === 'messaging/registration-token-not-registered'
          ) {
            tokensToRemove.push(chunk[idx]);
          }
        }
      });
    } catch (err: unknown) {
      // eslint-disable-next-line no-console
      console.error('Failed to send FCM message chunk:', err);
      failureCount += chunk.length;
    }
  });

  await Promise.all(sendPromises);

  if (tokensToRemove.length > 0) {
    const { error: deleteError } = await supabase
      .from('device_tokens')
      .update({ is_active: false, updated_at: new Date().toISOString() })
      .in('fcm_token', tokensToRemove)
      .eq('user_id', userId);

    if (deleteError) {
      // eslint-disable-next-line no-console
      console.error(`Failed to cleanup stale tokens for user ${userId}:`, deleteError.message);
    } else {
      staleTokensRemoved = tokensToRemove.length;
    }
  }

  return { successCount, failureCount, staleTokensRemoved };
};

export async function sendNotificationToUsers(
  userIds: string[],
  title: string,
  body: string,
  dataPayload?: Record<string, string>,
): Promise<void> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;

  await Promise.allSettled(uniqueIds.map((uid) => sendNotification(uid, title, body, dataPayload)));
}

export async function sendNotificationToRole(
  roleCode: string,
  title: string,
  body: string,
  dataPayload?: Record<string, string>,
  options?: { counterId?: string; counterType?: 'WAREHOUSE' | 'PDC' },
): Promise<void> {
  try {
    if (!getApps().length) return;

    const { data: users, error } = await supabase
      .from('users')
      .select(
        `
        id,
        role:roles!inner(code),
        counters:user_counters(counter_id, counter:counters(type))
      `,
      )
      .eq('is_active', true)
      .is('deleted_at', null)
      .eq('role.code', roleCode);

    if (error || !users || users.length === 0) return;

    type RoleUserRow = {
      id: string;
      counters?: Array<{
        counter_id: string;
        counter?: { type?: string } | { type?: string }[] | null;
      }>;
    };

    const targetIds = (users as unknown as RoleUserRow[])
      .filter((u) => {
        if (!options?.counterId && !options?.counterType) return true;
        const userCounters = u.counters || [];
        return userCounters.some((uc) => {
          const cObj = Array.isArray(uc.counter) ? uc.counter[0] : uc.counter;
          const matchId = options.counterId ? uc.counter_id === options.counterId : true;
          const matchType = options.counterType ? cObj?.type === options.counterType : true;
          return matchId && matchType;
        });
      })
      .map((u) => u.id);

    await sendNotificationToUsers(targetIds, title, body, dataPayload);
  } catch (err) {
    // Non-blocking: kegagalan FCM tidak boleh menggagalkan transaksi bisnis
    // eslint-disable-next-line no-console
    console.error(`Failed to dispatch notification to role ${roleCode}:`, err);
  }
}
