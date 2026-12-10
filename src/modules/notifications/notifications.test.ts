import { describe, it, expect, vi, beforeEach, Mock } from 'vitest';
import * as notificationsService from './notifications.service';
import { supabase } from '../../config/supabase';
import { registerTokenSchema, unregisterTokenSchema } from './notifications.schema';
import { ZodError } from 'zod';

// Mock supabase client
vi.mock('../../config/supabase', () => {
  const selectMock = vi.fn().mockReturnThis();
  const singleMock = vi.fn().mockResolvedValue({ data: {}, error: null });
  const inMock = vi.fn().mockReturnThis();
  const eqMock = vi.fn().mockReturnThis();
  const updateMock = vi.fn().mockReturnThis();
  const insertMock = vi.fn().mockReturnThis();
  const upsertMock = vi.fn().mockReturnThis();
  const deleteMock = vi.fn().mockReturnThis();
  const neqMock = vi.fn().mockReturnThis();

  return {
    supabase: {
      from: vi.fn().mockReturnValue({
        select: selectMock,
        single: singleMock,
        in: inMock,
        eq: eqMock,
        neq: neqMock,
        delete: deleteMock,
        update: updateMock,
        insert: insertMock,
        upsert: upsertMock,
      }),
    },
  };
});

// Mock firebase admin
vi.mock('firebase-admin/app', () => ({
  getApps: vi.fn().mockReturnValue([{}]),
}));

vi.mock('firebase-admin/messaging', () => ({
  getMessaging: vi.fn().mockReturnValue({
    sendEachForMulticast: vi.fn().mockResolvedValue({
      successCount: 1,
      failureCount: 0,
      responses: [{ success: true }],
    }),
  }),
}));

