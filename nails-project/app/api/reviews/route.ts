import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin, logServerActivity } from '@/lib/server/supabaseAdmin';
import { clientIp, getCustomerPhone, rateLimit } from '@/lib/server/auth';
import { findPastTreatment, PublicReview, REVIEW_MAX_LENGTH, shortName } from '@/lib/server/reviews';
import { sendPushToManager } from '@/lib/server/push';
import { isAnyPhoneBlocked } from '@/lib/server/customerFlags';

const LIST_LIMIT = 30;

// Public list of published reviews + summary. When the customer cookie is present, also returns her own review status.
export async function GET(request: NextRequest) {
  try {
    const db = getSupabaseAdmin();
    const [{ data: ratings, error: ratingsError }, { data: rows, error: rowsError }] = await Promise.all([
      db.from('reviews').select('rating').eq('status', 'published'),
      db.from('reviews')
        .select('id, customer_name, rating, comment, created_at')
        .eq('status', 'published')
        .order('created_at', { ascending: false })
        .limit(LIST_LIMIT),
    ]);
    if (ratingsError || rowsError) throw ratingsError || rowsError;

    const distribution = [0, 0, 0, 0, 0];
    let sum = 0;
    for (const r of ratings || []) {
      const rating = Number(r.rating);
      if (rating >= 1 && rating <= 5) {
        distribution[rating - 1] += 1;
        sum += rating;
      }
    }
    const count = (ratings || []).length;

    const reviews: PublicReview[] = (rows || []).map(r => ({
      id: r.id,
      name: shortName(String(r.customer_name || '')),
      rating: r.rating,
      comment: r.comment || '',
      created_at: r.created_at,
    }));

    let me: { eligible: boolean; review: { rating: number; comment: string } | null } | null = null;
    const phone = getCustomerPhone(request);
    if (phone) {
      const [past, { data: mine }, blocked] = await Promise.all([
        findPastTreatment(db, phone),
        db.from('reviews').select('rating, comment').eq('customer_phone', phone).maybeSingle(),
        isAnyPhoneBlocked(db, [phone]),
      ]);
      me = { eligible: !!past && !blocked, review: mine ? { rating: mine.rating, comment: mine.comment || '' } : null };
    }

    return NextResponse.json(
      { summary: { count, average: count ? Math.round((sum / count) * 10) / 10 : 0, distribution }, reviews, me },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('Reviews list error:', error);
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}

// Create or update the verified customer's review.
export async function POST(request: NextRequest) {
  const phone = getCustomerPhone(request);
  if (!phone) {
    return NextResponse.json({ error: 'NOT_VERIFIED' }, { status: 401 });
  }
  if (!rateLimit(`review:${phone}`, 5, 60 * 60 * 1000) || !rateLimit(`review-ip:${clientIp(request)}`, 10, 60 * 60 * 1000)) {
    return NextResponse.json({ error: 'TOO_MANY_REQUESTS' }, { status: 429 });
  }

  const body = await request.json().catch(() => ({}));
  const rating = Number(body.rating);
  const comment = String(body.comment ?? '').trim();
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return NextResponse.json({ error: 'INVALID_RATING' }, { status: 400 });
  }
  if (comment.length < 2 || comment.length > REVIEW_MAX_LENGTH) {
    return NextResponse.json({ error: 'INVALID_COMMENT' }, { status: 400 });
  }

  try {
    const db = getSupabaseAdmin();
    const past = await findPastTreatment(db, phone);
    if (!past || (await isAnyPhoneBlocked(db, [phone]))) {
      return NextResponse.json({ error: 'NOT_ELIGIBLE' }, { status: 403 });
    }

    const { data: existing } = await db.from('reviews').select('id').eq('customer_phone', phone).maybeSingle();
    const name = past.customer_name.trim() || 'לקוחה';
    const { error } = existing
      ? await db.from('reviews').update({ rating, comment, customer_name: name, updated_at: new Date().toISOString() }).eq('id', existing.id)
      : await db.from('reviews').insert([{ customer_phone: phone, customer_name: name, rating, comment }]);
    if (error) throw error;

    await logServerActivity('review', `${existing ? 'ביקורת עודכנה' : 'ביקורת חדשה'}: ${name} (${rating}★)`);
    if (!existing) {
      await sendPushToManager({ title: `ביקורת חדשה ${'★'.repeat(rating)}`, body: `${name}: ${comment.slice(0, 120)}`, url: '/admin', tag: 'review' }).catch(() => 0);
    }
    return NextResponse.json({ success: true, updated: !!existing });
  } catch (error) {
    console.error('Review save error:', error);
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
