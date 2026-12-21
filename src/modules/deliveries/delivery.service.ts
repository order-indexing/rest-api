import { supabase } from '../../config/supabase';
import { AppError, mapRpcError } from '../../middlewares/error.middleware';
import { buildPagination, parsePagination } from '../../utils/pagination';
import {
  sendNotification,
  sendNotificationToRole,
  sendNotificationToUsers,
} from '../notifications/notifications.service';
import { DeliveryTrip, TripStopBoxPickup } from './delivery.interface';
import {
  AssignMaterialReturnsBatchDTO,
  AssignOrderToStopDTO,
  CreateTripDTO,
  PickupBoxReturnsBatchDTO,
  TripFilterDTO,
} from './delivery.schema';

export interface DeliveryActor {
  userId: string;
  roleCode: string;
  scopedLocationIds?: string[];
  scopedCounterIds?: string[];
}

const TRIP_DETAIL_SELECT = `
  *,
  driver:users!delivery_trips_driver_id_fkey(id, full_name, email, phone_number),
  dispatcher:users!delivery_trips_dispatcher_id_fkey(id, full_name, email),
  fleet_vehicle:fleet_vehicles(id, plate_number, vehicle_type, capacity_description, is_active),
  trip_stops(
    id, trip_id, location_id, sequence_number, started_at, arrived_at, completed_at, cancelled_at, status, created_at, updated_at,
    location:delivery_locations(id, name, address),
    trip_stop_orders(
      id, trip_stop_id, order_id, deleted_at, created_at,
      order:orders(id, order_number, counter_id, status)
    ),
    trip_stop_box_pickups(
      id, trip_stop_id, order_box_return_id, is_picked_up, picked_up_at, deleted_at, created_at,
      order_box_return:order_box_returns(
        id, counter_id, container_box_id,
        container_box:container_boxes(id, box_code, status)
      )
    ),
    trip_stop_material_returns(
      id, trip_stop_id, material_return_id, deleted_at, created_at,
      material_return:material_returns(id, return_number, counter_id, status)
    )
  )
`;

function filterActiveStopJunctions(trip: DeliveryTrip, scopedCounterIds?: string[]): DeliveryTrip {
  if (!Array.isArray(trip.trip_stops)) return trip;

  const cleanedStops = [...trip.trip_stops]
    .sort((a, b) => a.sequence_number - b.sequence_number)
    .map((stop) => ({
      ...stop,
      trip_stop_orders: (stop.trip_stop_orders || []).filter((o) => {
        if (o.deleted_at) return false;
        if (scopedCounterIds !== undefined) {
          const orderObj = o.order as { counter_id?: string } | undefined;
          return Boolean(orderObj?.counter_id && scopedCounterIds.includes(orderObj.counter_id));
        }
        return true;
      }),
      trip_stop_box_pickups: (stop.trip_stop_box_pickups || []).filter((p) => {
        if (p.deleted_at) return false;
        if (scopedCounterIds !== undefined) {
          const retObj = p.order_box_return as { counter_id?: string } | undefined;
          return Boolean(retObj?.counter_id && scopedCounterIds.includes(retObj.counter_id));
        }
        return true;
      }),
      trip_stop_material_returns: (stop.trip_stop_material_returns || []).filter((m) => {
        if (m.deleted_at) return false;
        if (scopedCounterIds !== undefined) {
          const matObj = m.material_return as { counter_id?: string } | undefined;
          return Boolean(matObj?.counter_id && scopedCounterIds.includes(matObj.counter_id));
        }
        return true;
      }),
    }));

  return { ...trip, trip_stops: cleanedStops };
}

