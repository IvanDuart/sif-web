import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, NgZone, signal, viewChild, ElementRef, OnInit, OnDestroy, AfterViewInit } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterOutlet, RouterModule, Router } from '@angular/router';
import { TranslocoModule, TranslocoService } from '@jsverse/transloco';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { forkJoin } from 'rxjs';

import { TuiAvatar, TuiProgressBar, TuiSegmented } from '@taiga-ui/kit';
import { TuiDropdown, TuiHint } from '@taiga-ui/core';

import { AuthService } from '../../core/auth/auth.service';
import { ThemeService } from '../../core/branding/theme.service';
import { AppLangService } from '../../core/i18n/app-lang.service';
import { AVAILABLE_LANGS, AppLang } from '../../core/i18n/lang';
import { ConfigService } from '../../core/config/config.service';
import { PermissionsService } from '../../core/permissions/permissions.service';
import { TenantMembershipDto, superAdminMembership } from '../../core/api/models/user.model';
import { TenantService } from '../../core/api/services/tenant.api';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { AppointmentService } from '../../core/api/services/appointment.api';
import { AppointmentDto } from '../../core/api/models/appointment.model';
import {
  AppNotification,
  NotificationStreamService,
} from '../../core/api/services/notification-stream.service';
import { ChatUnreadService } from '../../core/api/services/chat-unread.service';
import { NotificationApiService } from '../../core/api/services/notification.api';
import { NotificationDto } from '../../core/api/models/notification.model';
import { NotificationService } from '../../core/ui';
import { BillingBanner } from './billing-banner';
import { ClinicalStatusBanner } from './clinical-status-banner';
import { notificationDestination } from './notification-destination';
import { globalLoadingSignal } from '../../core/http/loading.interceptor';
import { OverlayLayerService } from '../overlay-layer.service';
import { currentDateLocale } from '../../shared/utils/date';

interface NavItem {
  labelKey: string;
  icon: string;
  route: string;
  permission?: string;
  /**
   * Destino del área del paciente: se muestra sólo a quien es paciente en el
   * centro activo. Sus pantallas no dependen de un permiso (el rol del
   * paciente apenas trae alguno), sino de ser paciente.
   */
  audience?: 'patient';
  /**
   * Marca el destino como activo solo en su ruta exacta. Lo necesitan los
   * destinos que son prefijo de otro: sin esto se encenderían los dos a la vez.
   */
  exact?: boolean;
  /**
   * Bloque del menú del profesional. Con 12 destinos seguidos la barra no se
   * podía leer de un vistazo; agrupados por tarea se encuentra cada cosa por
   * su sitio. Los destinos del paciente (pocos) no llevan grupo.
   */
  group?: NavGroup;
}

type NavGroup = 'clinic' | 'nutrition' | 'center';

interface NavSection {
  group: NavGroup | null;
  items: NavItem[];
}

