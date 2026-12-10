import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/server/auth';
import { sendPushToManager } from '@/lib/server/push';

// Sends a test notification to the manager's registered devices.
export async function POST(request: NextRequest) {
  if (!(await isAdminRequest(request))) return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  const delivered = await sendPushToManager({
    title: 'ההתראות פועלות ✓',
    body: 'מעכשיו בקשות תור וביטולים יגיעו לכאן במקום ב-SMS.',
    url: '/admin',
    tag: 'test',
  });
  return NextResponse.json({ delivered });
}