async function assertStopContext(stopId: string, actor?: DeliveryActor, requireOngoing = false) {
  const { data: stop, error } = await supabase
    .from('trip_stops')
    .select(
      'id, trip_id, location_id, sequence_number, started_at, arrived_at, completed_at, cancelled_at, status, location:delivery_locations(id, name), trip:delivery_trips(id, driver_id, status, deleted_at)',
    )
    .eq('id', stopId)
    .single();

  if (error || !stop) {
    throw new AppError(404, 'Trip Stop tidak ditemukan');
  }

  const tripRel = Array.isArray(stop.trip) ? stop.trip[0] : stop.trip;
  const trip = tripRel as {
    id: string;
    driver_id: string;
    status: string;
    deleted_at: string | null;
  } | null;

  if (!trip || trip.deleted_at) {
    throw new AppError(404, 'Delivery Trip untuk stop ini tidak ditemukan');
  }

  if (actor && actor.roleCode === 'DRIVER' && trip.driver_id !== actor.userId) {
    throw new AppError(403, 'Akses ditolak: Anda hanya dapat mengelola trip milik Anda sendiri');
  }

  if (
    actor?.scopedLocationIds !== undefined &&
    !actor.scopedLocationIds.includes(stop.location_id)
  ) {
    throw new AppError(403, 'Akses ditolak: Stop ini tidak berada di lokasi PDC Anda');
  }

  if (requireOngoing && stop.cancelled_at) {
    throw new AppError(400, 'Trip Stop ini sudah berstatus CANCELLED');
  }

  if (requireOngoing && trip.status !== 'ONGOING') {
    throw new AppError(
      400,
      `Aksi stop hanya diizinkan saat trip berstatus ONGOING (saat ini: ${trip.status})`,
    );
  }

  return { stop, trip };
}

export async function listActiveDrivers() {
  const { data, error } = await supabase
    .from('users')
    .select('id, full_name, email, phone_number, role:roles!inner(code)')
    .eq('role.code', 'DRIVER')
    .eq('is_active', true)
    .is('deleted_at', null)
    .order('full_name', { ascending: true });

  if (error) {
    throw new AppError(500, error.message);
  }

  return (data || []).map(({ id, full_name, email, phone_number }) => ({
    id,
    full_name,
    email,
    phone_number,
  }));
}

export async function createTrip(payload: CreateTripDTO, userId: string): Promise<DeliveryTrip> {
  const { data: driver, error: driverErr } = await supabase
    .from('users')
    .select('id, is_active, role:roles(code)')
    .eq('id', payload.driver_id)
    .is('deleted_at', null)
    .single();

  const driverRole = Array.isArray(driver?.role) ? driver?.role[0] : driver?.role;
  if (
    driverErr ||
    !driver ||
    !driver.is_active ||
    (driverRole as { code?: string })?.code !== 'DRIVER'
  ) {
    throw new AppError(400, 'driver_id bukan user DRIVER yang aktif');
  }

  const { data: vehicle, error: vehErr } = await supabase
    .from('fleet_vehicles')
    .select('id, is_active')
    .eq('id', payload.fleet_vehicle_id)
    .is('deleted_at', null)
    .single();

  if (vehErr || !vehicle || !vehicle.is_active) {
    throw new AppError(400, 'Armada tidak ditemukan atau sedang non-aktif');
  }

  const { data: trip, error: tripErr } = await supabase
    .from('delivery_trips')
    .insert({
      driver_id: payload.driver_id,
      dispatcher_id: userId,
      fleet_vehicle_id: payload.fleet_vehicle_id,
      trip_date: payload.trip_date,
      estimated_departure: payload.estimated_departure ?? null,
      status: 'PLANNED',
    })
    .select('id')
    .single();

  if (tripErr || !trip) {
    throw new AppError(400, tripErr?.message || 'Gagal membuat Delivery Trip');
  }

  const stopRows = payload.stops.map((s) => ({
    trip_id: trip.id,
    location_id: s.location_id,
    sequence_number: s.sequence_number,
  }));

  const { error: stopsErr } = await supabase.from('trip_stops').insert(stopRows);
  if (stopsErr) {
    await supabase.from('delivery_trips').delete().eq('id', trip.id);
    throw new AppError(400, stopsErr.message);
  }

  await Promise.allSettled([
    sendNotification(
      payload.driver_id,
      'Tugas Trip Pengiriman Baru',
      `Anda ditugaskan untuk Delivery Trip tanggal ${payload.trip_date}`,
      {
        type: 'TRIP_ASSIGNED',
        trip_id: trip.id,
        trip_date: payload.trip_date,
      },
    ),
  ]);

  return getTripById(trip.id);
}

