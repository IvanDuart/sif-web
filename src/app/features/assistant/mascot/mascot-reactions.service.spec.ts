import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { MascotMoodService } from './mascot-mood.service';
import { MascotPreferencesService } from './mascot-preferences.service';
import { MascotReactionsService, reactionFor } from './mascot-reactions.service';
import { MascotStateService } from '../mascot-state.service';

describe('qué escritura merece un gesto', () => {
  it('una cita dada por hecha la alegra', () => {
    expect(reactionFor('PATCH', '/api/tenant/t1/appointments/a1/status', { status: 'COMPLETED' })).toBe('cheer');
  });

  it('cancelar o no presentarse no se celebra', () => {
    expect(reactionFor('PATCH', '/api/tenant/t1/appointments/a1/status', { status: 'CANCELLED' })).toBeNull();
    expect(reactionFor('PATCH', '/api/tenant/t1/appointments/a1/status', { status: 'NO_SHOW' })).toBeNull();
  });

  it('una medición nueva la apunta en su tablilla', () => {
    expect(reactionFor('POST', '/api/tenant/t1/users/u1/measurements', {})).toBe('notes');
  });

  it('no se cuela por parecido', () => {
    expect(reactionFor('POST', '/api/tenant/t1/users/u1/measurements/m1/review', {})).toBeNull();
    expect(reactionFor('PUT', '/api/tenant/t1/users/u1/measurements', {})).toBeNull();
  });
});

describe('cuándo reacciona', () => {
  let reactions: MascotReactionsService;
  let mood: MascotMoodService;
  let celebrations: ReturnType<typeof signal<boolean>>;

  beforeEach(() => {
    celebrations = signal(true);
    TestBed.configureTestingModule({
      providers: [
        { provide: MascotStateService, useValue: { visible: signal(true) } },
        { provide: MascotPreferencesService, useValue: { celebrations } },
      ],
    });
    reactions = TestBed.inject(MascotReactionsService);
    mood = TestBed.inject(MascotMoodService);
  });

  afterEach(() => mood.calm());

  const complete = () =>
    reactions.noticeWrite('PATCH', '/api/tenant/t1/appointments/a1/status', { status: 'COMPLETED' });

  it('se alegra con la cita completada', () => {
    complete();
    expect(mood.mood()?.kind).toBe('cheer');
  });

  it('con las celebraciones apagadas, se queda quieta', () => {
    celebrations.set(false);
    complete();
    expect(mood.mood()).toBeNull();
  });

  it('no tapa lo que ya está sintiendo', () => {
    mood.feel('worried');
    complete();
    expect(mood.mood()?.kind).toBe('worried');
  });
});