const NAV_ITEMS: NavItem[] = [
  { labelKey: 'dashboard', icon: 'fa-solid fa-house', route: '/dashboard' },
  // TODO(V45): "Mis Pacientes" oculto temporalmente para todos los roles (reactivar cuando se implemente del todo).
  // { labelKey: 'my_patients', icon: 'fa-solid fa-user-group', route: '/my-patients', permission: 'MY_PATIENTS' },
  // Paciente
  { labelKey: 'my_diet', icon: 'fa-solid fa-utensils', route: '/my-diet', audience: 'patient' },
  { labelKey: 'my_appointments', icon: 'fa-solid fa-calendar-days', route: '/my-appointments', audience: 'patient' },
  { labelKey: 'my_chat', icon: 'fa-solid fa-comments', route: '/my-chat', audience: 'patient' },
  { labelKey: 'my_forms', icon: 'fa-solid fa-clipboard-list', route: '/my-forms', audience: 'patient' },
  { labelKey: 'shopping_list', icon: 'fa-solid fa-cart-shopping', route: '/shopping-lists', audience: 'patient' },
  { labelKey: 'evolution', icon: 'fa-solid fa-chart-line', route: '/evolution', audience: 'patient' },
  { labelKey: 'my_diary', icon: 'fa-solid fa-book', route: '/my-diary', audience: 'patient' },
  // Consulta: el día a día con los pacientes.
  { labelKey: 'patients', icon: 'fa-solid fa-hospital-user', route: '/patients', permission: 'VIEW_USER', group: 'clinic' },
  { labelKey: 'appointments', icon: 'fa-solid fa-calendar-days', route: '/appointments', permission: 'VIEW_APPOINTMENTS', group: 'clinic' },
  { labelKey: 'messages', icon: 'fa-solid fa-comments', route: '/chat/threads', permission: 'MANAGE_CHAT', group: 'clinic' },
  // Nutrición: lo que se prepara para ellos.
  { labelKey: 'diets', icon: 'fa-solid fa-bowl-food', route: '/menus', permission: 'MANAGE_MENU', group: 'nutrition' },
  { labelKey: 'templates', icon: 'fa-solid fa-clipboard-list', route: '/templates', permission: 'MANAGE_TEMPLATE', group: 'nutrition' },
  { labelKey: 'recipes', icon: 'fa-solid fa-book-open', route: '/recipes', permission: 'MANAGE_RECIPES', group: 'nutrition' },
  { labelKey: 'forms', icon: 'fa-solid fa-clipboard-question', route: '/forms', permission: 'MANAGE_FORMS', group: 'nutrition' },
  // Centro: gestión.
  { labelKey: 'staff', icon: 'fa-solid fa-people-group', route: '/staff', permission: 'VIEW_USER', group: 'center' },
  { labelKey: 'revenue', icon: 'fa-solid fa-chart-line', route: '/revenue', permission: 'VIEW_REVENUE', group: 'center' },
  { labelKey: 'billing', icon: 'fa-solid fa-credit-card', route: '/billing', permission: 'VIEW_BILLING', group: 'center' },
  { labelKey: 'settings', icon: 'fa-solid fa-gear', route: '/settings', permission: 'MANAGE_TENANT_BRANDING', group: 'center' },
  { labelKey: 'admin', icon: 'fa-solid fa-shield-halved', route: '/admin', permission: 'MANAGE_TENANT', group: 'center' },
];

/** Centros que caben en el desplegable del superadmin; el resto, en `/select-tenant`. */
const SUPERADMIN_TENANT_PAGE = 50;

@Component({
  selector: 'app-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  imports: [
    ClinicalStatusBanner,
    RouterOutlet,
    RouterModule,
    TranslocoModule,
    TuiProgressBar,
    TuiAvatar,
    TuiSegmented,
    ...TuiDropdown,
    TuiHint,
    DatePipe,
    BillingBanner
  ],
  templateUrl: './shell.html',
  styleUrls: ['./shell.scss', './shell-menus.scss']
})
export class Shell implements OnInit, OnDestroy, AfterViewInit {
  private readonly overlayLayer = inject(OverlayLayerService);
  loading = globalLoadingSignal;

