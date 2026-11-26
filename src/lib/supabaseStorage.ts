/**
 * Helper to resolve Supabase Storage audio paths or URLs into playable public URLs.
 */
export function resolveSupabaseAudioUrl(pathOrUrl: string): string {
  const trimmed = pathOrUrl.trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }

  const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
  const supabaseUrl = env.VITE_SUPABASE_URL?.trim() || 'https://ovdwgowtnlujnbcyldkk.supabase.co';
  const bucketName = env.VITE_SUPABASE_BUCKET_NAME?.trim() || 'audio';

  if (supabaseUrl) {
    const cleanBase = supabaseUrl.replace(/\/$/, '');
    let cleanPath = trimmed.replace(/^\//, '');

    // Strip redundant bucket prefix if already present in path (e.g. "audio/dataset/..." -> "dataset/...")
    if (cleanPath.startsWith(`${bucketName}/`)) {
      cleanPath = cleanPath.slice(`${bucketName}/`.length);
    } else if (cleanPath.startsWith('audio/')) {
      cleanPath = cleanPath.slice('audio/'.length);
    }

    return `${cleanBase}/storage/v1/object/public/${bucketName}/${cleanPath}`;
  }

  return trimmed;
}
