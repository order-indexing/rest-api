import { z } from 'zod';

export const tripStatusEnum = z.enum(['PLANNED', 'ONGOING', 'COMPLETED', 'CANCELLED']);

export const createTripSchema = z.object({
  driver_id: z.string().uuid('driver_id wajib berupa UUID valid'),
  fleet_vehicle_id: z.string().uuid('fleet_vehicle_id wajib berupa UUID valid'),
  trip_date: z.string().trim().min(1, 'trip_date wajib diisi'),
  estimated_departure: z.string().trim().nullable().optional(),
  stops: z
    .array(
      z.object({
        location_id: z.string().uuid('location_id tidak valid'),
        sequence_number: z.number().int().positive('sequence_number harus > 0'),
      }),
    )
    .min(1, 'Minimal 1 stop tujuan harus diisi'),
});

export const tripFilterSchema = z.object({
  trip_date: z.string().trim().optional(),
  driver_id: z.string().uuid('driver_id tidak valid').optional(),
  status: tripStatusEnum.optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const assignOrderToStopSchema = z.object({
  order_id: z.string().uuid('order_id wajib berupa UUID valid'),
});

export const pickupBoxReturnsBatchSchema = z.object({
  order_box_return_ids: z
    .array(z.string().uuid('order_box_return_id tidak valid'))
    .min(1, 'Minimal 1 order_box_return_id harus disertakan'),
});

export const assignMaterialReturnsBatchSchema = z.object({
  material_return_ids: z
    .array(z.string().uuid('material_return_id tidak valid'))
    .min(1, 'Minimal 1 material_return_id harus disertakan'),
});

export type CreateTripDTO = z.infer<typeof createTripSchema>;
export type TripFilterDTO = z.infer<typeof tripFilterSchema>;
export type AssignOrderToStopDTO = z.infer<typeof assignOrderToStopSchema>;
export type PickupBoxReturnsBatchDTO = z.infer<typeof pickupBoxReturnsBatchSchema>;
export type AssignMaterialReturnsBatchDTO = z.infer<typeof assignMaterialReturnsBatchSchema>;
