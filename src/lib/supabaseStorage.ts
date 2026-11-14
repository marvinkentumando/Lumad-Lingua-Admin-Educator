/**
 * Helper to resolve Supabase Storage audio paths or URLs into playable public URLs.
 */
export function resolveSupabaseAudioUrl(pathOrUrl: string): string {
  const trimmed = pathOrUrl.trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }

  const supabaseUrl =
    (import.meta.env.VITE_SUPABASE_URL as string | undefined) ||
    'https://ovdwgowtnlujnbcyldkk.supabase.co';
  const bucketName = (import.meta.env.VITE_SUPABASE_BUCKET_NAME as string | undefined) || 'audio';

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
