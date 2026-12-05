import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { TenantService } from '../api/services/tenant.api';
import { Tenant } from '../api/models/tenant.model';
import { CLINICAL_STATUS_READ_ONLY, ClinicalStatus } from '../api/models/user.model';

@Injectable({ providedIn: 'root' })
export class TenantContextService {
  private readonly authService = inject(AuthService);
  private readonly tenantService = inject(TenantService);

  // The tenantId derived from selectedTenant
  currentTenantId = computed(() => this.authService.selectedTenant()?.tenantId ?? null);

  // Full tenant profile (fetched from API) for the active tenant
  tenantProfile = signal<Tenant | null>(null);

  constructor() {
    effect(() => {
      const id = this.currentTenantId();
      if (id) {
        this.tenantService.getProfile(id).subscribe((profile) => {
          this.tenantProfile.set(profile);
        });
      } else {
        this.tenantProfile.set(null);
      }
    });
  }

  isAdminTenant = computed(() => this.tenantProfile()?.adminTenant ?? false);

  /** Superadministrador de plataforma: entra en cualquier centro sin membresía. */
  isSuperAdmin = computed(() => this.authService.isSuperAdmin());

  currentMembership = computed(() => {
    const user = this.authService.user();
    const id = this.currentTenantId();
    if (!user || !id) return null;
    // El superadmin no figura en `memberships`: su centro activo es la
    // membresía sintética que fabrica `AuthService` al entrar.
    if (user.superAdmin) return this.authService.selectedTenant();
    return user.memberships.find(m => m.tenantId === id) || null;
  });

  /** Estado clínico del usuario en el centro activo, si es paciente. */
  clinicalStatus = computed<ClinicalStatus | null>(() => {
    const membership = this.currentMembership();
    return membership?.userType === 'PATIENT' ? (membership.clinicalStatus ?? null) : null;
  });

  /**
   * Paciente en pausa, de alta o en abandono: el backend rechaza sus
   * escrituras con 403, así que la interfaz no debe ofrecerlas.
   */
  isReadOnlyPatient = computed(() => {
    const status = this.clinicalStatus();
    return status !== null && CLINICAL_STATUS_READ_ONLY.includes(status);
  });

  /** El usuario es paciente en el centro activo. */
  isPatient = computed(() => this.currentMembership()?.userType === 'PATIENT');

  /**
   * El paciente puede escribir sobre sus propios datos (agua, diario,
   * mediciones, chat, formularios, consentimiento, citas).
   *
   * Esas escrituras no llevan código de permiso: el backend las autoriza por
   * ser del propio usuario (acceso propio) y las rechaza en los estados de solo
   * lectura. Es la excepción documentada a «toda mutación lleva un permiso»
   * (`architecture.md`).
   */
  canWriteOwnData = computed(() => this.isPatient() && !this.isReadOnlyPatient());

  permissions = computed(() => {
    const membership = this.currentMembership();
    return new Set(membership?.permissions || []);
  });

  hasPermission(permissionCode: string): boolean {
    // El backend le pasa todos los chequeos de permiso, también los globales,
    // y su membresía sintética no lleva ninguno del que tirar.
    if (this.isSuperAdmin()) return true;
    return this.permissions().has(permissionCode);
  }
}
