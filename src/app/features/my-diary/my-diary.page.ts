import { Component, computed, inject, ChangeDetectionStrategy } from '@angular/core';
import { RouterModule } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { TuiButton } from '@taiga-ui/core';

import { AuthService } from '../../core/auth/auth.service';
import { PageHeader } from '../../shared/ui/page-header';
import { PatientDiaryTab } from '../users/patient-diary-tab';

/**
 * «Mi diario» (`/my-diary`): historial del diario alimentario y adherencia del
 * propio paciente. Reutiliza la pestaña de la ficha del staff con sus datos;
 * el registro del día sigue en «Mi dieta».
 */
@Component({
  selector: 'app-my-diary',
  standalone: true,
  imports: [RouterModule, TranslocoDirective, TuiButton, PageHeader, PatientDiaryTab],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div *transloco="let t">
      <app-page-header [title]="t('diary.self_title')" [description]="t('diary.self_subtitle')">
        <a tuiButton appearance="secondary" routerLink="/my-diet">
          <i class="fa-solid fa-pen-to-square mr-2" aria-hidden="true"></i>
          {{ t('diary.self_log_today') }}
        </a>
      </app-page-header>
      @if (userId(); as id) {
        <app-patient-diary-tab [userId]="id" [selfView]="true" />
      }
    </div>
  `,
})
export default class MyDiaryPage {
  private readonly authService = inject(AuthService);
  readonly userId = computed(() => this.authService.user()?.id ?? null);
}
