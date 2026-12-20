import { describe, expect, it } from 'vitest';
import { parseGcm } from '../src/parsers/parseGcm';
import { SYNTHETIC_GCM } from './fixtures/syntheticDumps';

function withBomAndCrlf(text: string): string {
  return '\uFEFF' + text.replace(/\n/g, '\r\n');
}

describe('parseGcm', () => {
  it('parses every GcmData field from SYNTHETIC_GCM with BOM+CRLF', () => {
    const data = parseGcm(withBomAndCrlf(SYNTHETIC_GCM));
    expect(data.connectedEndpoint).toBe('mtalk.google.com/2001:db8::bc,port=5228');
    expect(data.heartbeatAlarmText).toBe('alarm(03:02 initial: 190s)');
    expect(data.mobileAdaptiveEnabled).toBe(false);
    expect(data.wifiAdaptiveEnabled).toBe(true);
    expect(data.wifiIntervalsMs).toEqual([830000]);
    expect(data.serverHbTimestamps).toEqual([
      '12-20 10:10:58.783',
      '12-20 10:13:00.371',
    ]);
    expect(data.serverHbMedianIntervalSec).toBeCloseTo(121.588, 2);
    expect(data.hourlySummary).toEqual([
      {
        hourUtc: '12-19 19:00',
        conns: 10,
        drops: 10,
        primaryError: 'HEARTBEAT_ACK_TIMEOUT',
        hiPri: 23,
        delay: 23,
        maxLatSec: 1068,
        hbOver2s: 0,
      },
    ]);
    expect(data.incidents).toEqual([
      {
        id: 10,
        timestampUtc: '12-19 20:15:56.096',
        durationSec: 14,
        rootFailure: 'ERR_IO_RST_HB',
        networkPath: 'WIFI(1) -> MOBILE(0)',
      },
    ]);
    expect(data.stoppedAppHighPriSpam).toEqual([
      { pkg: 'com.example.cam', count: 2 },
    ]);
  });

  it('handles Network type: 1 vs 0 blocks, HB gap filtering, spam sorting, and minimal input', () => {
    const raw = [
      'Network type: 0',
      '  HB algorithm: FastSlowHeartbeatAlgorithm{heartbeat_interval: 300000}',
      'Network type: 1',
      '  HB algorithm: FastSlowHeartbeatAlgorithm{heartbeat_interval: 600000}',
      '12-20 01:00:00.000 net=1: Received Server HB, interval received: 0',
      '12-20 01:05:00.000 net=1: Received Server HB, interval received: 0',
      '12-20 03:30:00.000 net=1: Received Server HB, interval received: 0', // >3600s gap ignored
      '12-20 03:31:00.000 net=1: Received Server HB, interval received: 0',
      '12-20 03:31:00.000 net=1: Received Server HB, interval received: 0', // 0s gap ignored
      '12-20 03:32:00.000 net=1: Failed to broadcast to stopped app com.b (id=1 time=1ms priority=HIGH)',
      '12-20 03:33:00.000 net=1: Failed to broadcast to stopped app com.a (id=2 time=1ms priority=HIGH)',
      '12-20 03:34:00.000 net=1: Failed to broadcast to stopped app com.a (id=3 time=1ms priority=HIGH)',
      '12-20 03:35:00.000 net=1: Failed to broadcast to stopped app com.c (id=4 time=1ms priority=NORMAL)',
      '[INCIDENT #11] 12-20 04:00:00.000 UTC (ONGOING)',
      '  Root Failure: ERR_NO_NET',
      '  Network Path: NONE(-1)',
    ].join('\n');

    const data = parseGcm(raw);
    expect(data.wifiIntervalsMs).toEqual([600000]);
    // Valid diffs: 300s (01:00->01:05) and 60s (03:30->03:31). Median = 180s.
    expect(data.serverHbMedianIntervalSec).toBeCloseTo(180, 2);
    expect(data.stoppedAppHighPriSpam).toEqual([
      { pkg: 'com.a', count: 2 },
      { pkg: 'com.b', count: 1 },
    ]);
    expect(data.incidents).toEqual([
      {
        id: 11,
        timestampUtc: '12-20 04:00:00.000',
        rootFailure: 'ERR_NO_NET',
        networkPath: 'NONE(-1)',
      },
    ]);

    expect(parseGcm('')).toEqual({
      wifiIntervalsMs: [],
      serverHbTimestamps: [],
      hourlySummary: [],
      incidents: [],
      stoppedAppHighPriSpam: [],
    });
  });
});
