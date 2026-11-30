import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUser } from '@/lib/auth';
import { GEOFENCE_THRESHOLD_METERS, parseValidLatLng } from '@/lib/attendance-utils';

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const office = await db.getOfficeLocationConfig();
    return NextResponse.json({ office });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (user.role !== 'ADMIN') {
    return NextResponse.json(
      { error: 'Admin access required to configure office coordinates.' },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const { lat, lng, label, radius_m } = body as {
      lat?: unknown;
      lng?: unknown;
      label?: unknown;
      radius_m?: unknown;
    };

    const numLat = typeof lat === 'string' ? Number(lat) : lat;
    const numLng = typeof lng === 'string' ? Number(lng) : lng;
    const coords = parseValidLatLng(numLat, numLng);

    if (!coords) {
      return NextResponse.json(
        { error: 'Valid latitude (-90 to 90) and longitude (-180 to 180) are required.' },
        { status: 400 }
      );
    }

    let finalRadius = GEOFENCE_THRESHOLD_METERS;
    if (radius_m !== undefined && radius_m !== null && radius_m !== '') {
      const parsedRadius = Number(radius_m);
      if (!Number.isFinite(parsedRadius) || parsedRadius < 50 || parsedRadius > 50000) {
        return NextResponse.json(
          { error: 'Geofence radius must be between 50m and 50000m.' },
          { status: 400 }
        );
      }
      finalRadius = Math.round(parsedRadius);
    }

    const cleanLabel =
      typeof label === 'string' && label.trim() ? label.trim() : 'Main Office';

    const saved = await db.upsertOfficeLocationConfig({
      id: 'default',
      label: cleanLabel,
      lat: coords.lat,
      lng: coords.lng,
      radius_m: finalRadius,
      updated_by: user.id,
      updated_at: new Date().toISOString(),
    });

    return NextResponse.json({ office: saved });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  if (user.role !== 'ADMIN') {
    return NextResponse.json(
      { error: 'Admin access required to clear office coordinates.' },
      { status: 403 }
    );
  }

  try {
    await db.clearOfficeLocationConfig();
    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
