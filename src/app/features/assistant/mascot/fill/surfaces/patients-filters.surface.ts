import type { FillSurface } from '../descriptor';
import { choicesOf, pickOption, type PickOption } from './parse';

/**
 * Los filtros del listado de pacientes (`patients/patients-list.page`): la
 * búsqueda y el estado. Es el `useUrlFilterCopilot` de alkimia, salvo que aquí
 * los filtros viven en señales y no en la URL.
 *
 * No escribe nada en el backend (`tools` vacío) ni se guarda (`filter`): lo
 * escrito se aplica al momento, como cuando lo teclea la persona.
 */
export function patientsFiltersSurface(statuses: () => readonly PickOption[]): FillSurface {
  return {
    id: 'patients-filters',
    tools: [],
    filter: true,
    fields: [
      {
        key: 'search',
        kind: 'text',
        from: ['search', 'query', 'q', 'name', 'nombre'],
        hint: 'Nombre, apellido o email del paciente',
      },
      {
        key: 'status',
        kind: 'choice',
        from: ['status', 'estado', 'enabled'],
        ...choicesOf(statuses),
        parse: (raw) => pickOption(statuses(), raw),
      },
    ],
  };
}
