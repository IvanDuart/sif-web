import { outcomeOf, recordToolOutcome, setToolTelemetrySink, type ToolOutcome } from './tool-telemetry';

describe('tool-telemetry', () => {
  afterEach(() => setToolTelemetrySink(null));

  it('lee del resultado si fue bien y, si no, por qué', () => {
    expect(outcomeOf({ ok: true })).toEqual({ ok: true });
    expect(outcomeOf({ ok: false, reason: 'covered_by_dialog' })).toEqual({ ok: false, reason: 'covered_by_dialog' });
    expect(outcomeOf({ ok: false })).toEqual({ ok: false, reason: 'failed' });
  });

  it('manda cada resultado al destino enchufado', () => {
    const seen: ToolOutcome[] = [];
    setToolTelemetrySink((outcome) => seen.push(outcome));
    recordToolOutcome({ tool: 'fill_measurement', ok: false, reason: 'surface_gone', ms: 12 });
    expect(seen).toEqual([{ tool: 'fill_measurement', ok: false, reason: 'surface_gone', ms: 12 }]);
  });

  it('un destino roto no rompe la herramienta', () => {
    setToolTelemetrySink(() => {
      throw new Error('exportador caído');
    });
    expect(() => recordToolOutcome({ tool: 'press', ok: true, ms: 1 })).not.toThrow();
  });
});
