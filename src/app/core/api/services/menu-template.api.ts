import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map, switchMap } from 'rxjs/operators';
import { MenuTemplate, MealTemplate } from '../models/menu-template.model';
import { Menu } from '../models/menu.model';
import { Page } from '../models/page.model';
import { normalizeMenu, normalizeMenuTemplate, normalizeMealTemplate } from '../models/meal-normalizers';
import { toApiDayOfWeek, toApiMealType } from '../models/meal-enums';
import { MealItemRequest, toMealItemRequests } from './meal.api';
import {ConfigService} from '../../config/config.service';
import { aiRequestContext } from '../../http/http-context.tokens';

export interface CreateMealTemplateRequest {
  dayOfWeek?: string;
  mealType?: string;
  description?: string;
  items?: MealItemRequest[];
  /** Receta a asignar a la comida de plantilla. */
  recipeId?: string | null;
  /** Personas/raciones. */
  servings?: number | null;
}

/**
 * `dayOfWeek` y `mealType` son obligatorios (el servidor reemplaza la posición).
 * Igual que en las comidas de un menú: `items` reemplaza la lista completa, y si
 * se mandan `items` no hay que mandar `description` — el servidor la regenera.
 */
export interface UpdateMealTemplateRequest {
  dayOfWeek: string;
  mealType: string;
  description?: string;
  items?: MealItemRequest[];
  /** Receta a asignar a la comida de plantilla. */
  recipeId?: string | null;
  /** `true` para desvincular la receta. */
  clearRecipe?: boolean;
  /** Personas/raciones. */
  servings?: number | null;
}

export interface CreateMenuTemplateRequest {
  name?: string;
  description?: string;
  meals?: CreateMealTemplateRequest[];
}

export interface InstantiateMenuTemplateRequest {
  appUserId?: string;
  name?: string;
  isActive?: boolean;
}

@Injectable({ providedIn: 'root' })
export class MenuTemplateService {
  private readonly configService = inject(ConfigService);
  private readonly http = inject(HttpClient);

  private get baseUrl(): string {
    return this.configService.apiUrl;
  }

  search(
    tenantId: string,
    page = 0,
    size = 10,
    sort: string[] = ['name,ASC'],
    search?: string
  ): Observable<Page<MenuTemplate>> {
    let params = new HttpParams()
      .set('page', page.toString())
      .set('size', size.toString());
    sort.forEach(s => params = params.append('sort', s));
    if (search) params = params.set('search', search);

    return this.http.get<Page<MenuTemplate>>(`${this.baseUrl}/tenant/${tenantId}/menu-template`, { params }).pipe(
      map(page => ({ ...page, content: (page.content ?? []).map(normalizeMenuTemplate) }))
    );
  }

  create(tenantId: string, request: CreateMenuTemplateRequest): Observable<MenuTemplate> {
    return this.http.post<MenuTemplate>(
      `${this.baseUrl}/tenant/${tenantId}/menu-template`,
      this.toApiCreateRequest(request)
    ).pipe(map(normalizeMenuTemplate));
  }

  getById(tenantId: string, id: string): Observable<MenuTemplate> {
    return this.http.get<MenuTemplate>(`${this.baseUrl}/tenant/${tenantId}/menu-template/${id}`).pipe(
      map(normalizeMenuTemplate)
    );
  }

  /**
   * Duplica una plantilla. El backend no expone un endpoint de clonado, así que
   * se trae la original (con sus comidas) y se crea una copia nueva. Si se pasa
   * `name` se usa tal cual; si no, se añade " (copia)".
   */
  duplicate(tenantId: string, id: string, name?: string): Observable<MenuTemplate> {
    return this.getById(tenantId, id).pipe(
      switchMap((original) =>
        this.create(tenantId, {
          name: name ?? `${original.name} (copia)`,
          description: original.description,
          meals: (original.mealTemplates ?? []).map((meal) => this.toCreateMealRequest(meal)),
        })
      )
    );
  }

  /**
   * Convierte una comida de plantilla en petición de creación. Si tiene `items`
   * se mandan y se omite `description` (el servidor la regenera); si no, se
   * conserva el texto libre.
   */
  private toCreateMealRequest(meal: MealTemplate): CreateMealTemplateRequest {
    const items = meal.items ?? [];
    return {
      dayOfWeek: meal.dayOfWeek,
      mealType: meal.mealType,
      ...(meal.recipeId ? { recipeId: meal.recipeId, servings: meal.servings ?? null } : {}),
      ...(items.length > 0
        ? { items: toMealItemRequests(items) }
        : { description: meal.description ?? undefined }),
    };
  }

  delete(tenantId: string, id: string): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/tenant/${tenantId}/menu-template/${id}`);
  }

  instantiate(tenantId: string, id: string, request: InstantiateMenuTemplateRequest): Observable<Menu> {
    return this.http.post<Menu>(
      `${this.baseUrl}/tenant/${tenantId}/menu-template/${id}/instantiate`,
      request
    ).pipe(map(normalizeMenu));
  }

  addMeal(tenantId: string, templateId: string, request: UpdateMealTemplateRequest): Observable<MealTemplate> {
    return this.http.post<MealTemplate>(
      `${this.baseUrl}/tenant/${tenantId}/menu-template/${templateId}/meals`,
      this.toApiMealRequest(request)
    ).pipe(map(normalizeMealTemplate));
  }

  updateMeal(tenantId: string, templateId: string, mealId: string, request: UpdateMealTemplateRequest): Observable<MealTemplate> {
    return this.http.put<MealTemplate>(
      `${this.baseUrl}/tenant/${tenantId}/menu-template/${templateId}/meals/${mealId}`,
      this.toApiMealRequest(request)
    ).pipe(map(normalizeMealTemplate));
  }

  deleteMeal(tenantId: string, templateId: string, mealId: string): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/tenant/${tenantId}/menu-template/${templateId}/meals/${mealId}`);
  }

  upload(tenantId: string, file: File, name?: string, description?: string): Observable<MenuTemplate> {
    const formData = new FormData();
    formData.append('file', file);

    let params = new HttpParams();
    if (name) params = params.set('name', name);
    if (description) params = params.set('description', description);

    return this.http.post<MenuTemplate>(
      `${this.baseUrl}/tenant/${tenantId}/menu-template/upload`,
      formData,
      { params, context: aiRequestContext() }
    ).pipe(map(normalizeMenuTemplate));
  }

  private toApiCreateRequest(request: CreateMenuTemplateRequest): CreateMenuTemplateRequest {
    return {
      ...request,
      meals: request.meals?.map(meal => this.toApiMealRequest(meal)),
    };
  }

  private toApiMealRequest<T extends CreateMealTemplateRequest | UpdateMealTemplateRequest>(request: T): T {
    return {
      ...request,
      dayOfWeek: toApiDayOfWeek(request.dayOfWeek),
      mealType: toApiMealType(request.mealType),
    };
  }
}
