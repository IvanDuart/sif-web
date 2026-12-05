import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { AppUserDto } from '../models/user.model';
import {ConfigService} from '../../config/config.service';

@Injectable({ providedIn: 'root' })
export class MeService {
  private readonly configService = inject(ConfigService);
  private readonly http = inject(HttpClient);

  private get baseUrl(): string {
    return this.configService.apiUrl;
  }

  getLoggedUser(): Observable<AppUserDto> {
    return this.http.get<AppUserDto>(`${this.baseUrl}/users/me`);
  }

  /**
   * Sincroniza zona horaria e idioma para que las notificaciones push se
   * generen localizadas y con la hora correcta.
   */
  updateLocale(timezone: string, language: string): Observable<void> {
    return this.http.patch<void>(`${this.baseUrl}/users/me/locale`, { timezone, language });
  }

  /**
   * Elimina la cuenta del usuario en toda la plataforma (todos sus centros).
   * Es irreversible; después hay que cerrar la sesión de Keycloak. Mismo
   * endpoint que usa la app (requisito de las tiendas).
   */
  deleteAccount(): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/v1/users/me`);
  }
}
