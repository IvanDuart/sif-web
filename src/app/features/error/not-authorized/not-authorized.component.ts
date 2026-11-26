import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { TuiButton } from '@taiga-ui/core';
import { map } from 'rxjs';

@Component({
  selector: 'app-not-authorized',
  standalone: true,
  imports: [RouterModule, TranslocoDirective, TuiButton],
  templateUrl: './not-authorized.component.html'
})
export class NotAuthorizedComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly reason = toSignal(this.route.queryParamMap.pipe(map((params) => params.get('reason'))));

  /** `?reason=consent`: el paciente tiene pendiente el consentimiento del centro. */
  readonly consentPending = computed(() => this.reason() === 'consent');
}