  private readonly transloco = inject(TranslocoService);
  private readonly authService = inject(AuthService);
  readonly permissionsService = inject(PermissionsService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly tenantService = inject(TenantService);
  private readonly appointmentService = inject(AppointmentService);
  private readonly notificationStream = inject(NotificationStreamService);
  private readonly mailbox = inject(NotificationApiService);
  readonly chatUnread = inject(ChatUnreadService);
  private readonly notify = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  readonly themeService = inject(ThemeService);
  private readonly langService = inject(AppLangService);
  private readonly configService = inject(ConfigService);

  proposedAppointments = signal<AppointmentDto[]>([]);
  desktopBellMenuOpen = signal(false);
  mobileBellMenuOpen = signal(false);

  /** Buzón persistente (independiente de las propuestas de reagenda). */
  readonly mailboxItems = signal<NotificationDto[]>([]);
  readonly unreadCount = signal(0);
  readonly mailboxLoading = signal(false);

  readonly totalNotificationsCount = computed(() =>
    this.unreadCount() + this.proposedAppointments().length
  );

  user = this.authService.user;
  activeTenant = this.authService.selectedTenant;
  readonly isSuperAdmin = this.authService.isSuperAdmin;
  readonly isPatient = this.tenantCtx.isPatient;

  /**
   * El superadministrador no es miembro de ningún centro, así que el
   * conmutador no puede alimentarse de `memberships`: se trae la primera
   * página del listado global y deja el resto a `/select-tenant`, que tiene
   * buscador.
   */
  private readonly superAdminTenants = signal<TenantMembershipDto[]>([]);
  readonly hasMoreTenants = signal(false);

  tenants = computed(() =>
    this.isSuperAdmin() ? this.superAdminTenants() : (this.user()?.memberships ?? [])
  );

  /** Al superadmin siempre se le ofrece cambiar, aunque el listado aún no haya llegado. */
  readonly canSwitchTenant = computed(() => this.isSuperAdmin() || this.tenants().length > 1);

  tenantLogoUrl = computed(() => {
    const tenantId = this.activeTenant()?.tenantId;
    return tenantId ? `${this.configService.apiUrl}/tenant/${tenantId}/branding/logo` : null;
  });
  logoError = signal(false);

  mobileMenuOpen = signal(false);
  userMenuOpen = signal(false);
  tenantMenuOpen = signal(false);

  /**
   * La mascota se carga en un chunk aparte: es un extra global, no parte del
   * camino crítico del panel. `ngComponentOutlet` la monta cuando llega.
   */

  /**
   * Raíl compacto (72px, 768–1080px): las etiquetas del nav se ocultan por CSS
   * y sólo quedan los iconos, así que exponemos el nombre como `title` nativo
   * para que siga siendo descubrible con ratón. `matchMedia` es una API externa
   * a la zona de Angular, por eso el listener notifica dentro de `NgZone.run`.
   */
  private readonly compactQuery = globalThis.matchMedia?.('(max-width: 1080px)');
  readonly compactNav = signal(this.compactQuery?.matches ?? false);

  private readonly mobileMenuPanel = viewChild<ElementRef<HTMLElement>>('mobileMenuPanel');
  private readonly moreButton = viewChild<ElementRef<HTMLButtonElement>>('moreButton');
  private dragging = false;
  private dragPointerId = -1;
  private dragStartY = 0;
  private dragCurrentY = 0;
  private dragVelocity = 0;
  private dragLastMoveTime = 0;

  constructor() {
    const query = this.compactQuery;
    if (query) {
      const zone = inject(NgZone);
      const destroyRef = inject(DestroyRef);
      const onChange = (event: MediaQueryListEvent) => zone.run(() => this.compactNav.set(event.matches));
      query.addEventListener('change', onChange);
      destroyRef.onDestroy(() => query.removeEventListener('change', onChange));
    }

    // El panel «Más» es un modal real: bloquea el scroll del documento y
    // devuelve el foco a la página al cerrarse (el resto del shell queda inert).
    effect(() => {
      const open = this.mobileMenuOpen();
      document.documentElement.classList.toggle('mobile-menu-open', open);
      document.body.classList.toggle('mobile-menu-open', open);
    });
  }

  ngOnInit() {
    this.loadProposals();
    this.listenToNotifications();
    this.loadMailbox();
    this.chatUnread.refresh();
    this.loadSuperAdminTenants();

    // Se pinta en `app.html`, fuera de `tui-root`: ver `OverlayLayerService`.
    void import('../../features/assistant/components/mascot-launcher').then((module) =>
      this.overlayLayer.component.set(module.MascotLauncher)
    );
  }

  ngOnDestroy() {
    this.notificationStream.disconnect();
  }

  ngAfterViewInit(): void {
    this.watchDialogsForInert();
  }

  /**
   * Cualquier diálogo de Taiga (los de `ModalService` y los `TuiConfirmService`)
   * monta un `<tui-modal>` dentro de `<tui-popups>`. Mientras exista uno, el
   * contenido de la app queda `inert`: el foco y el puntero no pueden escapar
   * al fondo (p. ej. al lanzador de la mascota) y los lectores de pantalla no
   * anuncian la página tapada.
   */
  private watchDialogsForInert(): void {
    const root = document.querySelector('tui-root');
    const popups = root?.querySelector('tui-popups');
    const content = root?.querySelector<HTMLElement>(':scope > .t-root-content');
    if (!popups || !content) return;

    const sync = () => content.toggleAttribute('inert', !!popups.querySelector('tui-modal'));
    const observer = new MutationObserver(sync);
    observer.observe(popups, { childList: true });
    sync();
    this.destroyRef.onDestroy(() => observer.disconnect());
  }

  private loadSuperAdminTenants(): void {
    if (!this.isSuperAdmin()) return;

    this.tenantService.search(0, SUPERADMIN_TENANT_PAGE).subscribe({
      next: (page) => {
        this.superAdminTenants.set(
          (page.content ?? []).map((tenant) => superAdminMembership(tenant.id, tenant.name ?? ''))
        );
        this.hasMoreTenants.set((page.page?.totalPages ?? 1) > 1);
      },
      error: () => {
        this.superAdminTenants.set([]);
        this.hasMoreTenants.set(true);
      },
    });
  }

  /**
   * Avisos en vivo del backend. El canal es del usuario (uno por sesión), así
   * que se abre aquí, que envuelve todas las rutas autenticadas.
   *
   * Lo emitido mientras la conexión estaba caída se pierde —no hay historial—,
   * por eso al reconectar se recarga la bandeja en vez de darla por buena.
   */
  private listenToNotifications() {
    this.notificationStream.notifications$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((notification) => this.onNotification(notification));

    this.notificationStream.reconnected$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.loadProposals());

    this.notificationStream.connect();
  }

