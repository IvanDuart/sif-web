import { Injectable, inject } from '@angular/core';

import type { AssistantClientToolDecl } from '../../../core/api/models/assistant.model';
import { MascotFillService } from '../mascot/fill/mascot-fill.service';
import { AssistantFeaturesService } from './assistant-features.service';
import type { ToolResult, ToolRun } from './client-tool.model';
import { CursorService } from './cursor.service';
import { HandsOnService } from './hands-on.service';
import { QuestionService } from './question.service';
import { actionTool, editTool, fillTools, openTool } from './schema';
import { runAction } from './tools/action.run';
import { runEdit } from './tools/edit.run';
import { runFill } from './tools/fill.run';
import { runOpen } from './tools/open.run';

/** Lo que una herramienta de pantalla necesita de fuera para ejecutarse. */
export interface ScreenToolDeps {
  /** El catálogo de después, para las herramientas que cambian la pantalla. */
  catalog: () => unknown;
}

/**
 * Las herramientas que salen de lo que hay montado en la pantalla: `fill_`,
 * `edit_` y `open_`.
 *
 * Declararlas y ejecutarlas sale del MISMO sitio —`fillTools`, `editTool` y
 * `openTool`, llamados otra vez al despachar— porque un catálogo que dice una
 * cosa y un despacho que hace otra es el fallo que no da error: el modelo
 * llama a algo que vio y le contestan `unknown_tool` sin que nadie se entere.
 */
@Injectable({ providedIn: 'root' })
export class ScreenToolsService {
  private readonly fill = inject(MascotFillService);
  private readonly questions = inject(QuestionService);
  private readonly cursor = inject(CursorService);
  private readonly features = inject(AssistantFeaturesService);
  private readonly handsOn = inject(HandsOnService);

  /** Lo que se puede hacer en esta pantalla, ahora mismo. */
  decls(): AssistantClientToolDecl[] {
    const mounted = this.fill.surfaces().filter(({ surface }) => !surface.ready || surface.ready());
    return [
      ...mounted.flatMap(({ surface }) => fillTools(surface).map((tool) => tool.decl)),
      ...mounted.flatMap(({ surface }) => {
        const tool = editTool(surface);
        return tool ? [tool.decl] : [];
      }),
      // Abrir solo se ofrece de lo que NO está abierto: ofrecer `open_` de un
      // diálogo que ya está en pantalla invita al modelo a abrirlo dos veces.
      ...this.fill
        .allOpeners()
        .filter((opener) => !this.fill.forId(opener.id) && this.features.has(opener.requires))
        .flatMap((opener) => {
          const decl = openTool(opener.id, opener.param);
          return decl ? [decl] : [];
        }),
      ...this.fill.allActions().flatMap((action) => {
        const decl = actionTool(action);
        return decl ? [decl] : [];
      }),
    ];
  }

  /** Cómo se ejecuta, si este nombre es de una herramienta de pantalla. */
  runFor(name: string, deps: ScreenToolDeps): ToolRun | null {
    for (const { surface } of this.fill.surfaces()) {
      const fillMatch = fillTools(surface).find((tool) => tool.decl.name === name);
      if (fillMatch) {
        return async (args, { signal }) => this.worked(surface.id, await runFill(surface.id, fillMatch.keys, args, {
            fill: this.fill,
            cursor: this.cursor,
            signal,
            catalog: deps.catalog,
          }));
      }
      const edit = editTool(surface);
      if (edit?.decl.name === name) {
        return async (args, { signal }) =>
          this.worked(surface.id, await runEdit(surface.id, edit.keys, args, { fill: this.fill, signal }));
      }
    }

    for (const opener of this.fill.allOpeners()) {
      if (openTool(opener.id)?.name !== name) continue;
      return (args, { signal }) => runOpen(opener.id, { fill: this.fill, signal, catalog: deps.catalog, args });
    }

    for (const action of this.fill.allActions()) {
      if (actionTool(action)?.name !== name) continue;
      return (_args, { signal }) => runAction(action, { questions: this.questions, signal });
    }

    return null;
  }

  /**
   * Lo que Nuti escribió queda a su cargo hasta que alguien lo guarde: si la
   * persona lo guarda o lo cierra a mano, `HandsOnService` lo nota. Se apunta
   * aunque sólo entrara una parte (`written` sin `ok`).
   */
  private worked(surfaceId: string, result: ToolResult): ToolResult {
    const wrote = result.ok || (Array.isArray(result['written']) && result['written'].length > 0);
    const mounted = wrote ? this.fill.forId(surfaceId) : null;
    // Unos filtros no se guardan ni se cierran: no hay nada que la persona pueda «tomar».
    if (mounted && !mounted.surface.filter) this.handsOn.markWorked(mounted.surface);
    return result;
  }
}