describe('Notifications Module', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Validation', () => {
    it('should reject whitespace-only device_id and test fallback logic', () => {
      const payload = { fcm_token: 'token', platform: 'WEB', device_id: '   ' };
      expect(() => registerTokenSchema.parse(payload)).toThrowError(ZodError);

      const unregisterPayloadEmptyDeviceId = { device_id: '   ' };
      expect(() => unregisterTokenSchema.parse(unregisterPayloadEmptyDeviceId)).toThrowError(
        ZodError,
      );

      const unregisterPayloadValidFcmToken = { fcm_token: 'valid-token' };
      expect(() => unregisterTokenSchema.parse(unregisterPayloadValidFcmToken)).toThrowError(
        ZodError,
      );
    });

    it('should accept valid device_id and trim it', () => {
      const payload = { fcm_token: 'token', platform: 'WEB', device_id: ' device-A ' };
      const parsed = registerTokenSchema.parse(payload);
      expect(parsed.device_id).toBe('device-A');
    });

    it('should NOT allow missing device_id', () => {
      const payload = { fcm_token: 'token', platform: 'WEB' };
      expect(() => registerTokenSchema.parse(payload)).toThrowError(ZodError);
    });
  });

  describe('Service: registerToken', () => {
    it('Test 1 - First Token Registration', async () => {
      const mockReturn = {
        id: 'uuid-1',
        user_id: 'user-A',
        device_id: 'device-A',
        fcm_token: 'token-A',
        platform: 'WEB',
        is_active: true,
      };
      const upsertMock = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({ data: mockReturn, error: null }),
        }),
      });
      const neqMock = vi.fn().mockResolvedValue({ error: null });
      const eqMock = vi.fn().mockReturnValue({ neq: neqMock });
      const deleteMock = vi.fn().mockReturnValue({ eq: eqMock });

      (supabase.from as Mock).mockReturnValue({
        delete: deleteMock,
        upsert: upsertMock,
      });

      const result = await notificationsService.registerToken('user-A', {
        fcm_token: 'token-A',
        platform: 'WEB',
        device_id: 'device-A',
      });

      expect(supabase.from).toHaveBeenCalledWith('device_tokens');
      expect(upsertMock).toHaveBeenCalledWith(
        expect.objectContaining({
          user_id: 'user-A',
          device_id: 'device-A',
          fcm_token: 'token-A',
          platform: 'WEB',
          is_active: true,
        }),
        { onConflict: 'user_id,device_id' },
      );
      expect(result).toEqual(mockReturn);
    });

    it('Test 2 - Same Device Token Refresh', async () => {
      const mockReturn = {
        id: 'uuid-1',
        user_id: 'user-A',
        device_id: 'device-A',
        fcm_token: 'token-B',
        platform: 'WEB',
        is_active: true,
      };
      const upsertMock = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({ data: mockReturn, error: null }),
        }),
      });
      const neqMock = vi.fn().mockResolvedValue({ error: null });
      const eqMock = vi.fn().mockReturnValue({ neq: neqMock });
      const deleteMock = vi.fn().mockReturnValue({ eq: eqMock });

      (supabase.from as Mock).mockReturnValue({
        delete: deleteMock,
        upsert: upsertMock,
      });

      const result = await notificationsService.registerToken('user-A', {
        fcm_token: 'token-B',
        platform: 'WEB',
        device_id: 'device-A',
      });

      expect(upsertMock).toHaveBeenCalledWith(
        expect.objectContaining({
          fcm_token: 'token-B', // new token
          user_id: 'user-A',
          device_id: 'device-A',
          is_active: true,
        }),
        { onConflict: 'user_id,device_id' },
      );
      expect(result.fcm_token).toBe('token-B');
    });

    it('Test 8 - Concurrent Registration (Simulated)', async () => {
      // Since true database concurrency integration test is impractical due to lack of a local Supabase emulator,
      // we verify that the atomic upsert method is called, which relies on the DB constraint to guarantee atomicity.
      const upsertMock = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({
            data: { id: 'uuid-1', user_id: 'user-A', device_id: 'device-A' },
            error: null,
          }),
        }),
      });
      const neqMock = vi.fn().mockResolvedValue({ error: null });
      const eqMock = vi.fn().mockReturnValue({ neq: neqMock });
      const deleteMock = vi.fn().mockReturnValue({ eq: eqMock });

      (supabase.from as Mock).mockReturnValue({
        delete: deleteMock,
        upsert: upsertMock,
      });

      const payload = { fcm_token: 'token-C', platform: 'WEB' as const, device_id: 'device-A' };

      const req1 = notificationsService.registerToken('user-A', payload);
      const req2 = notificationsService.registerToken('user-A', payload);

      await Promise.all([req1, req2]);

      expect(upsertMock).toHaveBeenCalledTimes(2);
      expect(upsertMock).toHaveBeenCalledWith(
        expect.objectContaining({ user_id: 'user-A', device_id: 'device-A' }),
        { onConflict: 'user_id,device_id' },
      );
    });

    it('Test 6 - Same Device, Different User', async () => {
      const mockReturn = {
        id: 'uuid-2',
        user_id: 'user-B',
        device_id: 'device-A',
        fcm_token: 'token-A',
        platform: 'WEB',
        is_active: true,
      };
      const upsertMock = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({ data: mockReturn, error: null }),
        }),
      });

      const neqMockToken = vi.fn().mockResolvedValue({ error: null });
      const eqMockToken = vi.fn().mockReturnValue({ neq: neqMockToken });

      const neqMockDevice = vi.fn().mockResolvedValue({ error: null });
      const eqMockDevice = vi.fn().mockReturnValue({ neq: neqMockDevice });

      const deleteMock = vi
        .fn()
        .mockReturnValueOnce({ eq: eqMockToken })
        .mockReturnValueOnce({ eq: eqMockDevice });

      (supabase.from as Mock).mockReturnValue({ delete: deleteMock, upsert: upsertMock });

      await notificationsService.registerToken('user-B', {
        fcm_token: 'token-A',
        platform: 'WEB',
        device_id: 'device-A',
      });

      // Verifies cleanup logic ran
      expect(deleteMock).toHaveBeenCalledTimes(2);
      expect(eqMockToken).toHaveBeenCalledWith('fcm_token', 'token-A');
      expect(neqMockToken).toHaveBeenCalledWith('device_id', 'device-A');

      expect(eqMockDevice).toHaveBeenCalledWith('device_id', 'device-A');
      expect(neqMockDevice).toHaveBeenCalledWith('user_id', 'user-B');
    });

    it('Test 3 - Multiple Devices', async () => {
      const mockReturn = {
        id: 'uuid-3',
        user_id: 'user-A',
        device_id: 'device-B',
        fcm_token: 'token-C',
        platform: 'WEB',
        is_active: true,
      };
      const upsertMock = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({ data: mockReturn, error: null }),
        }),
      });
      const neqMock = vi.fn().mockResolvedValue({ error: null });
      const eqMock = vi.fn().mockReturnValue({ neq: neqMock });
      const deleteMock = vi.fn().mockReturnValue({ eq: eqMock });
      (supabase.from as Mock).mockReturnValue({ delete: deleteMock, upsert: upsertMock });

      const result = await notificationsService.registerToken('user-A', {
        fcm_token: 'token-C',
        platform: 'WEB',
        device_id: 'device-B',
      });
      expect(result.device_id).toBe('device-B');
      expect(upsertMock).toHaveBeenCalledWith(
        expect.objectContaining({ user_id: 'user-A', device_id: 'device-B' }),
        { onConflict: 'user_id,device_id' },
      );
    });

    it('Test 5 - Re-login After Logout', async () => {
      const mockReturn = {
        id: 'uuid-1',
        user_id: 'user-A',
        device_id: 'device-A',
        fcm_token: 'token-D',
        platform: 'WEB',
        is_active: true,
      };
      const upsertMock = vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          single: vi.fn().mockResolvedValue({ data: mockReturn, error: null }),
        }),
      });
      const neqMock = vi.fn().mockResolvedValue({ error: null });
      const eqMock = vi.fn().mockReturnValue({ neq: neqMock });
      const deleteMock = vi.fn().mockReturnValue({ eq: eqMock });
      (supabase.from as Mock).mockReturnValue({ delete: deleteMock, upsert: upsertMock });

      const result = await notificationsService.registerToken('user-A', {
        fcm_token: 'token-D',
        platform: 'WEB',
        device_id: 'device-A',
      });
      expect(result.is_active).toBe(true);
      expect(upsertMock).toHaveBeenCalledWith(
        expect.objectContaining({ user_id: 'user-A', device_id: 'device-A', is_active: true }),
        { onConflict: 'user_id,device_id' },
      );
    });
  });

  describe('Service: unregisterToken', () => {
    it('Test 4 - Device-Specific Logout', async () => {
      const eqMockDevice = vi.fn().mockResolvedValue({ data: null, error: null });
      const eqMockUser = vi.fn().mockReturnValue({ eq: eqMockDevice });
      const updateMock = vi.fn().mockReturnValue({ eq: eqMockUser });
      (supabase.from as Mock).mockReturnValue({ update: updateMock });

      await notificationsService.unregisterToken('user-A', 'device-A');

      expect(supabase.from).toHaveBeenCalledWith('device_tokens');
      expect(updateMock).toHaveBeenCalledWith(expect.objectContaining({ is_active: false }));
      expect(eqMockUser).toHaveBeenCalledWith('user_id', 'user-A');
      expect(eqMockDevice).toHaveBeenCalledWith('device_id', 'device-A');
    });

    it('Test 6 - Cross-User Isolation (Logout scoping)', async () => {
      const eqMockDevice = vi.fn().mockResolvedValue({ data: null, error: null });
      const eqMockUser = vi.fn().mockReturnValue({ eq: eqMockDevice });
      const updateMock = vi.fn().mockReturnValue({ eq: eqMockUser });
      (supabase.from as Mock).mockReturnValue({ update: updateMock });

      await notificationsService.unregisterToken('user-A', 'device-A');

      // Ensure that user_id is passed, preventing accidental logout of user-B's device-A
      expect(eqMockUser).toHaveBeenCalledWith('user_id', 'user-A');
      expect(eqMockUser).not.toHaveBeenCalledWith('user_id', 'user-B');
    });
  });

  describe('Service: sendNotificationToUsers & sendNotificationToRole', () => {
    it('should dispatch notifications only to users matching counterType and counterId', async () => {
      const usersPayload = [
        {
          id: 'checker-wh',
          counters: [{ counter_id: 'wh-1', counter: { type: 'WAREHOUSE' } }],
        },
        {
          id: 'checker-pdc',
          counters: [{ counter_id: 'pdc-1', counter: { type: 'PDC' } }],
        },
      ];

      const eqRole = vi.fn().mockResolvedValue({ data: usersPayload, error: null });
      const isDeleted = vi.fn().mockReturnValue({ eq: eqRole });
      const eqActive = vi.fn().mockReturnValue({ is: isDeleted });
      const usersSelect = vi.fn().mockReturnValue({ eq: eqActive });

      const eqTokenActive = vi.fn().mockResolvedValue({
        data: [{ fcm_token: 'fcm-wh-1' }],
        error: null,
      });
      const eqTokenUser = vi.fn().mockReturnValue({ eq: eqTokenActive });
      const tokensSelect = vi.fn().mockReturnValue({ eq: eqTokenUser });

      (supabase.from as Mock).mockImplementation((table: string) => {
        if (table === 'users') return { select: usersSelect };
        if (table === 'device_tokens') return { select: tokensSelect };
        return {};
      });

      await notificationsService.sendNotificationToRole(
        'CHECKER',
        'Order siap cek',
        'Order ORD-1 siap diverifikasi',
        { order_id: 'ord-1' },
        { counterType: 'WAREHOUSE' },
      );

      expect(eqTokenUser).toHaveBeenCalledTimes(1);
      expect(eqTokenUser).toHaveBeenCalledWith('user_id', 'checker-wh');
    });

    it('should not throw when sendNotificationToUsers receives empty list', async () => {
      await expect(
        notificationsService.sendNotificationToUsers([], 'Title', 'Body'),
      ).resolves.toBeUndefined();
    });
  });
});