export async function listTrips(filters: TripFilterDTO, actor?: DeliveryActor) {
  const { page, limit, from, to } = parsePagination(filters);

  let scopedTripIds: string[] | undefined;
  if (actor?.scopedLocationIds !== undefined) {
    if (actor.scopedLocationIds.length === 0) {
      return { items: [], pagination: buildPagination(0, page, limit) };
    }
    const { data: matchedStops, error: stopErr } = await supabase
      .from('trip_stops')
      .select('trip_id')
      .in('location_id', actor.scopedLocationIds);

    if (stopErr) {
      throw new AppError(500, stopErr.message);
    }

    scopedTripIds = Array.from(new Set((matchedStops || []).map((s) => s.trip_id)));
    if (scopedTripIds.length === 0) {
      return { items: [], pagination: buildPagination(0, page, limit) };
    }
  }

  let query = supabase
    .from('delivery_trips')
    .select(
      `*,
      driver:users!delivery_trips_driver_id_fkey(id, full_name, email, phone_number),
      dispatcher:users!delivery_trips_dispatcher_id_fkey(id, full_name, email),
      fleet_vehicle:fleet_vehicles(id, plate_number, vehicle_type, capacity_description, is_active)`,
      { count: 'exact' },
    )
    .is('deleted_at', null)
    .order('trip_date', { ascending: false })
    .order('created_at', { ascending: false })
    .range(from, to);

  if (scopedTripIds !== undefined) {
    query = query.in('id', scopedTripIds);
  }

  if (actor?.roleCode === 'DRIVER') {
    query = query.eq('driver_id', actor.userId);
  } else if (filters.driver_id) {
    query = query.eq('driver_id', filters.driver_id);
  }

  if (filters.trip_date) {
    query = query.eq('trip_date', filters.trip_date);
  }
  if (filters.status) {
    query = query.eq('status', filters.status);
  }

  const { data, error, count } = await query;
  if (error) {
    throw new AppError(500, error.message);
  }

  return {
    items: (data as DeliveryTrip[]) || [],
    pagination: buildPagination(count ?? 0, page, limit),
  };
}

export async function getTripById(id: string, actor?: DeliveryActor): Promise<DeliveryTrip> {
  const { data, error } = await supabase
    .from('delivery_trips')
    .select(TRIP_DETAIL_SELECT)
    .eq('id', id)
    .is('deleted_at', null)
    .single();

  if (error || !data) {
    throw new AppError(404, 'Delivery Trip tidak ditemukan');
  }

  const trip = data as DeliveryTrip;
  if (actor?.roleCode === 'DRIVER' && trip.driver_id !== actor.userId) {
    throw new AppError(403, 'Akses ditolak: Anda hanya dapat melihat trip milik Anda sendiri');
  }

  if (actor?.scopedLocationIds !== undefined) {
    const visitsScopedLocation = (trip.trip_stops || []).some((s) =>
      actor.scopedLocationIds!.includes(s.location_id),
    );
    if (!visitsScopedLocation) {
      throw new AppError(403, 'Akses ditolak: Trip ini tidak mengunjungi lokasi PDC Anda');
    }
  }

  return filterActiveStopJunctions(trip, actor?.scopedCounterIds);
}

