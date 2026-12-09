import { z } from 'zod';

export const registerTokenSchema = z.object({
  fcm_token: z.string().min(1, 'FCM token is required'),
  platform: z.enum(['ANDROID', 'IOS', 'WEB'] as const, {
    message: 'Platform must be ANDROID, IOS, or WEB',
  }),
  device_id: z.string().trim().min(1, 'Device ID is required'),
});

export const unregisterTokenSchema = z.object({
  device_id: z.string().trim().min(1, 'Device ID is required'),
  fcm_token: z.string().min(1, 'FCM token is required').optional(),
});

export type RegisterTokenDTO = z.infer<typeof registerTokenSchema>;
export type UnregisterTokenDTO = z.infer<typeof unregisterTokenSchema>;
