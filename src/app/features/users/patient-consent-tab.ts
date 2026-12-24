import { Component, computed, effect, inject, input, signal, ChangeDetectionStrategy } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { TuiButton } from '@taiga-ui/core';
import { TuiBadge } from '@taiga-ui/kit';
import { TuiTable } from '@taiga-ui/addon-table';

import { ConsentService } from '../../core/api/services/consent.api';
import {
  ConsentCurrentDocument,
  PatientConsent,
  PatientConsentState,
  patientConsentState,
} from '../../core/api/models/consent.model';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { EmptyState } from '../../shared/ui/empty-state';
import { formatInstantWithTime } from '../../shared/utils/date';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';

type BadgeAppearance = 'positive' | 'warning' | 'neutral';

/**
 * Ficha del paciente → Consentimiento (Fase 1C · C1).
 *
 * Estado actual + historial de `GET /users/{userId}/consents`, que ya incluye
 * las revocaciones. Solo lectura: el paciente acepta o revoca desde su app.
 */
@Component({
  selector: 'app-patient-consent-tab',
  standalone: true,
  imports: [TranslocoDirective, TuiButton, TuiBadge, TuiTable, EmptyState],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './patient-consent-tab.html',
})
export class PatientConsentTab {
  private readonly consentService = inject(ConsentService);
  private readonly tenantCtx = inject(TenantContextService);

  userId = input.required<string>();

  readonly consents = signal<PatientConsent[]>([]);
  readonly currentDocument = signal<ConsentCurrentDocument | null>(null);
  readonly loading = signal(true);
  readonly loadError = signal(false);

  private loadedUserId: string | null = null;

  readonly state = computed<PatientConsentState>(() =>
    patientConsentState(this.consents(), this.currentDocument()?.id ?? null)
  );
  readonly latest = computed(() => this.consents()[0] ?? null);

  /** Aceptó una versión anterior a la vigente: tiene que volver a aceptar. */
  readonly outdated = computed(() => {
    const latest = this.latest();
    const current = this.currentDocument();
    return (
      !!latest &&
      !latest.revokedAt &&
      !!current &&
      latest.consentDocumentId !== current.id
    );
  });

  readonly formatInstant = formatInstantWithTime;

  constructor() {
    effect(() => {
      const userId = this.userId();
      if (!userId || userId === this.loadedUserId) return;
      this.loadedUserId = userId;
      this.load();
    });
  }

  load(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.userId();
    if (!tenantId || !userId) return;

    this.loading.set(true);
    this.loadError.set(false);
    forkJoin({
      consents: this.consentService
        .listUserConsents(tenantId, userId)
        .pipe(catchError(() => of([] as PatientConsent[]))),
      // `GET /consent/current` lo puede consultar cualquier miembro y nos da
      // la versión vigente del centro, no la aceptación del paciente.
      current: this.consentService
        .getCurrent(tenantId)
        .pipe(catchError(() => of(null))),
    }).subscribe({
      next: ({ consents, current }) => {
        this.consents.set(consents ?? []);
        this.currentDocument.set(current?.document ?? null);
        this.loading.set(false);
      },
      error: () => {
        this.consents.set([]);
        this.currentDocument.set(null);
        this.loading.set(false);
        this.loadError.set(true);
      },
    });
  }

  stateAppearance(state: PatientConsentState): BadgeAppearance {
    switch (state) {
      case 'ACCEPTED':
        return 'positive';
      case 'REVOKED':
        return 'warning';
      default:
        return 'neutral';
    }
  }

  stateLabelKey(state: PatientConsentState): string {
    return `consent.patient_state_${state.toLowerCase()}`;
  }

  rowAppearance(consent: PatientConsent): BadgeAppearance {
    return consent.revokedAt ? 'warning' : 'positive';
  }

  rowLabelKey(consent: PatientConsent): string {
    return consent.revokedAt ? 'consent.history_revoked' : 'consent.history_accepted';
  }
}