export async function startTrip(id: string, actor: DeliveryActor): Promise<DeliveryTrip> {
  await getTripById(id, actor);

  const { error: rpcErr } = await supabase.rpc('fn_start_delivery_trip', {
    p_trip_id: id,
    p_user_id: actor.userId,
  });

  if (rpcErr) {
    throw mapRpcError(rpcErr, 'Gagal memulai Delivery Trip');
  }

  const updated = await getTripById(id);

  // Notify PDC_STAFF and CHECKER at each target PDC in this trip in parallel (#9)
  const notifiedTargets = new Set<string>();
  const fcmTasks: Array<Promise<void>> = [];
  for (const stop of updated.trip_stops || []) {
    for (const stopOrder of stop.trip_stop_orders || []) {
      const orderInfo = stopOrder.order;
      if (!orderInfo) continue;
      const key = `${orderInfo.counter_id}:${orderInfo.id}`;
      if (notifiedTargets.has(key)) continue;
      notifiedTargets.add(key);

      fcmTasks.push(
        sendNotificationToRole(
          'PDC_STAFF',
          'Pengiriman Order Sedang Dalam Perjalanan',
          `Order ${orderInfo.order_number} sedang dikirim menuju counter Anda`,
          {
            type: 'TRIP_STARTED',
            trip_id: updated.id,
            order_id: orderInfo.id,
            counter_id: orderInfo.counter_id,
          },
          { counterId: orderInfo.counter_id },
        ),
        sendNotificationToRole(
          'CHECKER',
          'Order Menuju PDC Anda',
          `Order ${orderInfo.order_number} sedang dalam pengiriman dan menunggu pengecekan`,
          {
            type: 'TRIP_STARTED',
            trip_id: updated.id,
            order_id: orderInfo.id,
            counter_id: orderInfo.counter_id,
          },
          { counterId: orderInfo.counter_id },
        ),
      );
    }
  }
  await Promise.allSettled(fcmTasks);

  return updated;
}

export async function cancelTrip(id: string, userId: string): Promise<DeliveryTrip> {
  const { error } = await supabase.rpc('fn_cancel_delivery_trip', {
    p_trip_id: id,
    p_user_id: userId,
  });

  if (error) {
    throw mapRpcError(error, 'Gagal membatalkan Delivery Trip');
  }

  return getTripById(id);
}

export async function assignOrderToStop(
  stopId: string,
  payload: AssignOrderToStopDTO,
  userId: string,
) {
  const { trip } = await assertStopContext(stopId);

  const { data: order, error: orderErr } = await supabase
    .from('orders')
    .select('id, order_number')
    .eq('id', payload.order_id)
    .is('deleted_at', null)
    .single();

  if (orderErr || !order) {
    throw new AppError(404, 'Order tidak ditemukan');
  }

  const { data: assigned, error: rpcErr } = await supabase.rpc('fn_assign_order_to_stop', {
    p_stop_id: stopId,
    p_order_id: payload.order_id,
    p_user_id: userId,
  });

  if (rpcErr || !assigned) {
    throw mapRpcError(rpcErr, 'Gagal menjadwalkan order ke Trip Stop');
  }

  await Promise.allSettled([
    sendNotification(
      trip.driver_id,
      'Order Dijadwalkan ke Trip Anda',
      `Order ${order.order_number} ditambahkan ke stop pengiriman Anda`,
      {
        type: 'TRIP_ORDER_SCHEDULED',
        trip_id: trip.id,
        order_id: order.id,
      },
    ),
  ]);

  return assigned;
}

export async function unassignOrderFromStop(stopId: string, orderId: string, userId: string) {
  const { error } = await supabase.rpc('fn_unassign_order_from_stop', {
    p_stop_id: stopId,
    p_order_id: orderId,
    p_user_id: userId,
  });

  if (error) {
    throw mapRpcError(error, 'Gagal melepas order dari Trip Stop');
  }
}

