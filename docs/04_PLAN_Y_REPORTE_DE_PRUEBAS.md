# 04. Plan y Reporte de Pruebas de Calidad

**Proyecto:** Plataforma web de gestión documental con control de versiones  
**Última ejecución registrada:** 2026-12-02

## Resultados verificados

Los siguientes resultados corresponden únicamente a los comandos ejecutados en esta revisión; no representan una certificación completa de todos los requisitos.

| Verificación | Resultado | Evidencia y límites |
|---|---|---|
| Pruebas focalizadas de bitácora, versiones, bloqueos, papelera y subida atómica | **16 aprobadas, 0 fallidas** | Ejecutadas contra una base PostgreSQL dedicada y recién creada (`document_management_review_test`), con directorios temporales aislados. Incluyen rechazo de falsificación de IP por `X-Forwarded-For`, historial/restauración de versiones, expiración de bloqueos, papelera, streaming, validación de firma y rollback de base de datos/binario. |
| Suite completa del backend | **42 aprobadas, 0 fallidas** | 42 pruebas en serie contra una base PostgreSQL 16 vacía y dedicada (`document_roles_final_test`), con roles runtime/migrador separados y almacenamiento temporal aislado. Ejecutada en contenedor Linux con Node.js 24.23.0 y herramientas PostgreSQL 16.16; la prueba de respaldo creó, restauró y verificó la base y los binarios. |
| Privilegios PostgreSQL runtime/migrador | **Aprobados** | Las pruebas verifican que runtime no es superusuario, propietario ni miembro de otro rol; no puede crear objetos, ejecutar `TRUNCATE`, modificar `schema_migrations`, ni actualizar/borrar la bitácora. Solo tiene `SELECT`/`INSERT` sobre `audit_logs`; la cuenta migradora ejecutó las migraciones y el trigger sigue rechazando `UPDATE`/`DELETE`. |
| Compilación de producción del frontend | **Aprobada** | `npm --prefix frontend run build` completó con Vite 6.4.6. |
| Cobertura de líneas de `versionService.js` | **88.57%** | `npm run test:coverage:versions`; superó el umbral configurado de 71%. |
| Cobertura de líneas de `lockService.js` | **93.10%** | `npm run test:coverage:locks`; superó el umbral configurado de 71%. |
| Cobertura de líneas de `permissionService.js` | **93.33%** | `npm run test:coverage:permissions`; cobertura de ramas 76.32%; superó el umbral configurado de 71% en líneas. |
| Auditoría de dependencias de producción | **0 vulnerabilidades reportadas** | `npm --prefix backend audit --omit=dev`. |
| Entrega de correo | **Parcialmente verificada** | Mailpit estaba activo durante la suite completa, que pasó los casos de revisión/notificación. No se validó de forma independiente el contenido del buzón ni una entrega a un servidor externo. |
| Subida y descarga real de 500 MB | **Pendiente** | La prueba de streaming ejercitó archivos pequeños; no se ejecutó una transferencia de 500 MB. |
| Rendimiento con 10 000 documentos, búsqueda inferior a 1 s y 30 sesiones | **Pendiente** | No se ejecutó una prueba de carga. |
| Usabilidad con usuarios finales y conformidad WCAG 2.1 AA | **Pendiente** | No se realizó una evaluación de accesibilidad ni una prueba moderada con usuarios. |

## Reproducir la suite

Las pruebas de integración requieren una base PostgreSQL dedicada cuyo nombre termine en `_test`. No use la base de desarrollo:

```powershell
docker compose exec -T postgres psql -U document_admin -d postgres -c "CREATE DATABASE document_management_test OWNER document_migrator;"
docker compose run --rm -e PGDATABASE=document_management_test db-roles
$env:DB_NAME = "document_management_test"
npm --prefix backend test
Remove-Item Env:DB_NAME
```

Si se personalizaron los nombres de roles, use los de `DB_BOOTSTRAP_USER` y `DB_MIGRATION_USER`. La prueba de recuperación requiere `pg_dump` y `pg_restore` de PostgreSQL 16 disponibles en el `PATH` de la máquina que ejecuta Node.js. Inicie Mailpit con `docker compose up -d mailpit` para verificar el envío local de correo.

Para medir las metas de cobertura configuradas por servicio:

```powershell
$env:DB_NAME = "document_management_test"
npm --prefix backend run test:coverage
Remove-Item Env:DB_NAME
```

La suite de respaldo restaura la base completa; mantenga una base de pruebas aislada y ejecute las pruebas en serie. El informe debe actualizarse con las salidas efectivas de cada ejecución, no con cifras históricas copiadas.
