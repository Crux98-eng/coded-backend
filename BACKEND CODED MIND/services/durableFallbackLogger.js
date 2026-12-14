const fs = require('node:fs');
const path = require('node:path');
const { getMonitoringConfig } = require('../config/monitoring');
const { sanitizeObject } = require('../utils/logSanitizer');

const MAX_FALLBACK_FILE_BYTES = 10 * 1024 * 1024; // 10 MB safety cap

function writeFallbackRecord(record) {
  try {
    const { fallbackLogDir } = getMonitoringConfig();
    fs.mkdirSync(fallbackLogDir, { recursive: true });
    const filePath = path.join(fallbackLogDir, 'fallback-errors.ndjson');

    try {
      const stat = fs.statSync(filePath);
      if (stat.size >= MAX_FALLBACK_FILE_BYTES) {
        const rotatedPath = path.join(fallbackLogDir, `fallback-errors.${Date.now()}.ndjson`);
        fs.renameSync(filePath, rotatedPath);
      }
    } catch (statErr) {
      if (statErr.code !== 'ENOENT') {
        // Ignore stat error and attempt append
      }
    }

    const line = `${JSON.stringify({
      fallbackTimestamp: new Date().toISOString(),
      ...sanitizeObject(record, { maxDepth: 5, maxKeys: 40, maxStringLength: 4000 }),
    })}\n`;

    fs.appendFileSync(filePath, line, 'utf8');
    return true;
  } catch {
    // Fallback logging must never throw into application code
    return false;
  }
}

module.exports = {
  writeFallbackRecord,
};
