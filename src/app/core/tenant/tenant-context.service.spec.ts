import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { AuthService } from '../auth/auth.service';
import { TenantService } from '../api/services/tenant.api';
import { AppUserDto, ClinicalStatus, TenantMembershipDto, UserType } from '../api/models/user.model';
import { TenantContextService } from './tenant-context.service';

describe('TenantContextService · estado clínico', () => {
  const auth = {
    user: signal<AppUserDto | null>(null),
    selectedTenant: signal<TenantMembershipDto | null>(null),
    isSuperAdmin: () => false,
  };
  let ctx: TenantContextService;

  function signIn(userType: UserType, clinicalStatus: ClinicalStatus | null): void {
    const membership: TenantMembershipDto = {
      tenantId: 't1',
      tenantName: 'Centro',
      roleCode: userType === 'PATIENT' ? 'PATIENT' : 'NUTRITIONIST',
      permissions: [],
      userType,
      clinicalStatus,
    };
    auth.user.set({ id: 'u1', memberships: [membership] } as unknown as AppUserDto);
    auth.selectedTenant.set(membership);
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: TenantService, useValue: { getProfile: () => of(null) } },
      ],
    });
    ctx = TestBed.inject(TenantContextService);
  });

  it('paciente en pausa, de alta o en abandono: solo lectura', () => {
    for (const status of ['PAUSED', 'DISCHARGED', 'DROPPED_OUT'] as const) {
      signIn('PATIENT', status);
      expect(ctx.clinicalStatus()).toBe(status);
      expect(ctx.isReadOnlyPatient()).withContext(status).toBeTrue();
    }
  });

  it('paciente activo o en alta en curso: puede escribir', () => {
    for (const status of ['ACTIVE', 'ONBOARDING'] as const) {
      signIn('PATIENT', status);
      expect(ctx.isReadOnlyPatient()).withContext(status).toBeFalse();
    }
  });

  it('el staff no tiene estado clínico aunque la membresía lo traiga', () => {
    signIn('STAFF', 'PAUSED');
    expect(ctx.clinicalStatus()).toBeNull();
    expect(ctx.isReadOnlyPatient()).toBeFalse();
  });

  it('solo el paciente activo o en alta en curso escribe sus propios datos', () => {
    const expected: [ClinicalStatus | null, boolean][] = [
      ['ACTIVE', true],
      ['ONBOARDING', true],
      ['PAUSED', false],
      ['DISCHARGED', false],
      ['DROPPED_OUT', false],
    ];
    for (const [status, canWrite] of expected) {
      signIn('PATIENT', status);
      expect(ctx.isPatient()).toBeTrue();
      expect(ctx.canWriteOwnData()).withContext(String(status)).toBe(canWrite);
    }
  });

  it('el staff no escribe «datos propios» de paciente', () => {
    signIn('STAFF', null);
    expect(ctx.isPatient()).toBeFalse();
    expect(ctx.canWriteOwnData()).toBeFalse();
  });
});
