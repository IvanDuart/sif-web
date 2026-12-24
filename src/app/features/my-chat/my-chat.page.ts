import { Component, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { TuiButton } from '@taiga-ui/core';
import { TuiBadge, TuiButtonLoading } from '@taiga-ui/kit';

import { ChatThreadService } from '../../core/api/services/chat-thread.api';
import { ChatThreadDto } from '../../core/api/models/chat.model';
import { problemDetailCode } from '../../core/http/error.interceptor';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { PageHeader } from '../../shared/ui/page-header';
import { EmptyState } from '../../shared/ui/empty-state';

/**
 * Entrada del chat del paciente (`/my-chat`). El paciente tiene un hilo, con su
 * nutricionista titular: si existe se abre directamente; si no, se ofrece
 * «Escribir a mi nutricionista», que lo crea (`POST /chat/threads {}`,
 * idempotente). Con más de uno (cambio de titular) se listan.
 */
@Component({
  selector: 'app-my-chat',
  standalone: true,
  imports: [DatePipe, RouterLink, TranslocoDirective, TuiBadge, TuiButton, TuiButtonLoading, PageHeader, EmptyState],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './my-chat.page.html',
})
export default class MyChatPage implements OnInit {
  private readonly chatThreads = inject(ChatThreadService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly router = inject(Router);

  readonly state = signal<'loading' | 'error' | 'ready'>('loading');
  readonly threads = signal<ChatThreadDto[]>([]);
  readonly creating = signal(false);
  readonly createErrorKey = signal<string | null>(null);
  /** En pausa o de alta no se escribe (el backend lo rechaza). */
  readonly canWrite = this.tenantCtx.canWriteOwnData;

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.state.set('loading');
    this.chatThreads.list(tenantId, { archived: false, page: 0, size: 20 }).subscribe({
      next: (page) => {
        const threads = page?.content ?? [];
        if (threads.length === 1) {
          // `replaceUrl`: «atrás» desde la conversación no vuelve a rebotar aquí.
          void this.router.navigate(['/my-chat', threads[0].id], { replaceUrl: true });
          return;
        }
        this.threads.set(threads);
        this.state.set('ready');
      },
      error: () => this.state.set('error'),
    });
  }

  startConversation(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId || this.creating()) return;
    this.creating.set(true);
    this.createErrorKey.set(null);
    // Cuerpo vacío: el backend resuelve el titular y devuelve el hilo si ya existe.
    this.chatThreads.create(tenantId, {}, true).subscribe({
      next: (thread) => {
        this.creating.set(false);
        void this.router.navigate(['/my-chat', thread.id]);
      },
      error: (error: HttpErrorResponse) => {
        this.creating.set(false);
        const code = problemDetailCode(error) ?? '';
        this.createErrorKey.set(
          code.includes('chat_no_assigned_nutritionist') ? 'my_chat.no_nutritionist' : 'my_chat.create_error'
        );
      },
    });
  }

  nutritionistName(thread: ChatThreadDto): string {
    return `${thread.nutritionist?.firstName ?? ''} ${thread.nutritionist?.lastName ?? ''}`.trim();
  }
}
