import { Component, OnDestroy, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { aiErrorDetail } from '../../core/http/ai-errors';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { SkeletonComponent } from 'boneyard-js/angular';
import { TuiButton, TuiDataList, TuiDropdown, TuiTextfield } from '@taiga-ui/core';
import { TuiBadge, TuiButtonLoading, TuiTextarea } from '@taiga-ui/kit';
import { Subscription, catchError, forkJoin, map, of, switchMap } from 'rxjs';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';

import { MenuService } from '../../core/api/services/menu.api';
import { MealService } from '../../core/api/services/meal.api';
import { MenuStreamService, MenuUpdateEvent } from '../../core/api/services/menu-stream.service';
import { ShoppingListService } from '../../core/api/services/shopping-list.api';
import { UserTenantRoleService } from '../../core/api/services/user-tenant-role.api';
import { DiaryService } from '../../core/api/services/diary.api';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { AuthService } from '../../core/auth/auth.service';
import { BrandingStore } from '../../core/branding/branding.store';
import { ModalService, NotificationService } from '../../core/ui';

import { Menu } from '../../core/api/models/menu.model';
import { Meal } from '../../core/api/models/meal.model';
import { DiaryEntryDto, DiaryEntryRequest, DiaryStatus } from '../../core/api/models/diary.model';
import { MealExchangeDto } from '../../core/api/models/exchange.model';
import { emptyPage } from '../../core/api/models/page.model';
import { UserTenantProfileFixedMealsDto } from '../../core/api/models/user.model';
import { EmptyState } from '../../shared/ui/empty-state';
import { LiveIndicator } from '../../shared/ui/live-indicator';
import { patientMenuName } from '../../shared/utils/menu-name';
import { MEAL_HOURS, MEAL_LABELS, todayDayKey } from './diet-agenda';
import { DietDayView } from './diet-day-view';
import { PatientExchangesService } from './exchanges/patient-exchanges.service';
import { EquivalentsDialog, EquivalentsDialogData } from './exchanges/equivalents.dialog';
import { ExchangeSelection, formatExchangeAmount, swapItems } from './exchanges/exchange-format';


const SUPERMARKETS = [
  { value: 'MERCADONA', label: 'Mercadona' },
  { value: 'CARREFOUR', label: 'Carrefour' },
  { value: 'LIDL', label: 'Lidl' },
  { value: 'ALCAMPO', label: 'Alcampo' },
  { value: 'DIA', label: 'Dia' },
  { value: 'EL_CORTE_INGLES', label: 'El Corte Inglés' },
  { value: 'ALDI', label: 'Aldi' },
  { value: 'EROSKI', label: 'Eroski' },
  { value: 'CONSUM', label: 'Consum' },
  { value: 'HIPERCOR', label: 'Hipercor' },
  { value: 'MASYMAS', label: 'Mas y Mas' },
];

interface DiaryRowVm {
  mealId: string;
  mealType: string;
  description: string;
  status: DiaryStatus | null;
  notes: string;
  photoUrl: string | null;
  photoName: string | null;
  saving: boolean;
  /** Raciones de la comida: con ellas, una comida cambiada puede elegir su equivalente. */
  exchanges: MealExchangeDto[];
  /** «Pan integral · 60 g»: el equivalente elegido o el que ya tenía el registro. */
  swapLabel: string | null;
}

@Component({
  selector: 'app-my-diet',
  standalone: true,
  imports: [RouterModule, FormsModule, TranslocoDirective, SkeletonComponent, EmptyState, LiveIndicator, DietDayView, TuiDropdown, TuiDataList, TuiButton, TuiButtonLoading, TuiBadge, TuiTextfield, TuiTextarea],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './my-diet.page.html',
})
export default class MyDietPage implements OnInit, OnDestroy {
  private readonly menuService = inject(MenuService);
  private readonly mealService = inject(MealService);
  private readonly userTenantRoleService = inject(UserTenantRoleService);
  private readonly menuStream = inject(MenuStreamService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly authService = inject(AuthService);
  private readonly transloco = inject(TranslocoService);
  private readonly brandingStore = inject(BrandingStore);
  private readonly shoppingListService = inject(ShoppingListService);
  private readonly diaryService = inject(DiaryService);
  private readonly router = inject(Router);
  private readonly notify = inject(NotificationService);
  private readonly modal = inject(ModalService);
  private readonly patientExchanges = inject(PatientExchangesService);

  /** El botón de generar lista solo aparece si la clínica tiene la IA activa. */
  readonly isAiEnabled = this.brandingStore.aiEnabled;
  readonly supermarkets = SUPERMARKETS;
  readonly supermarketMenuOpen = signal(false);
  readonly generatingList = signal(false);

  readonly todayKey = todayDayKey();

  loading = signal(true);
  menu = signal<Menu | null>(null);
  meals = signal<Meal[]>([]);
  fixedMeals = signal<UserTenantProfileFixedMealsDto | null>(null);
  readonly downloadingPdf = signal(false);

  /** Canal SSE conectado: se muestra la pastilla "en directo". */
  readonly live = signal(false);
  protected readonly menuName = patientMenuName;
  /** En pausa o de alta: el plan se consulta, pero no se registra nada. */
  protected readonly readOnly = this.tenantCtx.isReadOnlyPatient;
  private streamSub?: Subscription;
  private streamedMenuId: string | null = null;
  private reloadTimer?: ReturnType<typeof setTimeout>;

  readonly hasFixedMeals = computed(() => {
    const fixed = this.fixedMeals();
    return !!fixed && !!(fixed.breakfast || fixed.lunch || fixed.snack);
  });

  /** Hay dieta si existe un menú activo o pautas fijas que mostrar. */
  readonly hasDiet = computed(() => !!this.menu() || this.hasFixedMeals());

  readonly observations = computed(() => this.fixedMeals()?.observations?.trim() || null);

  /** Fecha local del diario, `YYYY-MM-DD`. */
  readonly todayIso = this.isoDate(new Date());
  readonly diaryStatuses: DiaryStatus[] = ['DONE', 'PARTIAL', 'SWAPPED', 'SKIPPED'];

  /** Registros ya guardados hoy, por `mealId`. */
  readonly todayDiary = signal<DiaryEntryDto[]>([]);
  readonly draftStatus = signal<Record<string, DiaryStatus>>({});
  readonly draftNotes = signal<Record<string, string>>({});
  readonly draftPhotos = signal<Record<string, File | null>>({});
  readonly savingDiary = signal<Record<string, boolean>>({});
  /**
   * Equivalente elegido por comida. `null` = el paciente lo quitó; ausente = se
   * conservan los ítems que ya tenía el registro.
   */
  readonly draftSwap = signal<Record<string, ExchangeSelection | null>>({});

  /** Comidas de hoy (las que se registran en el diario). */
  private readonly todayMeals = computed(() =>
    this.meals().filter((meal) => meal.dayOfWeek?.toUpperCase() === this.todayKey)
  );

  /** Raciones de las comidas de hoy, por `mealId` (vacío si el centro no ofrece intercambios). */
  private readonly todayExchanges = toSignal(
    toObservable(computed(() => ({ ids: this.todayMeals().map((meal) => meal.id), enabled: this.patientExchanges.enabled() }))).pipe(
      switchMap(({ ids, enabled }) =>
        !enabled || ids.length === 0
          ? of({} as Record<string, MealExchangeDto[]>)
          : forkJoin(ids.map((id) => this.patientExchanges.mealExchanges(id))).pipe(
              map((lists) => Object.fromEntries(ids.map((id, index) => [id, lists[index]])))
            )
      )
    ),
    { initialValue: {} as Record<string, MealExchangeDto[]> }
  );

  /**
   * Comidas del menú de hoy que se pueden registrar en el diario. Las pautas
   * fijas ("todos los días") no tienen `mealId` real y quedan fuera.
   */
  readonly diaryRows = computed<DiaryRowVm[]>(() => {
    const saved = this.todayDiary();
    return this.todayMeals()
      .slice()
      .sort((a, b) => (MEAL_HOURS[a.mealType] ?? 99) - (MEAL_HOURS[b.mealType] ?? 99))
      .map((meal) => {
        const existing = saved.find((item) => item.mealId === meal.id);
        return {
          mealId: meal.id,
          mealType: meal.mealType,
          description: meal.description ?? '',
          status: this.draftStatus()[meal.id] ?? existing?.status ?? null,
          notes: this.draftNotes()[meal.id] ?? existing?.notes ?? '',
          photoUrl: existing?.photoUrl ?? null,
          photoName: this.draftPhotos()[meal.id]?.name ?? null,
          saving: this.savingDiary()[meal.id] === true,
          exchanges: this.todayExchanges()[meal.id] ?? [],
          swapLabel: this.swapLabel(meal.id, existing),
        };
      });
  });

  ngOnInit() {
    this.load();
  }

  ngOnDestroy(): void {
    clearTimeout(this.reloadTimer);
    this.disconnectStream();
  }

  /**
   * (Re)suscribe al stream del menú activo. No hace nada si ya se está
   * escuchando ese mismo menú, así que es seguro llamarlo tras cada recarga.
   */
  private syncStream(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const menuId = this.menu()?.id ?? null;

    if (!tenantId || !menuId) {
      this.disconnectStream();
      return;
    }
    if (this.streamedMenuId === menuId) return;

    this.disconnectStream();
    this.streamedMenuId = menuId;
    this.streamSub = this.menuStream
      .streamMenu(menuId, tenantId, {
        onConnectionChange: (connected) => this.live.set(connected),
      })
      .subscribe({
        next: (event) => this.onMenuUpdate(event),
        error: () => this.live.set(false),
      });
  }

  private disconnectStream(): void {
    this.streamSub?.unsubscribe();
    this.streamSub = undefined;
    this.streamedMenuId = null;
    this.live.set(false);
  }

  /**
   * Al recibir un cambio se recarga la dieta. Si el menú se ha borrado, o el
   * nutricionista activa otro, `load()` recalcula el menú activo y `syncStream()`
   * se resuscribe al nuevo (o a ninguno).
   */
  private onMenuUpdate(event: MenuUpdateEvent): void {
    if (event.reason === 'CONNECTED') return;
    // Pequeño debounce: una sola acción puede emitir varios eventos seguidos
    // (p. ej. un intercambio de comidas emite dos `MEAL_UPDATED`).
    clearTimeout(this.reloadTimer);
    this.reloadTimer = setTimeout(() => this.load(true), 250);
  }

  /** Genera la lista del menú activo y salta a la pantalla de la lista. */
  generateShoppingList(supermarket: string) {
    this.supermarketMenuOpen.set(false);
    const tenantId = this.tenantCtx.currentTenantId();
    const active = this.menu();
    if (!tenantId || !active) return;

    this.generatingList.set(true);
    this.shoppingListService.generateFromMenu(tenantId, active.id, { supermarket }).subscribe({
      next: () => {
        this.generatingList.set(false);
        this.router.navigate(['/shopping-lists']);
      },
      error: (err: HttpErrorResponse) => {
        this.generatingList.set(false);
        this.notify.error(aiErrorDetail(err) ?? this.transloco.translate('shopping_list.generation_error'));
      },
    });
  }

  mealLabel(mealType: string): string {
    return this.transloco.translate(`diet_detail.meal_types.${mealType.toLowerCase()}`, {
      defaultValue: MEAL_LABELS[mealType.toUpperCase()] ?? mealType,
    });
  }

  /**
   * Descarga el PDF de la dieta activa. El backend devuelve una URL prefirmada
   * (no los bytes); se abre con un enlace temporal, como en el detalle del menú.
   */
  downloadPdf(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const active = this.menu();
    if (!tenantId || !active) return;

    this.downloadingPdf.set(true);
    this.menuService.getPdf(tenantId, active.id).subscribe({
      next: (pdf) => {
        const anchor = document.createElement('a');
        anchor.href = pdf.url;
        anchor.target = '_blank';
        anchor.rel = 'noopener';
        anchor.download = 'dieta.pdf';
        anchor.click();
        this.downloadingPdf.set(false);
      },
      error: () => this.downloadingPdf.set(false),
    });
  }

  // ── Diario de hoy ──────────────────────────────────────────────────────────

  private isoDate(date: Date): string {
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return local.toISOString().split('T')[0];
  }

  loadTodayDiary(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.authService.user()?.id;
    if (!tenantId || !userId) return;

    this.diaryService
      .list(tenantId, userId, this.todayIso, this.todayIso)
      .pipe(catchError(() => of([] as DiaryEntryDto[])))
      .subscribe((entries) => this.todayDiary.set(entries ?? []));
  }

  setDiaryStatus(mealId: string, status: DiaryStatus): void {
    this.draftStatus.update((drafts) => ({ ...drafts, [mealId]: status }));
  }

  setDiaryNotes(mealId: string, notes: string): void {
    this.draftNotes.update((drafts) => ({ ...drafts, [mealId]: notes }));
  }

  onDiaryPhotoSelected(mealId: string, event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    this.draftPhotos.update((photos) => ({ ...photos, [mealId]: file }));
  }

  saveDiaryEntry(row: DiaryRowVm): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.authService.user()?.id;
    if (!tenantId || !userId || !row.status) return;

    const existing = this.todayDiary().find((item) => item.mealId === row.mealId);
    const request: DiaryEntryRequest = {
      mealId: row.mealId,
      status: row.status,
      notes: row.notes.trim() || null,
    };
    // Cambiada: lo que comió en su lugar (el equivalente elegido o el que ya tenía).
    if (row.status === 'SWAPPED') {
      const draft = this.draftSwap()[row.mealId];
      const items = draft === undefined ? swapItems(null, existing?.status === 'SWAPPED' ? existing.items : null) : swapItems(draft, null);
      if (items) request.items = items;
    }
    const photo = this.draftPhotos()[row.mealId] ?? null;

    this.savingDiary.update((drafts) => ({ ...drafts, [row.mealId]: true }));
    this.diaryService.registerWithPhoto(tenantId, userId, this.todayIso, request, photo).subscribe({
      next: (entry) => {
        this.todayDiary.update((entries) => [
          ...entries.filter((item) => item.mealId !== row.mealId),
          entry,
        ]);
        this.draftPhotos.update((photos) => ({ ...photos, [row.mealId]: null }));
        this.draftSwap.update((drafts) => {
          const next = { ...drafts };
          delete next[row.mealId];
          return next;
        });
        this.savingDiary.update((drafts) => ({ ...drafts, [row.mealId]: false }));
        this.notify.success(this.transloco.translate('diary.saved'));
      },
      error: () => {
        this.savingDiary.update((drafts) => ({ ...drafts, [row.mealId]: false }));
        this.notify.error(this.transloco.translate('diary.save_error'));
      },
    });
  }

  /**
   * Elige con qué equivalente se sustituyó la comida. Con varios grupos el
   * diálogo deja cambiar de grupo. Si no había nota, se rellena con «Cambiado
   * por …» para que el profesional lo lea de un vistazo.
   */
  pickEquivalent(row: DiaryRowVm): void {
    if (row.exchanges.length === 0) return;
    this.modal
      .open<ExchangeSelection | undefined, EquivalentsDialogData>(EquivalentsDialog, {
        label: this.transloco.translate('exchanges.choose_equivalent'),
        size: 'm',
        data: { exchanges: row.exchanges, selectable: true },
      })
      .subscribe((selection) => {
        if (!selection) return;
        this.draftSwap.update((drafts) => ({ ...drafts, [row.mealId]: selection }));
        if (!row.notes.trim()) {
          this.setDiaryNotes(row.mealId, this.transloco.translate('exchanges.swap_note', { food: selection.equivalent.foodName }));
        }
      });
  }

  removeEquivalent(mealId: string): void {
    this.draftSwap.update((drafts) => ({ ...drafts, [mealId]: null }));
  }

  private swapLabel(mealId: string, existing: DiaryEntryDto | undefined): string | null {
    const lang = this.transloco.getActiveLang();
    const draft = this.draftSwap()[mealId];
    if (draft) return `${draft.equivalent.foodName} · ${formatExchangeAmount(draft.grams, lang)} g`;
    if (draft === null || existing?.status !== 'SWAPPED') return null;
    const items = (existing.items ?? []).filter((item) => !!item.foodId);
    if (items.length === 0) return null;
    return items
      .map((item) => (item.quantityG ? `${item.foodName} · ${formatExchangeAmount(item.quantityG, lang)} g` : item.foodName))
      .join(', ');
  }

  diaryStatusLabel(status: DiaryStatus): string {
    return this.transloco.translate(`diary.status_${status.toLowerCase()}`);
  }

  diaryStatusClass(status: DiaryStatus): string {
    switch (status) {
      case 'DONE':
        return 'bg-ok/10 text-ok border-ok/30';
      case 'PARTIAL':
        return 'bg-warn/10 text-warn-text border-warn/30';
      case 'SWAPPED':
        return 'bg-info/10 text-info border-info/30';
      default:
        return 'bg-err/10 text-err-text border-err/30';
    }
  }

  diaryStatusAppearance(status: DiaryStatus): 'positive' | 'warning' | 'info' | 'negative' {
    switch (status) {
      case 'DONE':
        return 'positive';
      case 'PARTIAL':
        return 'warning';
      case 'SWAPPED':
        return 'info';
      default:
        return 'negative';
    }
  }

  /**
   * Carga la dieta. `silent` se usa en los refrescos por SSE: evita volver a
   * mostrar el skeleton cuando ya hay contenido en pantalla.
   */
  private load(silent = false) {
    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.authService.user()?.id;
    if (!tenantId || !userId) {
      this.loading.set(false);
      return;
    }

    if (!silent) this.loading.set(true);
    forkJoin({
      menus: this.menuService
        .history(tenantId, userId)
        .pipe(catchError(() => of(emptyPage<Menu>()))),
      fixed: this.userTenantRoleService
        .getPatientFixedMeals(tenantId, userId)
        .pipe(catchError(() => of(null))),
    }).subscribe({
      next: ({ menus, fixed }) => {
        this.fixedMeals.set(fixed);
        const active = (menus?.content ?? []).find((m) => m.isActive || m.active) ?? null;
        this.menu.set(active);
        this.syncStream();
        this.loadTodayDiary();

        if (!active) {
          this.meals.set([]);
          this.loading.set(false);
          return;
        }

        if (active.meals && active.meals.length > 0) {
          this.meals.set(active.meals);
          this.loading.set(false);
          return;
        }

        this.mealService.getByMenuId(tenantId, active.id).subscribe({
          next: (result) => {
            this.meals.set(result?.content ?? []);
            this.loading.set(false);
          },
          error: () => {
            this.meals.set([]);
            this.loading.set(false);
          },
        });
      },
      error: () => this.loading.set(false),
    });
  }
}
