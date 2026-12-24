import { HttpEventType, provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, TestRequest, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, fakeAsync, flushMicrotasks } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslocoTestingModule } from '@jsverse/transloco';

import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { ToolRegistryService } from './copilot/tool-registry.service';
import { MascotStateService } from './mascot-state.service';
import { noHungRun } from './mascot-state.testing';

/**
 * `doc/contrato-api/assistant/canvas.md`: el backend declara `draw_canvas`, la
 * manda ya resuelta como un `client_tool` y guarda el lienzo con el mensaje.
 */
describe('gráficas en el chat (draw_canvas)', () => {
  const TENANT = 'tenant-1';
  const BASE = `/api/tenant/${TENANT}/assistant`;
  let state: MascotStateService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { es: {} },
          translocoConfig: { availableLangs: ['es'], defaultLang: 'es' },
        }),
      ],
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: TenantContextService,
          useValue: {
            currentTenantId: () => TENANT,
            currentMembership: () => ({ tenantId: TENANT, roleCode: 'NUTRITIONIST', userType: 'STAFF', permissions: [] }),
            permissions: () => new Set<string>(),
            hasPermission: () => true,
          },
        },
      ],
    });
    state = TestBed.inject(MascotStateService);
    http = TestBed.inject(HttpTestingController);
    spyOn(state as unknown as { currentSubjectUserId: () => string | null }, 'currentSubjectUserId')
      .and.returnValue(null);
    state.config.set({ enabled: true } as never);

    // La sonda del transporte la registra el propio test. Antes había una
    // herramienta `echo` en la aplicación sólo para esto; una sonda no tiene
    // por qué viajar en el paquete de producción para que se pueda probar.
    TestBed.inject(ToolRegistryService).register({
      decl: { name: 'action_probe', description: 'Devuelve lo que se le da', parameters: { type: 'object' } },
      run: async (args) => ({ ok: true, echo: args['text'] }),
    });
  });

  afterEach(() => http.verify());

  function openSession(): void {
    http.expectOne((r) => r.url.endsWith(`${BASE}/sessions`) && r.method === 'POST')
      .flush({ sessionId: 's1', consentRequired: false, greeting: '', subjectUserId: null });
    noHungRun(http);
  }

  /** Simula lo que el SSE lleva acumulado hasta ahora. */
  function streamed(stream: TestRequest, text: string): void {
    stream.event({ type: HttpEventType.DownloadProgress, loaded: text.length, partialText: text } as never);
  }

  const CANVAS = { title: 'Peso de Ana', blocks: [{ type: 'line', size: 'wide', labels: ['2026-09-01'], values: [73] }] };
  const DRAW = `event: client_tool\ndata: ${JSON.stringify({ runId: 'r1', callId: 'c1', name: 'draw_canvas', args: CANVAS })}\n\n`;

  it('anuncia la capacidad y no declara draw_canvas: la declara el backend', () => {
    state.send('¿Cómo va el peso?');
    openSession();
    const stream = http.expectOne((r) => r.url.endsWith('/messages/stream'));
    expect(stream.request.body.capabilities).toEqual(['canvas']);
    expect(stream.request.body.clientTools.map((tool: { name: string }) => tool.name)).not.toContain('draw_canvas');
    stream.flush('');
  });

  it('pinta el lienzo en cuanto llega y se queda con el mensaje que lo guarda', fakeAsync(() => {
    state.send('¿Cómo va el peso?');
    openSession();
    const stream = http.expectOne((r) => r.url.endsWith('/messages/stream'));

    streamed(stream, DRAW);
    flushMicrotasks();
    const result = http.expectOne((r) => r.url.endsWith(`${BASE}/runs/r1/tool-results`));
    expect(result.request.body.result).toEqual({ ok: true });
    result.flush(null, { status: 202, statusText: 'Accepted' });
    flushMicrotasks();
    expect(state.liveCanvas()?.title).toBe('Peso de Ana');

    const done = {
      assistantMessage: { id: 'm1', role: 'ASSISTANT', content: 'Ha bajado', canvas: CANVAS, createdAt: new Date().toISOString() },
    };
    streamed(stream, DRAW + `event: done\ndata: ${JSON.stringify(done)}\n\n`);
    stream.flush('');
    flushMicrotasks();

    expect(state.liveCanvas()).toBeNull();
    expect(state.messages().find((m) => m.id === 'm1')?.canvas?.title).toBe('Peso de Ana');
  }));

  it('un lienzo que no lo es se contesta como error, sin pintar nada', fakeAsync(() => {
    state.send('Dibuja');
    openSession();
    const stream = http.expectOne((r) => r.url.endsWith('/messages/stream'));
    streamed(stream, 'event: client_tool\ndata: {"runId":"r1","callId":"c1","name":"draw_canvas","args":{"blocks":[]}}\n\n');
    flushMicrotasks();
    const result = http.expectOne((r) => r.url.endsWith('/runs/r1/tool-results'));
    expect(result.request.body.result).toEqual({ ok: false, reason: 'tool_error' });
    result.flush(null, { status: 202, statusText: 'Accepted' });
    flushMicrotasks();
    expect(state.liveCanvas()).toBeNull();
    stream.flush('');
  }));
});
