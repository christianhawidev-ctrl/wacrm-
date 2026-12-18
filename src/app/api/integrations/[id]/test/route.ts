// ============================================================
// /api/integrations/[id]/test — guarded connectivity test
//
// Sends a single HEAD request to the configured base_url and
// records the outcome on the connection row. Owner-approved
// capability (admin+, integrations.manage).
//
// Safety rails — all must hold before a byte leaves the host:
//   1. SSRF guard on the stored URL (re-run at call time, not
//      just at save time — the guard may have tightened since).
//   2. The request is dispatched through a pinned undici dispatcher
//      (src/lib/integrations/connector.ts): the hostname is resolved,
//      every address is vetted, and the TLS socket is opened directly
//      to a *validated* IP with the original hostname as SNI — so a
//      DNS-rebinding response cannot redirect the connection onto
//      169.254.169.254 / a private range (no TOCTOU window).
//   3. `redirect: 'manual'` — redirects are followed manually, each
//      hop re-validated, so a public URL cannot bounce us onto a
//      private address (max 3 hops).
//   4. 8-second timeout via AbortSignal.
//   5. Only the status code and a short error string are stored —
//      never response bodies (they are untrusted external data).
// ============================================================

import { NextResponse } from 'next/server';

import { requireRole, toErrorResponse } from '@/lib/auth/account';
import { can } from '@/lib/auth/permissions';
import { recordAuditEvent } from '@/lib/audit/record';
import {
  assertSafeOutboundUrl,
  resolveAndValidateHost,
  UrlGuardError,
} from '@/lib/integrations/url-guard';
import { createPinnedDispatcher } from '@/lib/integrations/connector';
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit';

const TEST_TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 3;
const SAFE_COLUMNS =
  'id, name, base_url, last_test_at, last_test_ok, last_error';

// Shared, SSRF-pinned dispatcher (see src/lib/integrations/connector.ts).
const dispatcher = createPinnedDispatcher();

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const ctx = await requireRole('admin');
    if (!can(ctx.role, 'integrations.manage')) {
      return NextResponse.json({ error: 'Not permitted' }, { status: 403 });
    }

    const limit = checkRateLimit(
      `integration:test:${ctx.userId}`,
      RATE_LIMITS.adminAction
    );
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;

    const { data: connection } = await ctx.supabase
      .from('integration_connections')
      .select('id, name, base_url')
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .maybeSingle();

    if (!connection) {
      return NextResponse.json(
        { error: 'Connection not found' },
        { status: 404 }
      );
    }

    let ok = false;
    let failure: string | null = null;

    try {
      let current = assertSafeOutboundUrl(connection.base_url);
      let hops = 0;
      for (;;) {
        // DNS-rebinding defence (hostname + resolved-address check):
        // refuse the hop if the hostname resolves to a private address.
        await resolveAndValidateHost(current.hostname);

        // The pinned dispatcher resolves + vets the address and opens
        // the socket to a validated IP with the original hostname as
        // SNI — closing the TOCTOU window between validation and
        // connect. See src/lib/integrations/connector.ts.
        const fetchOpts = {
          method: 'HEAD' as const,
          redirect: 'manual' as const,
          signal: AbortSignal.timeout(TEST_TIMEOUT_MS),
          headers: { 'user-agent': 'LeadFlow-Connectivity-Test/1.0' },
          dispatcher,
        } as unknown as RequestInit;
        const res = await fetch(current.toString(), fetchOpts);
        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get('location');
          if (!location) {
            failure = `redirect with no location (HTTP ${res.status})`;
            break;
          }
          if (++hops > MAX_REDIRECTS) {
            failure = `too many redirects (>${MAX_REDIRECTS})`;
            break;
          }
          current = assertSafeOutboundUrl(
            new URL(location, current).toString()
          );
          continue;
        }
        if (res.status >= 200 && res.status < 400) {
          ok = true;
        } else {
          failure = `HTTP ${res.status}`;
        }
        break;
      }
    } catch (err) {
      if (err instanceof UrlGuardError) {
        failure = `blocked: ${err.message}`;
      } else if (err instanceof Error && err.name === 'TimeoutError') {
        failure = 'request timed out';
      } else if (err instanceof Error) {
        // Deliberately coarse — never echo internal fetch details.
        failure = 'connection failed';
      } else {
        failure = 'connection failed';
      }
    }

    const { data: updated, error } = await ctx.supabase
      .from('integration_connections')
      .update({
        last_test_at: new Date().toISOString(),
        last_test_ok: ok,
        last_error: failure,
      })
      .eq('id', id)
      .eq('account_id', ctx.accountId)
      .select(SAFE_COLUMNS)
      .maybeSingle();

    if (error) {
      console.error('[integrations] test record error:', error.message);
      return NextResponse.json(
        { error: 'Test ran but the result could not be saved' },
        { status: 500 }
      );
    }

    // A blocked/failed test against a hostile URL is worth an audit
    // entry; routine passes stay on the row to avoid trail noise.
    if (!ok) {
      await recordAuditEvent(ctx, {
        action: 'integration.test_failed',
        targetType: 'integration_connection',
        targetId: id,
        metadata: { name: connection.name, failure: failure ?? 'unknown' },
      });
    }

    return NextResponse.json({ ok, failure, connection: updated });
  } catch (err) {
    return toErrorResponse(err);
  }
}
