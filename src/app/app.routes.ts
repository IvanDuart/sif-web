import { Routes } from '@angular/router';
import { Shell } from './layout/shell/shell';
import { brandingResolver } from './core/branding/branding.resolver';
import { authGuard } from './core/auth/auth.guard';
import { adminGuard } from './core/auth/admin.guard';
import { chatGuard } from './core/auth/chat.guard';
import { consentGuard } from './core/auth/consent.guard';
import { patientGuard } from './core/auth/patient.guard';
import { superAdminGuard } from './core/auth/superadmin.guard';
import { permissionGuard } from './core/permissions/permission.guard';
import { unsavedChangesGuard } from './core/ui/unsaved-changes.guard';
import { sandboxRoutes } from './features/sandbox/sandbox.routes';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'dashboard'
  },
  ...sandboxRoutes,
  // Fuera del `Shell` a propósito: el superadmin llega aquí justo cuando no
  // tiene centro activo, y el `Shell` no puede pintarse sin uno.
  {
    path: 'select-tenant',
    canActivate: [superAdminGuard],
    loadComponent: () => import('./features/superadmin/select-tenant.page').then(m => m.default)
  },
  // Fuera del `Shell`: bloquea la aplicación hasta que el paciente acepta el
  // consentimiento del centro (`consentGuard` y `errorInterceptor` traen aquí).
  {
    path: 'consent',
    canActivate: [authGuard, patientGuard],
    resolve: { branding: brandingResolver },
    loadComponent: () => import('./features/consent/consent.page').then(m => m.default)
  },
  {
    path: '',
    component: Shell,
    canActivate: [authGuard, consentGuard],
    resolve: { branding: brandingResolver },
    children: [
      {
        path: 'dashboard',
        loadComponent: () => import('./features/tenant/dashboard/tenant-dashboard.component').then(m => m.TenantDashboardComponent)
      },
      {
        path: 'evolution',
        loadComponent: () => import('./features/evolution/evolution.page').then(m => m.default)
      },
      {
        path: 'evolution/report',
        canActivate: [patientGuard],
        loadComponent: () => import('./features/evolution/body-report.page').then(m => m.default)
      },
      {
        path: 'my-diet',
        loadComponent: () => import('./features/my-diet/my-diet.page').then(m => m.default)
      },
      // Área del paciente (`/my-…`): sólo para quien es paciente en el centro.
      {
        path: 'my-diet/history',
        canActivate: [patientGuard],
        loadComponent: () => import('./features/my-diet/menu-history.page').then(m => m.default)
      },
      {
        path: 'my-diet/history/:menuId',
        canActivate: [patientGuard],
        loadComponent: () => import('./features/my-diet/historic-menu.page').then(m => m.default)
      },
      {
        path: 'my-diary',
        canActivate: [patientGuard],
        loadComponent: () => import('./features/my-diary/my-diary.page').then(m => m.default)
      },
      {
        path: 'my-appointments',
        canActivate: [patientGuard],
        loadComponent: () => import('./features/my-appointments/my-appointments.page').then(m => m.default)
      },
      {
        path: 'my-chat',
        canActivate: [patientGuard],
        loadComponent: () => import('./features/my-chat/my-chat.page').then(m => m.default)
      },
      {
        path: 'my-forms',
        canActivate: [patientGuard],
        loadComponent: () => import('./features/my-forms/my-forms.page').then(m => m.default)
      },
      {
        path: 'my-forms/:assignmentId',
        canActivate: [patientGuard],
        loadComponent: () => import('./features/my-forms/my-form.page').then(m => m.default)
      },
      // La conversación es la misma pantalla que la del staff, en modo paciente.
      {
        path: 'my-chat/:threadId',
        canActivate: [patientGuard],
        loadComponent: () => import('./features/chat/chat-conversation.page').then(m => m.default)
      },
      {
        path: 'my-profile',
        canActivate: [patientGuard],
        loadComponent: () => import('./features/my-profile/my-profile.page').then(m => m.default)
      },
      {
        path: 'patients',
        loadComponent: () => import('./features/patients/patients-list.page').then(m => m.default)
      },
      // TODO(V45): "Mis Pacientes" oculto temporalmente para todos los roles.
      // {
      //   path: 'my-patients',
      //   loadComponent: () => import('./features/patients/my-patients.page').then(m => m.default)
      // },
      {
        path: 'staff',
        loadComponent: () => import('./features/staff/staff-list.page').then(m => m.default)
      },
      {
        path: 'staff/:id',
        loadComponent: () => import('./features/staff/staff-detail.page').then(m => m.default)
      },
      {
        path: 'users/:id',
        loadComponent: () => import('./features/users/user-detail.page').then(m => m.default)
      },
      {
        path: 'menus',
        loadComponent: () => import('./features/menus/menus-list.page').then(m => m.default)
      },
      {
        path: 'shopping-lists',
        loadComponent: () => import('./features/shopping-lists/shopping-lists.page').then(m => m.default)
      },
      {
        path: 'menus/:id',
        loadComponent: () => import('./features/menus/menu-detail.page').then(m => m.default)
      },
      {
        path: 'recipes',
        loadComponent: () => import('./features/recipes/recipes-list.page').then(m => m.default)
      },
      {
        path: 'recipes/:id',
        loadComponent: () => import('./features/recipes/recipe-detail.page').then(m => m.default)
      },
      {
        path: 'templates',
        loadComponent: () => import('./features/templates/templates-list.page').then(m => m.default)
      },
      {
        path: 'forms',
        canActivate: [permissionGuard],
        data: { permission: 'MANAGE_FORMS' },
        loadComponent: () => import('./features/forms/forms-list.page').then(m => m.default)
      },
      {
        path: 'forms/:id',
        canActivate: [permissionGuard],
        data: { permission: 'MANAGE_FORMS' },
        loadComponent: () => import('./features/forms/form-builder.page').then(m => m.default)
      },
      {
        path: 'templates/:id',
        loadComponent: () => import('./features/templates/template-detail.page').then(m => m.default)
      },
      {
        path: 'appointments',
        loadComponent: () => import('./features/appointments/appointments.page').then(m => m.default)
      },
      {
        path: 'chat/threads',
        canActivate: [chatGuard],
        loadComponent: () => import('./features/chat/chat-threads-list.page').then(m => m.default)
      },
      {
        path: 'chat/threads/:threadId',
        canActivate: [chatGuard],
        loadComponent: () => import('./features/chat/chat-conversation.page').then(m => m.default)
      },
      {
        path: 'revenue',
        loadComponent: () => import('./features/revenue/revenue.page').then(m => m.default)
      },
      // Las rutas concretas van antes que 'billing': con `pathMatch` por
      // prefijo, 'billing' tragaría 'billing/success' y dejaría el segmento
      // sobrante sin ruta.
      {
        path: 'billing/success',
        data: { outcome: 'success' },
        loadComponent: () => import('./features/billing/billing-return.page').then(m => m.default)
      },
      {
        path: 'billing/cancel',
        data: { outcome: 'cancel' },
        loadComponent: () => import('./features/billing/billing-return.page').then(m => m.default)
      },
      // Sin `permissionGuard`: un centro suspendido manda aquí a cualquiera, y
      // quien no pueda gestionar la suscripción ve a quién avisar.
      {
        path: 'billing',
        loadComponent: () => import('./features/billing/billing.page').then(m => m.default)
      },
      {
        path: 'settings',
        loadComponent: () => import('./features/settings/branding-settings.page').then(m => m.default)
      },
      // Cubre también `settings/consent/new` (con `?from=` para copiar una versión).
      {
        path: 'settings/consent/:id',
        canActivate: [permissionGuard],
        canDeactivate: [unsavedChangesGuard],
        data: { permission: 'MANAGE_CONSENT' },
        loadComponent: () => import('./features/settings/consent-document.page').then(m => m.default)
      },
      {
        path: 'help',
        loadComponent: () => import('./features/help/help.page').then(m => m.default)
      }
    ]
  },
  {
    path: 'admin',
    component: Shell,
    canActivate: [authGuard, adminGuard],
    children: [
      {
        path: '',
        loadComponent: () => import('./features/admin/admin-dashboard/admin-dashboard.component').then(m => m.AdminDashboardComponent)
      },
      // Redirecciones de compatibilidad para enlaces existentes: la ficha y el
      // listado viven ahora unificados en `/admin` y `/admin/:tenantId`.
      {
        path: 'billing',
        redirectTo: '',
        pathMatch: 'full'
      },
      {
        path: 'billing/:tenantId',
        redirectTo: ':tenantId',
        pathMatch: 'full'
      },
      {
        path: ':tenantId',
        loadComponent: () => import('./features/admin/billing/admin-billing-detail.page').then(m => m.default)
      }
    ]
  },
  {
    path: 'not-authorized',
    loadComponent: () => import('./features/error/not-authorized/not-authorized.component').then(m => m.NotAuthorizedComponent)
  },
  {
    path: '**',
    redirectTo: 'dashboard'
  }
];
