import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { of } from 'rxjs';

import { HolidayDto } from '../../../core/api/models/holiday.model';
import { HolidayService } from '../../../core/api/services/holiday.api';
import { ScheduleService } from '../../../core/api/services/schedule.api';
import { TenantContextService } from '../../../core/tenant/tenant-context.service';
import { ConfirmService, ModalService, NotificationService } from '../../../core/ui';
import { ScheduleSettings } from './schedule-settings';

const holiday = (id: string, holidayDate: string) => ({ id, holidayDate }) as HolidayDto;

describe('ScheduleSettings: año de los festivos', () => {
  const current = new Date().getFullYear();
  const next = current + 1;
  let api: jasmine.SpyObj<HolidayService>;
  let modal: jasmine.SpyObj<ModalService>;
  let component: ScheduleSettings;

  beforeEach(() => {
    api = jasmine.createSpyObj<HolidayService>('HolidayService', ['getAll', 'loadFromNager']);
    api.getAll.and.returnValue(of([holiday('a', `${current}-12-31`), holiday('b', `${next}-01-01`)]));
    api.loadFromNager.and.returnValue(of(undefined));
    modal = jasmine.createSpyObj<ModalService>('ModalService', ['open']);

    TestBed.configureTestingModule({
      providers: [
        { provide: HolidayService, useValue: api },
        { provide: ScheduleService, useValue: { getAll: () => of([]), getAssignments: () => of([]) } },
        { provide: TenantContextService, useValue: { currentTenantId: () => 't1' } },
        { provide: ModalService, useValue: modal },
        { provide: ConfirmService, useValue: {} },
        { provide: NotificationService, useValue: { success: () => undefined, error: () => undefined } },
        { provide: TranslocoService, useValue: { translate: (key: string) => key } },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } },
      ],
    });
    component = TestBed.runInInjectionContext(() => new ScheduleSettings());
    component.ngOnInit();
  });

  const shown = () => component.yearHolidays().map((h) => h.id);

  it('empieza en el año actual y enseña solo los del año elegido', () => {
    expect(shown()).toEqual(['a']);
    component.holidayYear.set(next);
    expect(shown()).toEqual(['b']);
  });

  it('importa el año elegido, no el actual', () => {
    component.holidayYear.set(next);
    component.importHolidays();
    expect(api.loadFromNager).toHaveBeenCalledOnceWith('t1', next);
  });

  it('ofrece también los años que ya tienen festivos', () => {
    component.holidays.set([holiday('c', '2020-01-01')]);
    expect(component.holidayYears()).toEqual([2020, current - 1, current, next, current + 2]);
  });

  it('salta al año del festivo recién creado', () => {
    modal.open.and.returnValue(of(holiday('b', `${next}-01-01`)));
    component.showHolidayForm();
    expect(component.holidayYear()).toBe(next);
    expect(shown()).toEqual(['b']);
  });
});