  private onNotification(notification: AppNotification) {
    // El texto ya viene traducido al idioma del usuario: no se reconstruye.
    if (notification.body) {
      this.notify.info(notification.body, notification.title ?? undefined);
    }

    // Cualquier movimiento de citas puede añadir o quitar una propuesta de la
    // campanita (un reagendado del paciente la devuelve a `PROPOSED`).
    if (notification.data?.type?.startsWith('APPOINTMENT_')) {
      this.loadProposals();
    }

    // El push de chat sólo dice que hay un mensaje nuevo (nunca el contenido):
    // se recalcula el contador de no leídos del menú.
    if (notification.data?.type === 'CHAT_MESSAGE') {
      this.chatUnread.refresh();
    }

    // El buzón persistente también se refresca con cada aviso en vivo.
    this.loadMailbox();
  }

  /** Últimas notificaciones del usuario + contador global de no leídas. */
  loadMailbox(): void {
    this.mailboxLoading.set(true);
    this.mailbox.list(false, 0, 10).subscribe({
      next: (result) => {
        this.mailboxItems.set(result.page.content ?? []);
        this.unreadCount.set(result.unreadCount ?? 0);
        this.mailboxLoading.set(false);
      },
      error: () => this.mailboxLoading.set(false),
    });
  }

  markNotificationRead(notification: NotificationDto): void {
    if (notification.readAt) return;
    this.mailbox.markRead(notification.id).subscribe({
      next: (updated) => {
        this.mailboxItems.update((items) =>
          items.map((item) => (item.id === updated.id ? updated : item))
        );
        this.unreadCount.update((count) => Math.max(0, count - 1));
      },
    });
  }

