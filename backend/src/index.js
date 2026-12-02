import 'express-async-errors';
import { config, validateConfig } from './config/index.js';
import { initDatabase } from './db/database.js';
import { createServer } from './server.js';
import { TaskScheduler } from './tasks/scheduler.js';

validateConfig();
console.log('--- Iniciando Plataforma Web de Gestión Documental ---');
console.log(`Entorno: ${config.nodeEnv}`);
console.log(`Puerto: ${config.port}`);

// Initialize database schema and migrations
await initDatabase();
console.log('✓ Base de datos PostgreSQL inicializada y migraciones aplicadas.');

// Start background task scheduler (RF-08, RF-10, RF-21, Sec 5.7)
TaskScheduler.start();

const app = createServer();

const server = app.listen(config.port, () => {
  console.log(`✓ Servidor API REST escuchando en http://localhost:${config.port}`);
  console.log(`✓ Documentación OpenAPI / Swagger UI disponible en http://localhost:${config.port}/api/docs`);
});

// Support large streaming transfers (up to 500 MB) without premature socket/request timeouts
server.requestTimeout = 0;
server.headersTimeout = 60_000;
server.keepAliveTimeout = 65_000;
