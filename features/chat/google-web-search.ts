export function googleWebSearchUrl(value: string): string | null {
  const query = value.trim();
  if (!query || query.length > 160 || /[\u0000-\u001f\u007f]/.test(query)) return null;
  try {
    return 'https://www.google.com/search?q=' + encodeURIComponent(query);
  } catch {
    return null;
  }
}