  markAllNotificationsRead(): void {
    // No hay endpoint masivo: se piden todas las no leídas (no solo la página
    // visible) y se marcan una a una.
    this.mailbox.list(true, 0, 200).subscribe({
      next: (result) => {
        const unread = result.page.content ?? [];
        if (!unread.length) {
          this.unreadCount.set(0);
          return;
        }
        forkJoin(unread.map((item) => this.mailbox.markRead(item.id))).subscribe({
          next: () => this.loadMailbox(),
          error: () => this.loadMailbox(),
        });
      },
      error: () => this.loadMailbox(),
    });
  }

  closeNotificationsMenu(): void {
    this.desktopBellMenuOpen.set(false);
    this.mobileBellMenuOpen.set(false);
  }

  /** Icono del buzón según `data.type`; los tipos desconocidos usan la campana. */
  notificationIcon(notification: NotificationDto): string {
    const type = notification.data?.['type'] ?? '';
    if (type === 'CONSENT_REVOKED') return 'fa-solid fa-file-signature';
    if (type === 'FORM_COMPLETED') return 'fa-solid fa-clipboard-check';
    if (type === 'FORM_ASSIGNED') return 'fa-solid fa-clipboard-question';
    if (type === 'MEASUREMENT_SUBMITTED') return 'fa-solid fa-weight-scale';
    if (type === 'CHAT_MESSAGE') return 'fa-solid fa-comment';
    if (type === 'CALENDAR_NOTE_REMINDER') return 'fa-solid fa-note-sticky';
    if (type.startsWith('APPOINTMENT_')) return 'fa-solid fa-calendar-check';
    return 'fa-solid fa-bell';
  }

  /** Marca leída (si hace falta) y navega al recurso asociado según `data.type`. */
  openMailboxNotification(notification: NotificationDto): void {
    this.markNotificationRead(notification);
    this.closeNotificationsMenu();

    const destination = notificationDestination(notification.data, this.activeTenant()?.userType);
    if (destination) {
      this.router.navigate(destination.commands, { queryParams: destination.queryParams });
    }
  }

  /**
   * Propuestas de reagenda pendientes en la agenda del profesional. Es una
   * bandeja del staff: el paciente también trae `VIEW_APPOINTMENTS` (para ver
   * sus citas), pero no tiene agenda propia que consultar.
   */
  loadProposals() {
    const tenantId = this.activeTenant()?.tenantId;
    const userId = this.user()?.id;
    const hasPermission = this.permissionsService.has('VIEW_APPOINTMENTS') || this.permissionsService.has('MANAGE_APPOINTMENTS');
    if (!tenantId || !userId || !hasPermission || this.tenantCtx.isPatient()) return;

    this.appointmentService.getByNutritionist(tenantId, userId, undefined, undefined, 'PROPOSED').subscribe({
      next: (res) => {
        this.proposedAppointments.set(res?.content ?? []);
      }
    });
  }

  goToProposedDate(appt: AppointmentDto) {
    this.closeNotificationsMenu();
    const dateOnly = appt.startTime.split('T')[0];
    this.router.navigate(['/appointments'], { queryParams: { date: dateOnly } }).then(() => {
      // If we are already on appointments, reload page to force date navigation
      if (globalThis.location.pathname.includes('/appointments')) {
        globalThis.location.search = `?date=${dateOnly}`;
      }
    });
  }

