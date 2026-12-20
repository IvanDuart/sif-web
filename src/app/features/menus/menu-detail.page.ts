import { ChangeDetectionStrategy, Component, OnDestroy, computed, inject, OnInit, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { problemDetailCode } from '../../core/http/error.interceptor';
import { aiErrorDetail } from '../../core/http/ai-errors';
import { EMPTY, Observable, Subscription, forkJoin, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { CdkDrag, CdkDragDrop, CdkDropList } from '@angular/cdk/drag-drop';
import { DatePipe, DecimalPipe, Location } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService, TranslocoPipe } from '@jsverse/transloco';
import { SkeletonComponent } from 'boneyard-js/angular';
import { TuiButton, TuiDropdown, TuiDataList, TuiLink } from '@taiga-ui/core';
import { TuiBadge } from '@taiga-ui/kit';
import { TuiTable } from '@taiga-ui/addon-table';

import { MenuService } from '../../core/api/services/menu.api';
import { MealItemRequest, MealService, UpdateMealRequest, toMealItemRequests } from '../../core/api/services/meal.api';
import { MenuStreamService, MenuUpdateEvent } from '../../core/api/services/menu-stream.service';
import { MenuTemplateService, CreateMealTemplateRequest } from '../../core/api/services/menu-template.api';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { Menu } from '../../core/api/models/menu.model';
import { Meal } from '../../core/api/models/meal.model';
import { IfPermissionDirective } from '../../core/permissions/if-permission.directive';
import { PermissionsService } from '../../core/permissions/permissions.service';
import { NotificationService, ModalService, ConfirmService } from '../../core/ui';
import { MealFormDialog, MealFormDialogInput } from './meal-form.dialog';
import { MenuRenameDialog, MenuRenameDialogInput } from './menu-rename.dialog';
import { TemplateFormDialog, TemplateFormDialogInput } from '../templates/template-form.dialog';
import { BrandingStore } from '../../core/branding/branding.store';
import { ShoppingListService } from '../../core/api/services/shopping-list.api';
import { ShoppingListDialog, ShoppingListDialogInput } from './shopping-list.dialog';
import { ALL_DAYS, MEAL_ORDER, MEAL_TYPES } from './menu.constants';
import { mealsOfDayForAssistant } from './menu-assistant-context';
import { KCAL, MenuNutritionDto, NutrientMap } from '../../core/api/models/food.model';
import { normalizeDayOfWeek, normalizeMealType } from '../../core/api/models/meal-enums';
import { MealCell } from './components/meal-cell';
import { MascotFillService } from '../assistant/mascot/fill/mascot-fill.service';
import type { MascotAction } from '../assistant/mascot/fill/descriptor';
import { MEAL_OPENER } from '../assistant/mascot/fill/surfaces/meal.surface';
import { MEAL_EXCHANGES_OPENER } from '../assistant/mascot/fill/surfaces/meal-exchanges.surface';
import { MealItemsEditor } from './components/meal-items-editor';
import { MealExchangesEditor } from './components/meal-exchanges-editor';
import { LiveIndicator } from '../../shared/ui/live-indicator';
import { isPreconditionRequired, isVersionConflict } from '../../core/api/services/etag-store';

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
] as const;

