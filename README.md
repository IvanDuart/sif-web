# TmpNg

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 20.3.27.

## Development server

To start a local development server, run:

```bash
ng serve
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Karma](https://karma-runner.github.io) test runner, use the following command:

```bash
ng test
```

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.

## Usuarios de prueba (entorno local de QA)

> Solo para el entorno local de pruebas (Keycloak `192.168.1.5:8088`, realm `master`, cliente `localhost-frontend`). No usar estas credenciales en ningún otro entorno.

- **Web:** `http://localhost:4200` · **API:** `http://localhost:8081/api`.
- Los alias son los de la batería `doc/roadmap/plan-mejoras/pruebas-fase-1b-1c.md` del backend (tus-dietas). Salvo P3, todos pertenecen al centro Carajillolabs.

| Alias | Rol | Usuario | Contraseña |
|---|---|---|---|
| P1 | Paciente (John Frink) | `frink` | `frink1234` |
| P2 | Paciente (Carl) | `carl` | `carl1234` |
| P3 | Paciente de otro centro | `prueba.claude@carajillolabs.com` | `prueba.1234` |
| P4 | Paciente en `ONBOARDING` (Lenny) | `lenny` | `lenny1234` |
| P5 | Paciente `PAUSED`/`DISCHARGED` (Homer) | `homer` | `homer1234` |
| Admin A | Administrador del centro | `carajillolabs` | `carajillo1234` |
| Nutri A | Nutricionista titular (Nelson Muntz) | `nelson@carajillolabs.com` | `nelson1234` |
| Nutri A2 | Nutricionista no titular | `demo.nutri@carajillolabs.com` | `demo.1234` |
