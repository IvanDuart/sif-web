import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  viewChild,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { TuiButton } from '@taiga-ui/core';
import { TuiButtonLoading } from '@taiga-ui/kit';
import Keycloak from 'keycloak-js';

import { BootStatusService } from './boot-status.service';

/**
 * Pantalla para cuando la app no puede arrancar: el perfil no carga tras los
 * reintentos, o la cuenta no pertenece a ningún centro. Siempre deja una salida
 * (reintentar o cerrar sesión) en lugar de una pantalla en blanco.
 *
 * Se pinta desde `App`, fuera del `Shell`: sin perfil no hay menú ni marca del
 * centro, así que usa solo los tokens neutros de la Guía.
 */
@Component({
  selector: 'app-boot-error',
  imports: [TranslocoDirective, TuiButton, TuiButtonLoading],
  templateUrl: './boot-error.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BootError {
  private readonly keycloak = inject(Keycloak, { optional: true });
  protected readonly boot = inject(BootStatusService);

  protected readonly noTenant = computed(() => this.boot.status() === 'no_tenant');

  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  constructor() {
    // El foco va al título para que el lector de pantalla lo lea al aparecer.
    // Con un efecto y no en `ngAfterViewInit`: `*transloco` pinta el contenido
    // cuando cargan las traducciones, que puede ser después.
    effect(() => this.heading()?.nativeElement.focus());
  }

  protected retry(): void {
    void this.boot.retry();
  }

  protected logout(): void {
    void this.keycloak?.logout();
  }
}
