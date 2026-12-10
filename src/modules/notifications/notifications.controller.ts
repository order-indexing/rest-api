import { NextFunction, Response } from 'express';
import { AuthRequest } from '../../middlewares/auth.middleware';
import * as notificationsService from './notifications.service';
import { registerTokenSchema, unregisterTokenSchema } from './notifications.schema';

export const registerToken = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({ error: 'Unauthorized: Missing user information' });
    }

    const parsed = registerTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation Error', details: parsed.error.issues });
    }

    const token = await notificationsService.registerToken(req.user.id, parsed.data);
    return res.status(200).json({ message: 'Device token registered successfully', data: token });
  } catch (error) {
    return next(error);
  }
};

export const unregisterToken = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({ error: 'Unauthorized: Missing user information' });
    }

    const parsed = unregisterTokenSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Validation Error', details: parsed.error.issues });
    }

    await notificationsService.unregisterToken(req.user.id, parsed.data.device_id);
    return res.status(200).json({ message: 'Device token unregistered successfully' });
  } catch (error) {
    return next(error);
  }
};
