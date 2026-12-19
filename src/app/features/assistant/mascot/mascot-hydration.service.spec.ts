import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';

import { MascotFillService } from './fill/mascot-fill.service';
import {
  HYDRATION_EVERY_MS,
  HYDRATION_LAST_KEY,
  HYDRATION_TIP_ID,
  MascotHydrationService,
} from './mascot-hydration.service';
import { MascotLifeService } from './mascot-life.service';
import { MascotLookService } from './mascot-look.service';
import { MascotMoodService } from './mascot-mood.service';
import { MascotPreferencesService } from './mascot-preferences.service';
import type { SkinId } from './skins/types';
import { MascotStateService } from '../mascot-state.service';

const TEXTS = {
  assistant: {
    hydration: {
      title: 'Hora de beber',
      text: 'Un vaso de agua.',
      text_gota: 'Glu, glu.',
      done: 'Hecho',
      never: 'No me lo recuerdes',
    },
  },
};

describe('el recordatorio de agua', () => {
  let hydration: MascotHydrationService;
  let mood: MascotMoodService;
  let state: ReturnType<typeof stateStub>;
  let silenced: ReturnType<typeof signal<string[]>>;
  let away: ReturnType<typeof signal<boolean>>;
  let skin: ReturnType<typeof signal<SkinId>>;
  let start: number;

  function stateStub() {
    return {
      visible: signal(true),
      open: signal(false),
      wardrobeOpen: signal(false),
      sending: signal(false),
      resolvingAction: signal(false),
      pendingAction: signal(null),
    };
  }

  beforeEach(() => {
    localStorage.removeItem(HYDRATION_LAST_KEY);
    state = stateStub();
    silenced = signal<string[]>([]);
    away = signal(false);
    skin = signal<SkinId>('manzana');
    TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { es: TEXTS },
          translocoConfig: { availableLangs: ['es'], defaultLang: 'es' },
          preloadLangs: true,
        }),
      ],
      providers: [
        { provide: MascotStateService, useValue: state },
        { provide: MascotFillService, useValue: { filling: signal(false) } },
        { provide: MascotLifeService, useValue: { away, attend: () => undefined } },
        { provide: MascotLookService, useValue: { skin } },
        {
          provide: MascotPreferencesService,
          useValue: {
            tipSilenced: (id: string) => silenced().includes(id),
            silenceTip: (id: string) => silenced.update((all) => [...all, id]),
          },
        },
      ],
    });
    start = Date.now();
    hydration = TestBed.inject(MascotHydrationService);
    mood = TestBed.inject(MascotMoodService);
  });

  afterEach(() => {
    hydration.stop();
    localStorage.removeItem(HYDRATION_LAST_KEY);
  });

  const anHourLater = () => start + HYDRATION_EVERY_MS + 1000;

  it('no saluda bebiendo: la primera vez empieza a contar', () => {
    expect(hydration.check(start + 1000)).toBeFalse();
    expect(mood.note()).toBeNull();
  });

  it('al cabo de una hora bebe y lo recuerda, con su escena de agua', () => {
    expect(hydration.check(anHourLater())).toBeTrue();
    expect(mood.mood()?.kind).toBe('water');
    expect(mood.note()?.title).toBe('Hora de beber');
    expect(mood.note()?.actions?.map((action) => action.label)).toEqual(['Hecho', 'No me lo recuerdes']);
  });

  it('la gota lo dice a su manera', () => {
    skin.set('gota');
    hydration.check(anHourLater());
    expect(mood.note()?.text).toBe('Glu, glu.');
  });

  it('no lo repite hasta la hora siguiente', () => {
    hydration.check(anHourLater());
    mood.unsay();
    expect(hydration.check(anHourLater() + 60_000)).toBeFalse();
    expect(hydration.check(anHourLater() + HYDRATION_EVERY_MS)).toBeTrue();
  });

  it('ocupada, espera a estar libre en vez de pisarla', () => {
    state.sending.set(true);
    expect(hydration.check(anHourLater())).toBeFalse();
    state.sending.set(false);
    expect(hydration.check(anHourLater() + 60_000)).toBeTrue();
  });

  it('no bebe delante de nadie', () => {
    away.set(true);
    expect(hydration.check(anHourLater())).toBeFalse();
  });

  it('otra pestaña que ya lo dijo cuenta', () => {
    localStorage.setItem(HYDRATION_LAST_KEY, String(anHourLater()));
    expect(hydration.check(anHourLater() + 1000)).toBeFalse();
  });

  it('«no me lo recuerdes» lo silencia en las preferencias', () => {
    hydration.check(anHourLater());
    mood.note()?.actions?.[1].run();
    expect(silenced()).toContain(HYDRATION_TIP_ID);
    mood.unsay();
    expect(hydration.check(anHourLater() + HYDRATION_EVERY_MS)).toBeFalse();
  });
});