  formatDate(dateStr: string): string {
    const d = new Date(dateStr);
    return d.toLocaleDateString(currentDateLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  readonly navTranslations = toSignal(
    this.transloco.selectTranslateObject('menu'),
    { initialValue: {} as Record<string, string> }
  );

  readonly authTranslations = toSignal(
    this.transloco.selectTranslateObject('auth'),
    { initialValue: {} as Record<string, string> }
  );

  private readonly usersTranslations = toSignal(
    this.transloco.selectTranslateObject('users'),
    { initialValue: {} as Record<string, string> }
  );

  visibleNavItems = computed<NavItem[]>(() => {
    const nav = this.navTranslations();
    if (!nav || Object.keys(nav).length === 0) return [];

    const tenantId = this.activeTenant()?.tenantId;
    if (!tenantId) return [];

    return NAV_ITEMS.filter(item => {
      if (item.audience === 'patient') return this.tenantCtx.isPatient();
      if (!item.permission) return true;
      // VIEW_USER covers both patients and staff
      if (item.permission === 'VIEW_USER') {
        return this.permissionsService.has('VIEW_USER') || this.permissionsService.has('MANAGE_USER');
      }
      if (item.permission === 'VIEW_APPOINTMENTS') {
        return this.activeTenant()?.userType === 'STAFF' &&
          (this.permissionsService.has('VIEW_APPOINTMENTS') || this.permissionsService.has('MANAGE_APPOINTMENTS'));
      }
      // TODO(V45): "Mis Pacientes" oculto temporalmente para todos los roles.
      // if (item.permission === 'MY_PATIENTS') {
      //   const roleCode = this.tenantCtx.currentMembership()?.roleCode;
      //   return this.activeTenant()?.userType === 'STAFF' &&
      //     (roleCode === 'NUTRITIONIST' || roleCode === 'ADMIN') &&
      //     (this.permissionsService.has('VIEW_APPOINTMENTS') || this.permissionsService.has('MANAGE_APPOINTMENTS'));
      // }
      // El chat es una herramienta del nutricionista; los pacientes usan la app.
      if (item.permission === 'MANAGE_CHAT') {
        return this.activeTenant()?.userType === 'STAFF' && this.permissionsService.has('MANAGE_CHAT');
      }
      // Los menús se gestionan desde el centro; el paciente ve el suyo en «Mi Dieta».
      if (item.permission === 'MANAGE_MENU') {
        return this.activeTenant()?.userType === 'STAFF' && this.permissionsService.has('MANAGE_MENU');
      }
      // El recetario lo usan los profesionales; hasta que el backend reparta
      // `MANAGE_RECIPES`, quien puede gestionar menús también entra.
      if (item.permission === 'MANAGE_RECIPES') {
        return (
          this.activeTenant()?.userType === 'STAFF' &&
          (this.permissionsService.has('MANAGE_RECIPES') || this.permissionsService.has('MANAGE_MENU'))
        );
      }
      if (item.permission === 'MANAGE_TENANT') {
        // El panel de plataforma vive en el centro administrador; el
        // superadmin llega a él desde cualquiera, porque es suyo.
        if (this.isSuperAdmin()) return true;
        return this.permissionsService.has('MANAGE_TENANT') && this.tenantCtx.isAdminTenant();
      }
      return this.permissionsService.has(item.permission);
    });
  });

  /**
   * Los destinos visibles en bloques consecutivos. Un bloque sin grupo (el
   * panel, los destinos del paciente) no lleva título.
   */
  readonly navSections = computed<NavSection[]>(() => {
    const sections: NavSection[] = [];
    for (const item of this.visibleNavItems()) {
      const group = item.group ?? null;
      const last = sections.at(-1);
      if (last && last.group === group) last.items.push(item);
      else sections.push({ group, items: [item] });
    }
    return sections;
  });

  groupLabel(group: NavGroup): string {
    const key = `group_${group}`;
    return this.navTranslations()[key] || key;
  }

  navLabel(item: NavItem): string {
    const nav = this.navTranslations();
    return nav[item.labelKey] || item.labelKey;
  }

  /**
   * Etiqueta de la barra inferior: corta cuando la completa ocupaba dos
   * líneas («Panel Principal» → «Inicio», «Lista de la Compra» → «Compra»).
   */
  bottomNavLabel(item: NavItem): string {
    return this.navTranslations()['short_' + item.labelKey] || this.navLabel(item);
  }

  /**
   * La barra inferior móvil sólo cabe ~4 destinos; el resto (más tema, centro
   * y sesión) vive en el panel «Más».
   *
   * Se ordena por prioridad móvil en vez de recortar `visibleNavItems()`: ese
   * orden (el del sidebar, que manda el diseño) pondría "Equipo" antes que
   * "Citas" o "Ingresos", que son los destinos realmente frecuentes.
   */
  private static readonly MOBILE_PRIORITY = [
    // Paciente: lo del día a día (dieta, citas, mensajes) va en la barra; la
    // compra, la evolución y el resto quedan en «Más».
    '/dashboard', '/my-diet', '/my-appointments', '/my-chat', '/shopping-lists', '/evolution', '/my-diary',
    '/appointments',
    '/chat/threads', '/patients', '/menus', '/revenue', '/staff', '/templates', '/recipes', '/forms', '/settings', '/billing',
    '/admin',
  ];

  readonly bottomNavItems = computed<NavItem[]>(() => {
    const priority = Shell.MOBILE_PRIORITY;
    const rank = (route: string) => {
      const index = priority.indexOf(route);
      return index === -1 ? priority.length : index;
    };
    return [...this.visibleNavItems()].sort((a, b) => rank(a.route) - rank(b.route)).slice(0, 4);
  });

  userRoleLabel = computed(() => {
    const users = this.usersTranslations();
    const roleKey: Record<string, string> = {
      ADMIN: 'role_admin',
      NUTRITIONIST: 'role_nutritionist',
      USER: 'role_user',
      PATIENT: 'role_user',
      SUPERADMIN: 'role_superadmin',
    };
    const roleCode = this.tenantCtx.currentMembership()?.roleCode;
    const key = roleCode ? roleKey[roleCode] : undefined;
    if (key && users[key]) return users[key];
    return this.activeTenant()?.userType === 'STAFF'
      ? (users['role_nutritionist'] ?? 'NUTRITIONIST')
      : (users['role_user'] ?? 'PATIENT');
  });

  userInitials = computed(() => {
    const u = this.user();
    if (u?.firstName && u?.lastName) {
      return `${u.firstName[0]}${u.lastName[0]}`.toUpperCase();
    }
    return (u?.email || '??').substring(0, 2).toUpperCase();
  });

  userFullName = computed(() => {
    const u = this.user();
    return u ? `${u.firstName} ${u.lastName}` : '...';
  });

  userEmail = computed(() => this.user()?.email || '');

  selectTenant(tenant: TenantMembershipDto): void {
    this.authService.selectTenant(tenant);
    this.logoError.set(false);
    this.tenantMenuOpen.set(false);
  }

  logout(): void {
    this.userMenuOpen.set(false);
    this.authService.logout();
  }

  toggleTheme(): void {
    this.themeService.toggleColorScheme();
  }

  // ── Idioma ──
  readonly langs = AVAILABLE_LANGS;
  readonly activeLang = toSignal(this.transloco.langChanges$, {
    initialValue: this.transloco.getActiveLang(),
  });
  readonly activeLangIndex = computed(() =>
    Math.max(0, (this.langs as readonly string[]).indexOf(this.activeLang())),
  );

  setLang(lang: AppLang): void {
    if (lang !== this.activeLang()) this.langService.chooseLang(lang);
  }

  /** Salta al contenido y coloca el foco real en `main` (no solo el scroll). */
  skipToContent(event: Event): void {
    event.preventDefault();
    const main = document.getElementById('main-content');
    if (!main) return;
    main.focus({ preventScroll: false });
    main.scrollIntoView({ block: 'start' });
  }

  toggleMobileMenu(): void {
    const next = !this.mobileMenuOpen();
    this.mobileMenuOpen.set(next);
    if (next) {
      this.focusMobileMenu();
    } else {
      this.restoreMobileMenuFocus();
    }
  }

  closeMobileMenu(restoreFocus = false): void {
    if (!this.mobileMenuOpen()) return;
    this.mobileMenuOpen.set(false);
    if (restoreFocus) this.restoreMobileMenuFocus();
  }

  /** El foco entra en la hoja al abrirla, no se queda en el botón que la abre. */
  private focusMobileMenu(): void {
    requestAnimationFrame(() => {
      const panel = this.mobileMenuPanel()?.nativeElement;
      if (!panel) return;
      const first = panel.querySelector<HTMLElement>('a[href], button:not(:disabled)');
      (first ?? panel).focus();
    });
  }

  /** Al cerrar sin navegar, el foco vuelve a «Más» (ya sin `inert`). */
  private restoreMobileMenuFocus(): void {
    requestAnimationFrame(() => this.moreButton()?.nativeElement.focus());
  }

  private prefersReducedMotion(): boolean {
    return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  }

  onMobileMenuDragStart(event: PointerEvent): void {
    if (this.prefersReducedMotion() || this.dragging || !event.isPrimary) return;
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
    this.dragging = true;
    this.dragPointerId = event.pointerId;
    this.dragStartY = event.clientY;
    this.dragCurrentY = 0;
    this.dragVelocity = 0;
    this.dragLastMoveTime = performance.now();
    void import('motion'); // precarga: llega antes de soltar el dedo
  }

  onMobileMenuDragMove(event: PointerEvent): void {
    if (!this.dragging || event.pointerId !== this.dragPointerId) return;
    const panel = this.mobileMenuPanel()?.nativeElement;
    if (!panel) return;

    const rawDelta = event.clientY - this.dragStartY;
    // Only the downward (dismiss) direction tracks 1:1; upward rubber-bands.
    const delta = rawDelta > 0 ? rawDelta : rawDelta * 0.25;
    const now = performance.now();
    const dt = now - this.dragLastMoveTime;
    // Ignore sub-4ms gaps between events (coalescing/timing jitter can
    // otherwise produce spurious huge velocities from a tiny, slow drag)
    // and clamp to a plausible human-flick range.
    if (dt > 4) {
      const instant = ((delta - this.dragCurrentY) / dt) * 1000;
      this.dragVelocity = Math.max(-3000, Math.min(3000, instant));
    }
    this.dragCurrentY = delta;
    this.dragLastMoveTime = now;
    panel.style.transform = `translateY(${delta}px)`;
  }

  onMobileMenuDragEnd(event?: PointerEvent): void {
    if (!this.dragging) return;
    if (event && event.pointerId !== this.dragPointerId) return;
    this.dragging = false;
    this.dragPointerId = -1;
    const panel = this.mobileMenuPanel()?.nativeElement;
    if (!panel) return;

    const dismiss = this.dragCurrentY > panel.offsetHeight * 0.3 || this.dragVelocity > 800;
    const target = dismiss ? panel.offsetHeight : 0;

    // Scoped DESIGN.md §6 exception: velocity-projected spring, not the
    // standard fixed-duration curve, because this is gesture feedback.
    // `motion` se carga al soltar el gesto (solo móvil): fuera del bundle inicial.
    const velocity = this.dragVelocity;
    void import('motion')
      .then(({ animate }) => animate(panel, { y: target }, { type: 'spring', bounce: 0.2, duration: 0.4, velocity }))
      .then(() => {
        panel.style.transform = '';
        if (dismiss) this.closeMobileMenu(true);
      });
  }

  /**
   * El gesto se interrumpió (segundo dedo, `pointercancel`, captura perdida o
   * la ventana perdió el foco): se limpia el estado y la hoja vuelve a su sitio
   * sin cerrarse. La siguiente pulsación funciona con normalidad.
   */
  onMobileMenuDragCancel(event?: PointerEvent): void {
    if (!this.dragging) return;
    if (event && event.pointerId !== this.dragPointerId) return;
    this.dragging = false;
    this.dragPointerId = -1;
    const panel = this.mobileMenuPanel()?.nativeElement;
    if (panel) panel.style.transform = '';
  }
}
