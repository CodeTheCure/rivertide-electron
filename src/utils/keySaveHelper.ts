export interface SaveKeyResult {
  saved: boolean;
  activeKey: string;
  error?: string;
}

/** Test candidate API key first; only overwrite existing key if validation succeeds. */
export async function testAndSaveApiKey(
  candidateKey: string,
  currentKey: string,
  testFn: (key: string) => Promise<{ ok: boolean; error?: string }>,
  saveFn: (key: string) => Promise<void>,
): Promise<SaveKeyResult> {
  const trimmed = candidateKey.trim();
  if (!trimmed) {
    return { saved: false, activeKey: currentKey, error: 'API key cannot be empty.' };
  }
  const check = await testFn(trimmed);
  if (!check.ok) {
    return { saved: false, activeKey: currentKey, error: check.error || 'Key validation failed.' };
  }
  await saveFn(trimmed);
  return { saved: true, activeKey: trimmed };
}