export async function arriveStop(stopId: string, actor: DeliveryActor) {
  const { stop, trip } = await assertStopContext(stopId, actor, true);
  if (!stop.started_at) {
    throw new AppError(400, 'Stop harus berstatus ONGOING terlebih dahulu sebelum ARRIVED');
  }
  if (stop.arrived_at) {
    throw new AppError(400, 'Stop ini sudah ditandai ARRIVED sebelumnya');
  }

  const { data, error } = await supabase
    .from('trip_stops')
    .update({ arrived_at: new Date().toISOString() })
    .eq('id', stopId)
    .select('*')
    .single();

  if (error || !data) {
    throw new AppError(400, error?.message || 'Gagal menandai stop ARRIVED');
  }

  // Non-blocking FCM: notify all active PDC_STAFF & CHECKER assigned to active PDC counters at stop.location_id
  try {
    const { data: pdcCounters, error: countersErr } = await supabase
      .from('counters')
      .select('id')
      .eq('location_id', stop.location_id)
      .eq('type', 'PDC')
      .eq('is_active', true)
      .is('deleted_at', null);

    if (countersErr) {
      console.error('Failed to fetch PDC counters for DRIVER_ARRIVED notification:', countersErr);
    } else {
      const counterIds = (pdcCounters || []).map((c) => c.id as string);
      if (counterIds.length > 0) {
        const { data: assignedUsers, error: usersErr } = await supabase
          .from('user_counters')
          .select('user_id, user:users!inner(id, is_active, deleted_at, role:roles!inner(code))')
          .in('counter_id', counterIds)
          .eq('user.is_active', true)
          .is('user.deleted_at', null)
          .in('user.role.code', ['PDC_STAFF', 'CHECKER']);

        if (usersErr) {
          console.error('Failed to fetch target users for DRIVER_ARRIVED notification:', usersErr);
        } else {
          const userIds = Array.from(
            new Set((assignedUsers || []).map((u) => u.user_id as string).filter(Boolean)),
          );
          if (userIds.length > 0) {
            const locRel = Array.isArray(stop.location) ? stop.location[0] : stop.location;
            const locationName = (locRel as { name?: string } | null)?.name || 'lokasi tujuan';
            await sendNotificationToUsers(
              userIds,
              'Driver Tiba di Lokasi',
              `Driver telah tiba di ${locationName} (Stop #${stop.sequence_number}). Silakan bersiap untuk pengecekan dan penerimaan barang.`,
              {
                type: 'DRIVER_ARRIVED',
                trip_id: trip.id,
                stop_id: stop.id,
                location_id: stop.location_id,
                location_name: locationName,
                sequence_number: String(stop.sequence_number),
              },
            );
          }
        }
      }
    }
  } catch (notifErr) {
    // Non-blocking: kegagalan FCM tidak boleh menggagalkan transaksi arrival
    console.error('Failed to dispatch DRIVER_ARRIVED notification:', notifErr);
  }

  return data;
}

export async function completeStop(stopId: string, actor: DeliveryActor) {
  const { stop } = await assertStopContext(stopId, actor, true);
  if (!stop.arrived_at) {
    throw new AppError(400, 'Stop harus ditandai ARRIVED terlebih dahulu sebelum COMPLETED');
  }
  if (stop.completed_at) {
    throw new AppError(400, 'Stop ini sudah COMPLETED');
  }

  const { data, error } = await supabase
    .from('trip_stops')
    .update({ completed_at: new Date().toISOString() })
    .eq('id', stopId)
    .select('*')
    .single();

  if (error || !data) {
    throw new AppError(400, error?.message || 'Gagal menandai stop COMPLETED');
  }

  return data;
}

