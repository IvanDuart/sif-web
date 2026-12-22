import { Component, input, ChangeDetectionStrategy } from '@angular/core';

@Component({
  selector: 'app-page-header',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  templateUrl: './page-header.html'
})
export class PageHeader {
  title = input.required<string>();
  description = input<string>();
}
