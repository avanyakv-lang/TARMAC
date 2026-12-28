export async function duringStartup(stage, operation) {
  try {
    return await operation();
  } catch (error) {
    if (error.initStage) throw error;
    throw Object.assign(new Error('TARMAC startup failed at ' + stage, { cause: error }), {
      initStage: stage, code: error.code,
    });
  }
}

export function configuredStorageMode() {
  const configured = process.env.STORAGE_MODE?.trim();
  if (process.env.VERCEL && process.env.DATABASE_URL?.trim()) return 'postgres';
  if (configured) return ['postgres', 'json', 'memory'].includes(configured) ? configured : 'unknown';
  return process.env.DATABASE_URL?.trim() || /^false$/i.test(process.env.USE_MOCK_DB?.trim() ?? '') ? 'postgres' : 'json';
}

export function startupDiagnostics(error) {
  const code = error.code;
  return {
    status: 'degraded',
    init_stage: error.initStage ?? 'startup',
    error_code: typeof code === 'string' && /^[A-Z0-9_]{3,40}$/.test(code) ? code : 'INIT_FAILED',
    storage_mode: configuredStorageMode(),
    has_database_url: Boolean(process.env.DATABASE_URL?.trim()),
    has_jwt_secret: Boolean(process.env.JWT_SECRET?.trim()),
    has_agnes_key: Boolean(process.env.AGNES_API_KEY?.trim()),
    demo_mode: (process.env.DEMO_MODE?.trim().toLowerCase() || String(process.env.NODE_ENV !== 'production')) === 'true',
  };
}

export function logStartupFailure(error, diagnostics) {
  const sensitive = Object.entries(process.env)
    .filter(([key, value]) => value && /URL|DSN|SECRET|TOKEN|PASSWORD|API_KEY|KEY_ID|PRIVATE_KEY|^R2_/i.test(key))
    .map(([, value]) => value.trim()).filter(Boolean).sort((a, b) => b.length - a.length);
  const stacks = [];
  for (let cause = error; cause && stacks.length < 8; cause = cause.cause) {
    let stack = String(cause.stack ?? cause.name ?? 'Error');
    for (const value of sensitive) stack = stack.replaceAll(value, '[redacted]');
    stacks.push(stack.replace(/(?:postgres(?:ql)?|https?):\/\/[^\s'"<>]+/gi, '[redacted URL]'));
  }
  console.error('TARMAC initialization failed:', diagnostics.init_stage, diagnostics.error_code, stacks.join('\nCaused by: '));
}
