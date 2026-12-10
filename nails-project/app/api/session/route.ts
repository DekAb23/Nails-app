import { NextResponse } from 'next/server';
import { clearCustomerSession } from '@/lib/server/auth';

// Logs the customer out (clears the verified-phone cookie).
export async function DELETE() {
  const response = NextResponse.json({ success: true });
  clearCustomerSession(response);
  return response;
}