@Component({
  selector: 'app-menu-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  imports: [TuiLink, DatePipe, DecimalPipe, RouterModule, FormsModule, IfPermissionDirective, TranslocoDirective, TranslocoPipe, SkeletonComponent, MealCell, MealItemsEditor, MealExchangesEditor, LiveIndicator, CdkDrag, CdkDropList, TuiButton, TuiBadge, TuiDropdown, TuiDataList, TuiTable],
  templateUrl: './menu-detail.page.html',
  styleUrls: ['./menu-detail.page.scss'],
})
export default class MenuDetailPage implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly menuService = inject(MenuService);
  private readonly mealService = inject(MealService);
  private readonly menuStream = inject(MenuStreamService);
  private readonly menuTemplateService = inject(MenuTemplateService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly modal = inject(ModalService);
  private readonly transloco = inject(TranslocoService);
  private readonly confirm = inject(ConfirmService);
  private readonly notify = inject(NotificationService);
  private readonly permissionsService = inject(PermissionsService);
  private readonly location = inject(Location);
  private readonly brandingStore = inject(BrandingStore);
  private readonly shoppingListService = inject(ShoppingListService);

  constructor() {
    const fillService = inject(MascotFillService);

    // Mientras la rejilla esté en pantalla, la mascota sabe abrir el diálogo de
    // comida: pulsa el botón de añadir de un hueco libre, como una persona.
    fillService.registerOpener(MEAL_OPENER);
    fillService.registerOpener(MEAL_EXCHANGES_OPENER);

    // Qué menú se está mirando y cómo está la semana: qué días tienen comida y
    // en qué huecos queda sitio. Sin esto el modelo tendría que deducir los
    // huecos libres de la propia rejilla, que no viaja en el contexto.
    fillService.provideExtras('menu', () => {
      const currentMenu = this.menu();
      if (!currentMenu) return null;
      const occupiedByDay: Record<string, string[]> = {};
      const emptySlotsByDay: Record<string, string[]> = {};
      for (const day of this.allDays) {
        const dayMeals = this.groupedMeals().get(day) ?? [];
        const occupied = dayMeals.map((m) => m.mealType);
        occupiedByDay[day] = occupied;
        emptySlotsByDay[day] = this.mealTypes.filter((t) => !occupied.includes(t));
      }
      return {
        menuId: this.menuId,
        isActive: Boolean(currentMenu.isActive),
        totalMeals: this.meals().length,
        occupiedByDay,
        emptySlotsByDay,
      };
    });

    // Los platos de cada día, para que Nuti pueda decir qué se come (no solo
    // qué huecos hay ocupados). Una clave por día: ver mealsOfDayForAssistant.
    for (const day of ALL_DAYS) {
      fillService.provideExtras(`menu_platos_${day}`, () =>
        this.menu() ? mealsOfDayForAssistant(this.groupedMeals().get(day) ?? []) : null,
      );
    }

    // Lo que esta pantalla sabe hacer sin que sea rellenar un formulario: cada
    // acción señala su botón para que la mascota lo pulse delante de la persona.
    const actions: MascotAction[] = [
      {
        id: 'generate_shopping_list',
        description: 'Genera con IA la lista de la compra del menú semanal abierto (por defecto para Mercadona).',
        selector: '[data-mascot-point="generate-shopping-list"]',
        run: () => {
          if (!this.isAiEnabled()) return { ok: false, error: 'La IA no está habilitada en este centro.' };
          this.generateShoppingList('MERCADONA');
          return { ok: true };
        },
      },
      {
        id: 'download_menu_pdf',
        description: 'Descarga en PDF el menú semanal que está en pantalla.',
        selector: '[data-mascot-point="download-pdf"]',
        run: () => {
          this.downloadPdf();
          return { ok: true };
        },
      },
      {
        id: 'print_menu_pdf',
        description: 'Abre el PDF del menú semanal listo para imprimir.',
        selector: '[data-mascot-point="print-pdf"]',
        run: () => {
          this.printPdf();
          return { ok: true };
        },
      },
      {
        id: 'convert_menu_to_template',
        description: 'Abre el diálogo para guardar este menú semanal como plantilla reutilizable.',
        selector: '[data-mascot-point="convert-to-template"]',
        run: () => {
          if (!this.meals().length) return { ok: false, error: 'El menú no tiene comidas todavía.' };
          this.convertToTemplate();
          return { ok: true };
        },
      },
    ];
    for (const action of actions) fillService.registerAction(action);
  }

  menu = signal<Menu | null>(null);
  meals = signal<Meal[]>([]);
  loading = signal(true);
  menuId = '';

  /** Canal SSE conectado: se muestra la pastilla "en directo". */
  readonly live = signal(false);
  private streamSub?: Subscription;
  private reloadTimer?: ReturnType<typeof setTimeout>;
  /** Epoch hasta el que se ignoran ecos de escrituras propias (ver `markLocalMutation`). */
  private suppressRemoteUntil = 0;

  editingMealId = signal<string | null>(null);
  editingDescription = signal<string>('');
  savingInline = signal<boolean>(false);

  allDays = ALL_DAYS;
  mealTypes = MEAL_TYPES;
  nutrition = signal<MenuNutritionDto | null>(null);
  /** Comida cuyo editor de ingredientes está desplegado. Sólo una a la vez. */
  expandedMealId = signal<string | null>(null);
  /** Día cuyo desplegable de "clonar a…" está abierto. */
  copyDayMenuOpen = signal<string | null>(null);
  supermarkets = SUPERMARKETS;
  supermarketMenuOpen = signal(false);
  canManageMeal = computed(() => this.permissionsService.has('MANAGE_MEAL'));
  canManageMenu = computed(() => this.permissionsService.has('MANAGE_MENU'));
  canManageTemplate = computed(() => this.permissionsService.has('MANAGE_TEMPLATE'));
  canViewMenu = computed(() => this.permissionsService.has('VIEW_MENU'));
  /** Planificador por raciones: sólo si el centro lo tiene habilitado. */
  readonly exchangeGroupsEnabled = computed(
    () => this.tenantCtx.tenantProfile()?.preferences?.exchange_groups_enabled === true
  );
  canActivateMenu = computed(() =>
    this.canManageMenu() || this.tenantCtx.currentMembership()?.userType === 'PATIENT'
  );
  downloadingPdf = signal(false);
  printingPdf = signal(false);
  /** Del branding ya resuelto: ni `aiEnabled` ni el modo se vuelven a pedir aquí. */
  isAiEnabled = this.brandingStore.aiEnabled;
  isBedcaMode = this.brandingStore.isBedcaMode;
  generatingList = signal(false);

  groupedMeals = computed(() => {
    const mealMap = new Map<string, Meal[]>();
    for (const day of ALL_DAYS) {
      mealMap.set(day, []);
    }
    for (const meal of this.meals()) {
      const list = mealMap.get(meal.dayOfWeek);
      if (list) {
        list.push(meal);
      }
    }
    for (const [, list] of mealMap) {
      list.sort((a, b) => (MEAL_ORDER[a.mealType] ?? 99) - (MEAL_ORDER[b.mealType] ?? 99));
    }
    return mealMap;
  });

  goBack() {
    this.location.back();
  }

  ngOnInit() {
    this.menuId = this.route.snapshot.paramMap.get('id') || '';
    if (this.menuId) {
      this.loadData();
      this.connectStream();
    }
  }

  ngOnDestroy(): void {
    clearTimeout(this.reloadTimer);
    this.disconnectStream();
  }

  /** Abre el canal SSE del menú para reflejar cambios hechos desde otra pantalla. */
  private connectStream(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId || !this.menuId) return;

    this.disconnectStream();
    this.streamSub = this.menuStream
      .streamMenu(this.menuId, tenantId, {
        onConnectionChange: (connected) => this.live.set(connected),
      })
      .subscribe({
        next: (event) => this.onRemoteUpdate(event),
        error: () => this.live.set(false),
      });
  }

  private disconnectStream(): void {
    this.streamSub?.unsubscribe();
    this.streamSub = undefined;
    this.live.set(false);
  }

  /**
   * Cambio hecho desde otra pantalla. Se recarga para reflejarlo, salvo que sea
   * el eco de una escritura propia o que el usuario esté editando aquí.
   */
  private onRemoteUpdate(event: MenuUpdateEvent): void {
    if (event.reason === 'CONNECTED') return;

    if (event.reason === 'MENU_DELETED') {
      clearTimeout(this.reloadTimer);
      this.disconnectStream();
      this.notify.error(this.transloco.translate('diet_detail.deleted_remote'));
      this.router.navigate(['/menus']);
      return;
    }

    // Pequeño debounce: una sola acción puede emitir varios eventos seguidos
    // (p. ej. un intercambio de comidas emite dos `MEAL_UPDATED`).
    clearTimeout(this.reloadTimer);
    this.reloadTimer = setTimeout(() => this.applyRemoteReload(), 250);
  }

  /** Recarga diferida; se comprueba el estado de edición en el momento de aplicar. */
  private applyRemoteReload(): void {
    if (Date.now() < this.suppressRemoteUntil) return;
    if (this.editingMealId() || this.expandedMealId() || this.savingInline()) return;
    this.loadData();
  }

  /** Marca el inicio de una escritura propia para no recargar por su eco SSE. */
  private markLocalMutation(): void {
    this.suppressRemoteUntil = Date.now() + 2500;
  }

  loadData() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;

    this.loading.set(true);

    this.menuService.getById(tenantId, this.menuId).subscribe({
      next: (m) => {
        this.menu.set(m);
        if (m.meals && m.meals.length > 0) {
          this.meals.set(m.meals);
          this.loading.set(false);
        } else {
          this.mealService.getByMenuId(tenantId, this.menuId).subscribe({
            next: (result) => {
              this.meals.set(result?.content ?? []);
              this.loading.set(false);
            },
            error: () => this.loading.set(false)
          });
        }
      },
      error: () => this.loading.set(false)
    });

    if (this.isBedcaMode()) {
      this.loadNutrition();
      // Etiquetas y unidades de nutriente, una sola vez por sesión.
      this.brandingStore.loadNutrients(tenantId);
    }
  }

  /** Recarga sólo las comidas, sin el parpadeo del skeleton de toda la página. */
  private reloadMeals(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.mealService.getByMenuId(tenantId, this.menuId).subscribe({
      next: result => this.meals.set(result?.content ?? []),
    });
  }

  private loadNutrition(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.menuService.getNutrition(tenantId, this.menuId).subscribe({
      next: result => this.nutrition.set(this.filterNutrition(result)),
      // Sin nutrición la pantalla sigue siendo usable: se ocultan los totales.
      error: () => this.nutrition.set(null),
    });
  }

  /**
   * En modo `MACROS` el backend ya limita los nutrientes, pero se filtra también
   * en cliente para no depender de que la preferencia esté aplicada en todos
   * los entornos.
   */
  private filterNutrition(result: MenuNutritionDto): MenuNutritionDto {
    const allowed = this.brandingStore.visibleNutrientCodes();
    const filterMap = (map: NutrientMap): NutrientMap =>
      allowed
        ? Object.fromEntries(Object.entries(map).filter(([code]) => allowed.includes(code)))
        : map;

    return {
      ...result,
      total: filterMap(result.total),
      // La API devuelve las claves de día en inglés (T6); la rejilla las usa en español.
      days: Object.fromEntries(
        Object.entries(result.days).map(([day, map]) => [normalizeDayOfWeek(day), filterMap(map)])
      ),
      meals: result.meals.map(meal => ({
        ...meal,
        dayOfWeek: normalizeDayOfWeek(meal.dayOfWeek),
        mealType: normalizeMealType(meal.mealType),
        nutrients: filterMap(meal.nutrients),
      })),
    };
  }

  /** Total de kcal del día, del endpoint de nutrición. */
  dayKcal(day: string): number | null {
    return this.nutrition()?.days[day]?.[KCAL] ?? null;
  }

  menuKcal(): number | null {
    return this.nutrition()?.total[KCAL] ?? null;
  }

  incompleteItems(): number {
    return this.nutrition()?.incompleteItems ?? 0;
  }

  dayLabel(day: string): string {
    return this.transloco.translate(`diet_detail.days.${day.toLowerCase()}`);
  }

  toggleActiveMenu() {
    const tenantId = this.tenantCtx.currentTenantId();
    const menu = this.menu();
    if (!tenantId || !menu) return;

    this.markLocalMutation();
    this.menuService.update(tenantId, this.menuId, { isActive: !menu.isActive }).subscribe({
      next: () => {
        this.notify.success(
          !menu.isActive
            ? this.transloco.translate('menu_history.activated')
            : this.transloco.translate('menu_history.deactivated')
        );
        this.loadData();
      },
      error: (error: unknown) => {
        if (!this.handleConcurrencyError(error)) this.notify.error(this.transloco.translate('common.error'));
      },
    });
  }

  renameMenu() {
    const menu = this.menu();
    if (!menu) return;

    this.modal.open<Menu, MenuRenameDialogInput>(MenuRenameDialog, {
      label: this.transloco.translate('diets.rename_title'),
      size: 'm',
      data: { menu }
    }).subscribe(result => {
      if (result) {
        this.markLocalMutation();
        this.notify.success(this.transloco.translate('diets.renamed'));
        this.loadData();
      }
    });
  }

  addMeal(day?: string, mealType?: string) {
    this.modal.open<Meal, MealFormDialogInput>(MealFormDialog, {
      label: this.transloco.translate('diet_detail.add_meal'),
      size: 'm',
      data: { menuId: this.menuId, prefillDay: day, prefillMealType: mealType }
    }).subscribe(result => {
      if (result) {
        this.markLocalMutation();
        this.loadData();
      }
    });
  }

  /** Abre el diálogo de la comida para asignar receta, raciones o texto libre. */
  editMealDialog(meal: Meal) {
    this.modal.open<Meal, MealFormDialogInput>(MealFormDialog, {
      label: this.transloco.translate('diet_detail.edit_meal'),
      size: 'm',
      data: { menuId: this.menuId, meal }
    }).subscribe(result => {
      if (result) {
        this.markLocalMutation();
        this.loadData();
      }
    });
  }

  /** Abre la receta asignada a la comida con sus raciones pautadas. */
  openRecipe(meal: Meal) {
    if (!meal.recipeId) return;
    this.router.navigate(['/recipes', meal.recipeId], {
      queryParams: { servings: meal.servings || 1 }
    });
  }

  getMeal(day: string, mealType: string): Meal | undefined {
    return this.groupedMeals().get(day)?.find(m => m.mealType === mealType);
  }

  isEditing(day: string, mealType: string): boolean {
    const meal = this.getMeal(day, mealType);
    return !!meal && this.editingMealId() === meal.id;
  }

  /**
   * En modo BEDCA editar una comida despliega el editor de ingredientes; en modo
   * MANUAL sigue siendo el textarea en línea de siempre.
   */
  onEditMeal(meal: Meal): void {
    if (this.isBedcaMode()) {
      this.toggleExpanded(meal);
      return;
    }
    this.startEditMeal(meal);
  }

  toggleExpanded(meal: Meal): void {
    this.cancelInlineEdit();
    this.expandedMealId.update(current => (current === meal.id ? null : meal.id));
  }

  isExpanded(day: string, mealType: string): boolean {
    const meal = this.getMeal(day, mealType);
    return !!meal && this.expandedMealId() === meal.id;
  }

  /** La comida desplegada de este día, si hay alguna. */
  expandedMealOfDay(day: string): Meal | undefined {
    const id = this.expandedMealId();
    if (!id) return undefined;
    return this.groupedMeals()
      .get(day)
      ?.find(m => m.id === id);
  }

  /**
   * Los guardados de menú/comida usan ETag: si otro profesional escribió antes,
   * el backend responde `409` (versión desfasada) o `428` (sin `If-Match`).
   * En ese caso se avisa y se ofrece recargar la versión actual.
   */
  private handleConcurrencyError(error: unknown): boolean {
    if (!isVersionConflict(error) && !isPreconditionRequired(error)) return false;

    this.markLocalMutation();
    this.confirm
      .confirm({
        label: this.transloco.translate('common.attention'),
        content: this.transloco.translate('diet_detail.concurrency_conflict'),
        yes: this.transloco.translate('diet_detail.reload_version'),
        no: this.transloco.translate('common.cancel'),
      })
      .subscribe((reload) => {
        if (!reload) return;
        this.cancelInlineEdit();
        this.expandedMealId.set(null);
        this.loadData();
      });
    return true;
  }

  /**
   * Persiste la lista de ingredientes. Referencia estable: el editor le pasa el
   * `mealId`, así que no hace falta crear una closure por comida.
   */
  readonly saveMealItems = (
    mealId: string,
    items: MealItemRequest[],
    fallbackDescription: string | null
  ): Observable<unknown> => {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return EMPTY;
    // Con items no se manda `description`: el servidor la regenera y la nuestra
    // se perdería. Sólo se manda al vaciar la lista, para no quedarse sin texto.
    const request: UpdateMealRequest =
      fallbackDescription !== null ? { items, description: fallbackDescription } : { items };
    return this.mealService.update(tenantId, mealId, request).pipe(
      catchError((error: unknown) => {
        this.handleConcurrencyError(error);
        return throwError(() => error);
      })
    );
  };

  /** Tras guardar ingredientes, la nutrición del servidor es la fuente de verdad. */
  onItemsSaved(): void {
    this.markLocalMutation();
    this.reloadMeals();
    this.loadNutrition();
  }

  // ── Clonar un día ──────────────────────────────────────────────────────────

  mealCountOfDay(day: string): number {
    return this.groupedMeals().get(day)?.length ?? 0;
  }

  /**
   * Clona las comidas de un día en otro. Sobrescribir es destructivo y no tiene
   * deshacer en el servidor, así que se pide confirmación explícita si el
   * destino ya tiene contenido.
   */
  copyDay(from: string, to: string): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId || from === to) return;

    this.copyDayMenuOpen.set(null);

    const run = (overwrite: boolean) => {
      this.menuService.copyDay(tenantId, this.menuId, { from, to, overwrite }).subscribe({
        next: () => {
          this.notify.success(this.transloco.translate('food.copy_day_done'));
          this.onItemsSaved();
        },
        error: (error: unknown) => {
          if (!this.handleConcurrencyError(error)) this.notify.error(this.transloco.translate('common.error'));
        },
      });
    };

    const occupied = this.mealCountOfDay(to);
    if (occupied === 0) {
      run(false);
      return;
    }

    this.confirm
      .confirm({
        label: this.transloco.translate('common.attention'),
        content: this.transloco.translate('food.copy_day_confirm', {
          day: this.dayLabel(to),
          count: occupied,
        }),
        yes: this.transloco.translate('common.yes'),
        no: this.transloco.translate('common.cancel'),
      })
      .subscribe(confirmed => {
        if (confirmed) run(true);
      });
  }

  // ── Mover comidas (arrastrar y soltar) ─────────────────────────────────────

  /** No se arrastra mientras se edita, ni sin permiso. */
  isDragDisabled(day: string, mealType: string): boolean {
    return !this.canManageMeal() || this.isEditing(day, mealType) || this.isExpanded(day, mealType);
  }

  /**
   * Suelta una comida en otra casilla.
   *
   * El backend no impide que dos comidas caigan en el mismo hueco (la tabla no
   * tiene restricción de unicidad) y la rejilla sólo pinta la primera de cada
   * celda, así que apilar dejaría una comida invisible: sobre una casilla
   * ocupada se intercambian las dos.
   */
  onMealDropped(event: CdkDragDrop<unknown>, day: string, mealType: string): void {
    const dragged = event.item.data as Meal | undefined;
    const tenantId = this.tenantCtx.currentTenantId();
    if (!dragged || !tenantId) return;
    if (dragged.dayOfWeek === day && dragged.mealType === mealType) return;

    const occupant = this.getMeal(day, mealType);

    // Sólo se mandan los campos de posición: al no enviar description ni items,
    // el servidor no los toca.
    const moves = [
      this.mealService.update(tenantId, dragged.id, { dayOfWeek: day, mealType }),
      ...(occupant
        ? [
            this.mealService.update(tenantId, occupant.id, {
              dayOfWeek: dragged.dayOfWeek,
              mealType: dragged.mealType,
            }),
          ]
        : []),
    ];

    forkJoin(moves).subscribe({
      next: () => {
        this.notify.success(
          this.transloco.translate(occupant ? 'food.swap_meal_done' : 'food.move_meal_done')
        );
        this.onItemsSaved();
      },
      // Si una de las dos peticiones falla, recargar deja la rejilla coherente
      // con el servidor en vez de con un intercambio a medias.
      error: () => this.onItemsSaved(),
    });
  }

  /** Calorías de la comida, del endpoint de nutrición. `null` si no hay dato. */
  mealKcal(day: string, mealType: string): number | null {
    const meal = this.getMeal(day, mealType);
    if (!meal) return null;
    const entry = this.nutrition()?.meals.find(m => m.mealId === meal.id);
    return entry?.nutrients[KCAL] ?? null;
  }

  /** Nutrientes de la comida, del endpoint de nutrición. */
  mealNutrients(day: string, mealType: string): NutrientMap | null {
    const meal = this.getMeal(day, mealType);
    if (!meal) return null;
    return this.nutrition()?.meals.find(m => m.mealId === meal.id)?.nutrients ?? null;
  }

  mealTypeIcon(mealType: string): string {
    return mealType === 'CENA' ? 'fa-moon' : 'fa-utensils';
  }

  mealTypeLabelKey(prefix: string, mealType: string): string {
    return `${prefix}.meal_types.${mealType === 'CENA' ? 'dinner' : 'lunch'}`;
  }

  startEditMeal(meal: Meal) {
    // Un solo editor abierto a la vez, sea el de texto o el de ingredientes.
    this.expandedMealId.set(null);
    this.editingMealId.set(meal.id);
    this.editingDescription.set(meal.description ?? '');
  }

  cancelInlineEdit() {
    this.editingMealId.set(null);
    this.editingDescription.set('');
  }

  saveInlineEdit(meal: Meal) {
    const desc = this.editingDescription().trim();
    if (!desc) return;

    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;

    this.markLocalMutation();
    this.savingInline.set(true);
    this.mealService.update(tenantId, meal.id, { description: desc }).subscribe({
      next: (updatedMeal) => {
        this.savingInline.set(false);
        // Solo se cierra el editor si sigue siendo esta comida: al autoguardar
        // por pérdida de foco, puede que el usuario ya haya abierto otra celda.
        if (this.editingMealId() === meal.id) {
          this.editingMealId.set(null);
          this.editingDescription.set('');
        }
        this.notify.success(this.transloco.translate('notifications.meal_updated'));
        const newDesc = updatedMeal?.description ?? desc;
        this.meals.update(list => list.map(m => m.id === meal.id ? { ...m, description: newDesc } : m));
      },
      error: (error: unknown) => {
        this.savingInline.set(false);
        if (!this.handleConcurrencyError(error)) {
          this.notify.error(this.transloco.translate('common.error'));
        }
      }
    });
  }

  editMeal(meal: Meal) {
    this.startEditMeal(meal);
  }

  deleteMeal(meal: Meal) {
    this.confirm.confirm({
      label: this.transloco.translate('common.attention'),
      content: this.transloco.translate('diet_detail.delete_confirm', { description: meal.description }) || '¿Eliminar este plato?',
      yes: this.transloco.translate('common.yes'),
      no: this.transloco.translate('common.cancel'),
    }).subscribe(confirmed => {
      if (confirmed) {
        const tenantId = this.tenantCtx.currentTenantId();
        if (!tenantId) return;
        this.markLocalMutation();
        // Colapsar antes de borrar: al destruirse, el editor vuelca su guardado
        // pendiente, y hacerlo contra una comida ya borrada daría un 404.
        if (this.expandedMealId() === meal.id) this.expandedMealId.set(null);
        this.mealService.delete(tenantId, meal.id).subscribe(() => {
          this.notify.success(this.transloco.translate('notifications.meal_deleted'));
          this.meals.set(this.meals().filter(m => m.id !== meal.id));
          this.loadNutrition();
        });
      }
    });
  }

  downloadPdf() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.downloadingPdf.set(true);
    // El endpoint ya no devuelve bytes: entrega una URL prefirmada de MinIO.
    this.menuService.getPdf(tenantId, this.menuId).subscribe({
      next: (pdf) => {
        const anchor = document.createElement('a');
        anchor.href = pdf.url;
        anchor.target = '_blank';
        anchor.rel = 'noopener';
        anchor.download = 'menu.pdf';
        anchor.click();
        this.downloadingPdf.set(false);
      },
      error: () => this.downloadingPdf.set(false)
    });
  }

  printPdf() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.printingPdf.set(true);
    // La URL es de otro origen (MinIO), así que no se puede imprimir desde un
    // iframe: se abre en una pestaña y el usuario lanza la impresión allí.
    this.menuService.getPdf(tenantId, this.menuId).subscribe({
      next: (pdf) => {
        window.open(pdf.url, '_blank', 'noopener');
        this.printingPdf.set(false);
      },
      error: () => this.printingPdf.set(false)
    });
  }

  selectSupermarket(supermarket: string): void {
    this.supermarketMenuOpen.set(false);
    this.generateShoppingList(supermarket);
  }

  generateShoppingList(supermarket: string): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;

    this.generatingList.set(true);
    this.shoppingListService.generateFromMenu(tenantId, this.menuId, { supermarket }).subscribe({
      next: (result) => {
        this.generatingList.set(false);
        this.modal.open<void, ShoppingListDialogInput>(ShoppingListDialog, {
          label: this.transloco.translate('shopping_list.title'),
          size: 'l',
          data: { shoppingList: result },
        }).subscribe();
      },
      error: (err: HttpErrorResponse) => {
        this.generatingList.set(false);
        const msg: string = problemDetailCode(err) === 'error.ai_not_enabled_for_tenant'
          ? this.transloco.translate('shopping_list.ai_not_enabled')
          : (aiErrorDetail(err) ?? this.transloco.translate('shopping_list.generation_error'));
        this.notify.error(msg);
      },
    });
  }

  convertToTemplate() {
    const currentMenu = this.menu();
    const currentMeals = this.meals();
    if (!currentMenu || !currentMeals.length) return;

    // Una comida estructurada viaja como `items` y sin `description`: el servidor
    // la regenera, y mandar las dos perdería el texto enviado de todas formas.
    const initialMeals: CreateMealTemplateRequest[] = currentMeals.map(meal => ({
      dayOfWeek: meal.dayOfWeek,
      mealType: meal.mealType,
      // La receta y sus raciones viajan con la comida al convertir el menú en plantilla.
      ...(meal.recipeId ? { recipeId: meal.recipeId, servings: meal.servings ?? null } : {}),
      ...(meal.items?.length
        ? { items: toMealItemRequests(meal.items) }
        : { description: meal.description ?? '' }),
    }));

    const defaultName = `${currentMenu.name} - Plantilla`;

    this.modal.open<void, TemplateFormDialogInput>(TemplateFormDialog, {
      label: this.transloco.translate('diets.convert_to_template'),
      size: 'm',
      data: { initialMeals, defaultName }
    }).subscribe(() => {
      this.notify.success(this.transloco.translate('notifications.template_created'));
    });
  }

  trackByMeal(_index: number, meal: Meal) {
    return meal.id;
  }
}
