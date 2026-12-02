# Datos de ejemplo

El seed crea las siguientes cuentas cuando PostgreSQL está vacío. Todas reciben la contraseña definida localmente en `SEED_PASSWORD`; el valor no se guarda en el repositorio.

| Usuario | Rol |
|---|---|
| `admin` | Administrador |
| `editor` | Editor |
| `revisor` | Revisor |
| `lector` | Lector |

El seed también crea la carpeta **Documentos de ejemplo** y un archivo de bienvenida de texto. Si la base de datos ya contiene usuarios, el seed no cambia ni reinicia los datos existentes.

Para configurar una contraseña antes de inicializar una base vacía, desde PowerShell:

```powershell
$env:SEED_PASSWORD = Read-Host "Define una contraseña inicial de al menos 12 caracteres"
npm --prefix backend run seed
```

El script rechaza contraseñas iniciales de menos de 12 caracteres. Para reiniciar datos de prueba, use una base de datos de desarrollo desechable y siga el procedimiento de mantenimiento correspondiente; el seed no elimina ni reconstruye automáticamente datos existentes.
