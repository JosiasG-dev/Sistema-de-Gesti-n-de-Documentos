import { config, validateConfig } from '../config/index.js';
import { initDatabase, closeDatabase } from './database.js';
import { BackupService } from '../services/backupService.js';

const [, , command = '', arg = ''] = process.argv;

async function main() {
  validateConfig();
  await initDatabase();

  if (command === 'create') {
    const result = await BackupService.createBackup(
      { id: null, full_name: 'Administrador CLI (Docker)' },
      false,
      null
    );
    console.log(`BACKUP_ID=${result.id}`);
    console.log(`BACKUP_FILE=${result.filename}`);
    console.log(`BACKUP_SIZE=${result.sizeBytes}`);
    return;
  }

  if (command === 'list') {
    const backups = await BackupService.listBackups();
    const valid = backups.filter(item => item.status === 'success');
    if (valid.length === 0) {
      console.log('NO_BACKUPS');
      return;
    }
    for (const item of valid) {
      const kb = Math.max(1, Math.round((Number(item.size_bytes) || 0) / 1024));
      console.log(`ROW|${item.id}|${item.filename}|${kb} KB|${new Date(item.created_at).toISOString()}`);
    }
    return;
  }

  if (command === 'restore') {
    const backupId = Number.parseInt(arg, 10);
    if (!Number.isSafeInteger(backupId) || backupId <= 0) {
      throw new Error('Identificador de respaldo no válido. Indique un número entero positivo.');
    }
    const result = await BackupService.restoreBackup(
      backupId,
      { id: null, full_name: 'Administrador CLI (Docker)' },
      null
    );
    console.log(`RESTORED_ID=${backupId}`);
    console.log(`RESTORED_STATUS=${result?.status || 'success'}`);
    return;
  }

  throw new Error(`Uso: node src/db/backupCli.js <create|list|restore <id>> (recibido: "${command}" en ${config.backupsDir})`);
}

try {
  await main();
} finally {
  await closeDatabase().catch(() => {});
}