export async function getPendingBoxReturnsForStop(stopId: string, actor?: DeliveryActor) {
  const { stop } = await assertStopContext(stopId, actor);

  const { data: counters } = await supabase
    .from('counters')
    .select('id')
    .eq('location_id', stop.location_id)
    .eq('type', 'PDC')
    .is('deleted_at', null);

  let counterIds = (counters || []).map((c) => c.id);
  if (actor?.scopedCounterIds !== undefined) {
    counterIds = counterIds.filter((cId) => actor.scopedCounterIds!.includes(cId));
  }
  if (counterIds.length === 0) return [];

  const { data: returns, error } = await supabase
    .from('order_box_returns')
    .select('*, counter:counters(id, code, name), box:container_boxes(id, box_code, status)')
    .in('counter_id', counterIds)
    .is('returned_at', null)
    .is('cancelled_at', null)
    .order('created_at', { ascending: true });

  if (error) {
    throw new AppError(500, error.message);
  }

  if (!returns || returns.length === 0) {
    return [];
  }

  const returnIds = returns.map((r) => r.id);
  const { data: activePickups } = await supabase
    .from('trip_stop_box_pickups')
    .select('order_box_return_id')
    .in('order_box_return_id', returnIds)
    .is('deleted_at', null);

  const pickedIds = new Set((activePickups || []).map((p) => p.order_box_return_id));
  return returns.filter((r) => !pickedIds.has(r.id));
}

export async function pickupBoxReturnsBatch(
  stopId: string,
  payload: PickupBoxReturnsBatchDTO,
  actor: DeliveryActor,
) {
  await assertStopContext(stopId, actor, false);

  const { data, error } = await supabase.rpc('fn_pickup_box_returns_batch', {
    p_stop_id: stopId,
    p_return_ids: payload.order_box_return_ids,
    p_user_id: actor.userId,
  });

  if (error) {
    throw mapRpcError(error, 'Gagal mencatat pickup box return');
  }

  return data;
}

export async function getTripBoxPickups(
  tripId: string,
  actor?: DeliveryActor,
): Promise<TripStopBoxPickup[]> {
  const trip = await getTripById(tripId, actor);
  const stopIds = (trip.trip_stops || []).map((s) => s.id);
  if (stopIds.length === 0) return [];

  const { data, error } = await supabase
    .from('trip_stop_box_pickups')
    .select(
      `*,
      order_box_return:order_box_returns(
        id, counter_id, container_box_id, created_at, returned_at,
        container_box:container_boxes(id, box_code, status)
      )`,
    )
    .in('trip_stop_id', stopIds)
    .is('deleted_at', null)
    .order('created_at', { ascending: false });

  if (error) {
    throw new AppError(500, error.message);
  }

  const pickups = (data as TripStopBoxPickup[]) || [];
  if (actor?.scopedCounterIds !== undefined) {
    return pickups.filter((p) => {
      const ret = p.order_box_return as { counter_id?: string } | undefined;
      return Boolean(ret?.counter_id && actor.scopedCounterIds!.includes(ret.counter_id));
    });
  }
  return pickups;
}

export async function getPendingMaterialReturnsForStop(stopId: string, actor?: DeliveryActor) {
  const { stop } = await assertStopContext(stopId, actor);

  const { data: counters } = await supabase
    .from('counters')
    .select('id')
    .eq('location_id', stop.location_id)
    .eq('type', 'PDC')
    .is('deleted_at', null);

  let counterIds = (counters || []).map((c) => c.id);
  if (actor?.scopedCounterIds !== undefined) {
    counterIds = counterIds.filter((cId) => actor.scopedCounterIds!.includes(cId));
  }
  if (counterIds.length === 0) return [];

  const { data, error } = await supabase
    .from('material_returns')
    .select(
      `*,
      counter:counters(id, code, name),
      material_return_boxes(id, container_box:container_boxes(id, box_code, status))`,
    )
    .in('counter_id', counterIds)
    .eq('status', 'PENDING')
    .order('created_at', { ascending: true });

  if (error) {
    throw new AppError(500, error.message);
  }

  return data || [];
}

export async function assignMaterialReturnsToStop(
  stopId: string,
  payload: AssignMaterialReturnsBatchDTO,
  actor: DeliveryActor,
) {
  await assertStopContext(stopId, actor, false);

  const { data, error } = await supabase.rpc('fn_pickup_material_returns_batch', {
    p_stop_id: stopId,
    p_return_ids: payload.material_return_ids,
    p_user_id: actor.userId,
  });

  if (error) {
    throw mapRpcError(error, 'Gagal menempelkan material return ke stop');
  }

  return data;
}
