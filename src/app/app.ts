import { ChangeDetectionStrategy, Component, effect, inject } from '@angular/core';
import { NgComponentOutlet } from '@angular/common';
import { NavigationEnd, NavigationError, Router, RouterOutlet } from '@angular/router';
import { TuiRoot } from '@taiga-ui/core';
import { filter, take } from 'rxjs';

import { OverlayLayerService } from './layout/overlay-layer.service';
import { BootError } from './core/boot/boot-error';
import { BootStatusService } from './core/boot/boot-status.service';
import { hideBootSplash } from './core/boot/boot-splash';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, TuiRoot, NgComponentOutlet, BootError],
  templateUrl: './app.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App {
  protected readonly overlay = inject(OverlayLayerService);
  protected readonly boot = inject(BootStatusService);

  constructor() {
    // La pantalla de arranque se va con la primera pantalla real…
    inject(Router)
      .events.pipe(
        filter((event) => event instanceof NavigationEnd || event instanceof NavigationError),
        take(1),
      )
      .subscribe(() => hideBootSplash());

    // …o con la de error, si el arranque no puede completarse.
    effect(() => {
      if (this.boot.failed()) hideBootSplash();
    });
  }
}
